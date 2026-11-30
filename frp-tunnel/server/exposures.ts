import { randomBytes } from "node:crypto";
import type { PaseoApi } from "@getpaseo/client";
import type { TunnelProviderRegistration } from "@getpaseo/plugin/server";
import type { Exposure, ServiceRef } from "../shared/exposures.js";
import type { FrpSettings } from "../shared/settings.js";
import { renderSubdomain } from "../shared/template.js";
import type { RunScript } from "./paseo-cli.js";

const LOCAL_HOST = "127.0.0.1";
const START_POLL_MS = 500;
const START_TIMEOUT_MS = 15_000;

interface Entry {
  exposure: Exposure;
  controller: AbortController;
  done: Promise<void>;
}

export interface ServiceScript {
  scriptName: string;
  type?: string;
  lifecycle: string;
  port: number | null;
}

const keyOf = ({ workspaceId, scriptName }: ServiceRef) => `${workspaceId}/${scriptName}`;

const isRunningService = (script: ServiceScript) =>
  script.type === "service" && script.lifecycle === "running" && script.port !== null;

/**
 * One exposure per workspace service. The daemon's tunnel RPCs are not reachable from plugins, so
 * the plugin runs the provider itself and owns (and tears down) every exposure.
 */
export interface ExposureRegistryOptions {
  readSettings: () => Promise<FrpSettings>;
  runScript: RunScript;
}

export function createExposureRegistry(
  provider: TunnelProviderRegistration,
  { readSettings, runScript }: ExposureRegistryOptions,
) {
  const entries = new Map<string, Entry>();
  let events: ReturnType<PaseoApi["observeEvents"]> | undefined;

  function list(): Exposure[] {
    return [...entries.values()].map((entry) => ({ ...entry.exposure }));
  }

  async function close(ref: ServiceRef): Promise<boolean> {
    const key = keyOf(ref);
    const entry = entries.get(key);
    if (!entry) return false;
    entry.controller.abort();
    await entry.done;
    // A concurrent open() may have replaced the entry while we awaited.
    if (entries.get(key) === entry) entries.delete(key);
    return true;
  }

  /** Closes the exposure of a service that stopped or moved to another port. */
  async function reconcile(workspaceId: string, scripts: readonly ServiceScript[]): Promise<void> {
    const stale = [...entries.values()].filter(
      ({ exposure }) =>
        exposure.workspaceId === workspaceId &&
        !scripts.some(
          (script) =>
            script.scriptName === exposure.scriptName &&
            isRunningService(script) &&
            script.port === exposure.port,
        ),
    );
    await Promise.all(stale.map(({ exposure }) => close(exposure)));
  }

  // The daemon connection only arrives with a request, and exposures only exist after one.
  function watch(paseo: PaseoApi): void {
    if (events) return;
    events = paseo.observeEvents(["script_status_update"]);
    events.subscribe({
      snapshot() {},
      update(message) {
        if (message.type === "script_status_update") {
          void reconcile(message.payload.workspaceId, message.payload.scripts);
        }
      },
      error(error) {
        console.error("[frp-tunnel] service observation failed", error);
      },
    });
    events.ready.catch(() => undefined);
  }

  async function findService(paseo: PaseoApi, ref: ServiceRef) {
    const workspace = await paseo.workspaces.ref(ref.workspaceId).refresh();
    const script = workspace?.scripts.find(
      (item) => item.scriptName === ref.scriptName && item.type === "service",
    );
    if (!workspace || !script)
      throw new Error(`${ref.scriptName} is not a service of this workspace`);
    return { workspace, script };
  }

  /** Starts a configured service and waits until the daemon reports its port. */
  async function startService(paseo: PaseoApi, ref: ServiceRef): Promise<number> {
    const { script } = await findService(paseo, ref);
    if (isRunningService(script)) return script.port as number;
    await runScript("start", ref);
    const deadline = Date.now() + START_TIMEOUT_MS;
    for (;;) {
      const current = (await findService(paseo, ref)).script;
      if (isRunningService(current)) return current.port as number;
      if (Date.now() > deadline)
        throw new Error(`${ref.scriptName} did not report a port after starting`);
      await new Promise((resolve) => setTimeout(resolve, START_POLL_MS));
    }
  }

  async function stopService(paseo: PaseoApi, ref: ServiceRef): Promise<void> {
    await findService(paseo, ref);
    await close(ref);
    await runScript("stop", ref);
  }

  async function open(
    paseo: PaseoApi,
    ref: ServiceRef,
    { start = false }: { start?: boolean } = {},
  ): Promise<Exposure> {
    watch(paseo);
    const existing = entries.get(keyOf(ref));
    if (existing?.exposure.state === "ready") return { ...existing.exposure };
    if (existing) await close(ref);

    const { workspace, script } = await findService(paseo, ref);
    let port = isRunningService(script) ? script.port : null;
    if (port === null) {
      if (!start) throw new Error(`${ref.scriptName} is not running`);
      port = await startService(paseo, ref);
    }

    const { subdomainTemplate } = await readSettings();
    const slug = subdomainTemplate
      ? renderSubdomain(subdomainTemplate, {
          project: workspace.projectDisplayName,
          branch: workspace.gitRuntime?.currentBranch ?? workspace.worktreeSlug ?? "",
          worktree: workspace.worktreeSlug ?? "",
          service: ref.scriptName,
          random: randomBytes(4).toString("hex"),
        })
      : undefined;

    const exposure: Exposure = {
      id: keyOf(ref),
      ...ref,
      host: LOCAL_HOST,
      port,
      state: "connecting",
      url: null,
      error: null,
    };
    const controller = new AbortController();

    return new Promise<Exposure>((resolve, reject) => {
      let ready = false;
      const run = provider.open(
        {
          id: exposure.id,
          host: exposure.host,
          port: exposure.port,
          label: ref.scriptName,
          ...(slug ? { slug } : {}),
        },
        {
          paseo,
          signal: controller.signal,
          report(event) {
            if (event.type === "ready") {
              exposure.state = "ready";
              exposure.url = event.url;
              if (!ready) {
                ready = true;
                resolve({ ...exposure });
              }
            } else if (event.type === "error") {
              exposure.state = "error";
              exposure.error = event.message;
            } else if (event.type === "closed") {
              exposure.state = "closed";
            }
          },
        },
      );
      const done = run.then(
        () => {
          if (!ready) reject(new Error("The tunnel closed before it became ready."));
        },
        (error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          exposure.state = "error";
          exposure.error = message;
          if (!ready) {
            entries.delete(exposure.id);
            reject(new Error(message));
          }
        },
      );
      entries.set(exposure.id, { exposure, controller, done });
    });
  }

  async function closeAll(): Promise<void> {
    await Promise.all([...entries.values()].map(({ exposure }) => close(exposure)));
    await events?.release();
    events = undefined;
  }

  return { list, open, close, startService, stopService, closeAll };
}
