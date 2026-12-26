import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PaseoApi } from "@getpaseo/client";
import {
  execCommand,
  spawnProcess,
  type TunnelProviderRegistration,
  type TunnelProviderStatus,
  type TunnelTarget,
  terminateProcess,
} from "@getpaseo/plugin/server";
import { DEFAULT_SERVER_PORT, type FrpSettings } from "../shared/settings.js";
import { renderSubdomain, sanitizeLabel } from "../shared/template.js";

const FRP_INSTALL_URL = "https://github.com/fatedier/frp/releases";
const FRP_DOCS_URL = "https://gofrp.org/en/docs/";
const FORCE_KILL_DELAY_MS = 2_000;
const READY_MARKER = "start proxy success";
const PROXY_ERROR_MARKER = "start error";
const SUBDOMAIN_PREFIX = "paseo-";
const DEFAULT_PORTS = { https: 443, http: 80 } as const;

export interface FrpProviderOptions {
  readSettings?: () => Promise<FrpSettings>;
  env?: NodeJS.ProcessEnv;
}

export interface FrpProxyConfig {
  proxyName: string;
  subdomain: string;
  localHost: string;
  localPort: number;
}

type ConfiguredSettings = FrpSettings & { serverAddr: string; subdomainHost: string };

function isConfigured(settings: FrpSettings): settings is ConfiguredSettings {
  return Boolean(settings.serverAddr && settings.subdomainHost);
}

function firstLine(text: string): string | undefined {
  return text
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .find((entry) => entry.length > 0);
}

// Every launch passes `shell: false` so a missing binary fails the spawn with ENOENT on Windows too.
function isNotFoundError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error.code === "ENOENT" || error.code === "ENOTDIR")
  );
}

export function newProxyConfig(target: TunnelTarget): FrpProxyConfig {
  // Without a slug the label is random and unguessable: the URL is all that protects the service.
  const subdomain =
    sanitizeLabel(target.slug ?? "") || `${SUBDOMAIN_PREFIX}${randomBytes(8).toString("hex")}`;
  return { proxyName: subdomain, subdomain, localHost: target.host, localPort: target.port };
}

/** TOML basic strings share JSON's escaping rules. */
const toml = (value: string): string => JSON.stringify(value);

export function buildFrpcConfig(settings: ConfiguredSettings, proxy: FrpProxyConfig): string {
  const lines = [
    `serverAddr = ${toml(settings.serverAddr)}`,
    `serverPort = ${settings.serverPort ?? DEFAULT_SERVER_PORT}`,
    "loginFailExit = true",
    'log.to = "console"',
    'log.level = "info"',
    "log.disablePrintColor = true",
  ];
  if (settings.authToken) {
    lines.push('auth.method = "token"', `auth.token = ${toml(settings.authToken)}`);
  }
  lines.push(
    "",
    "[[proxies]]",
    `name = ${toml(proxy.proxyName)}`,
    'type = "http"',
    `localIP = ${toml(proxy.localHost)}`,
    `localPort = ${proxy.localPort}`,
    `subdomain = ${toml(proxy.subdomain)}`,
  );
  return `${lines.join("\n")}\n`;
}

export function publicUrl(settings: ConfiguredSettings, subdomain: string): string {
  const scheme = settings.publicScheme ?? "https";
  const port = settings.publicPort;
  const suffix = port && port !== DEFAULT_PORTS[scheme] ? `:${port}` : "";
  return `${scheme}://${subdomain}.${settings.subdomainHost}${suffix}`;
}

// The daemon names a workspace service's exposure `service:<workspaceId>:<scriptName>`.
export function parseServiceExposureId(
  id: string,
): { workspaceId: string; scriptName: string } | null {
  if (!id.startsWith("service:")) return null;
  const rest = id.slice("service:".length);
  const separator = rest.indexOf(":");
  if (separator <= 0 || separator === rest.length - 1) return null;
  return { workspaceId: rest.slice(0, separator), scriptName: rest.slice(separator + 1) };
}

/** The hostname template applied to the service's workspace. No template: undefined, so the label is random. */
async function resolveSlug(
  target: TunnelTarget,
  settings: FrpSettings,
  paseo: PaseoApi,
): Promise<string | undefined> {
  const service = parseServiceExposureId(target.id);
  if (!settings.subdomainTemplate || !service) return undefined;
  const workspace = await paseo.workspaces.ref(service.workspaceId).refresh();
  if (!workspace) throw new Error(`Workspace ${service.workspaceId} was not found.`);
  return renderSubdomain(settings.subdomainTemplate, {
    project: workspace.projectDisplayName ?? "",
    branch: workspace.gitRuntime?.currentBranch ?? workspace.worktreeSlug ?? "",
    worktree: workspace.worktreeSlug ?? "",
    service: service.scriptName,
    random: randomBytes(4).toString("hex"),
  });
}

export function createFrpTunnelProvider(
  options: FrpProviderOptions = {},
): TunnelProviderRegistration {
  const readSettings: () => Promise<FrpSettings> = options.readSettings ?? (async () => ({}));
  const env = options.env;

  const resolveBinary = (settings: FrpSettings) => settings.binaryPath?.trim() || "frpc";

  return {
    id: "frp",
    label: "frp",
    description: "Expose local HTTP targets through a self-hosted frp server.",
    docsUrl: FRP_DOCS_URL,

    async status({ signal }): Promise<TunnelProviderStatus> {
      const settings = await readSettings();
      const binary = resolveBinary(settings);
      let version: string | undefined;
      try {
        const { stdout, stderr } = await execCommand(binary, ["--version"], {
          env,
          shell: false,
          signal,
          timeout: 5_000,
        });
        version = firstLine(stdout) ?? firstLine(stderr);
      } catch (error) {
        if (isNotFoundError(error)) {
          return {
            status: "unavailable",
            reason: `${binary} is not installed or not on PATH.`,
            installUrl: FRP_INSTALL_URL,
            fixHint: "Install frpc, or set its path in the frp plugin settings.",
          };
        }
        return {
          status: "unavailable",
          reason: `Failed to query ${binary}: ${error instanceof Error ? error.message : String(error)}`,
          installUrl: FRP_INSTALL_URL,
          fixHint: "Verify that frpc runs cleanly from your shell.",
        };
      }
      if (!isConfigured(settings)) {
        return {
          status: "unavailable",
          reason: "The frp server address and subdomain host are not configured.",
          fixHint: "Set the server address and subdomain host in the frp plugin settings.",
        };
      }
      return {
        status: "available",
        detail: `${version ? `frpc ${version}, ` : ""}${settings.serverAddr}:${settings.serverPort ?? DEFAULT_SERVER_PORT}`,
      };
    },

    async open(target, { paseo, report, signal }): Promise<void> {
      const settings = await readSettings();
      if (!isConfigured(settings)) {
        throw new Error(
          "frp is not configured: set the server address and subdomain host in the frp plugin settings.",
        );
      }
      const binary = resolveBinary(settings);
      const slug = await resolveSlug(target, settings, paseo);
      const { slug: _daemonSlug, ...rest } = target;
      const proxy = newProxyConfig(slug ? { ...rest, slug } : rest);
      const url = publicUrl(settings, proxy.subdomain);

      report({ type: "connecting" });

      // The auth token lives in a 0600 file, never on the command line where `ps` would show it.
      const dir = await mkdtemp(join(tmpdir(), "paseo-frp-"));
      try {
        const configPath = join(dir, "frpc.toml");
        await writeFile(configPath, buildFrpcConfig(settings, proxy), { mode: 0o600 });
        await runFrpc({ binary, configPath, proxy, url, env, report, signal });
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}

interface RunFrpcInput {
  binary: string;
  configPath: string;
  proxy: FrpProxyConfig;
  url: string;
  env: NodeJS.ProcessEnv | undefined;
  report: (
    event: Parameters<Parameters<TunnelProviderRegistration["open"]>[1]["report"]>[0],
  ) => void;
  signal: AbortSignal;
}

async function runFrpc(input: RunFrpcInput): Promise<void> {
  const { binary, configPath, proxy, url, env, report, signal } = input;
  const child = spawnProcess(binary, ["-c", configPath], { env, shell: false, stdio: "pipe" });

  let readyReported = false;
  let exited = false;
  let proxyError: string | undefined;
  let lastOutputLine = "";
  let forceKillTimer: ReturnType<typeof setTimeout> | null = null;
  const remainders = { stdout: "", stderr: "" };

  const stopChild = () => {
    if (exited) return;
    void terminateProcess(child, "SIGTERM").catch(() => undefined);
    if (!forceKillTimer) {
      forceKillTimer = setTimeout(() => {
        if (!exited) void terminateProcess(child, "SIGKILL").catch(() => undefined);
      }, FORCE_KILL_DELAY_MS);
    }
  };

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line) return;
    lastOutputLine = line;
    if (signal.aborted || proxyError) return;
    // frpc keeps running after a rejected proxy (name or subdomain conflict), so stop it ourselves.
    if (line.includes(`[${proxy.proxyName}]`)) {
      if (line.includes(PROXY_ERROR_MARKER)) {
        proxyError = line;
        stopChild();
      } else if (!readyReported && line.includes(READY_MARKER)) {
        readyReported = true;
        report({ type: "ready", url, stability: "ephemeral" });
      }
    }
  };

  const consumeChunk = (stream: "stdout" | "stderr", chunk: Buffer | string) => {
    const lines = (remainders[stream] + String(chunk)).split(/\r?\n/);
    remainders[stream] = lines.pop() ?? "";
    for (const line of lines) processLine(line);
  };

  child.stdout.on("data", (chunk) => consumeChunk("stdout", chunk));
  child.stderr.on("data", (chunk) => consumeChunk("stderr", chunk));

  const onAbort = () => stopChild();
  signal.addEventListener("abort", onAbort, { once: true });
  if (signal.aborted) stopChild();

  try {
    const result = await new Promise<{ code: number | null; spawnError?: Error }>((resolve) => {
      child.once("error", (error) => {
        exited = true;
        resolve({ code: null, spawnError: error });
      });
      child.once("close", (code) => {
        exited = true;
        if (remainders.stdout) processLine(remainders.stdout);
        if (remainders.stderr) processLine(remainders.stderr);
        resolve({ code });
      });
    });

    if (signal.aborted) {
      report({ type: "closed", reason: "aborted" });
      return;
    }

    if (result.spawnError) {
      if (isNotFoundError(result.spawnError)) {
        throw new Error(`${binary} is not installed or not on PATH. Install frpc and retry.`);
      }
      throw result.spawnError;
    }

    const detail = (proxyError ?? lastOutputLine) ? `: ${proxyError ?? lastOutputLine}` : "";
    if (!readyReported) {
      throw new Error(
        `frpc exited before the tunnel became ready (code ${result.code ?? "null"})${detail}`,
      );
    }
    if (proxyError || (result.code && result.code !== 0)) {
      const message = `frpc exited with code ${result.code ?? "null"}${detail}`;
      report({ type: "error", message, recoverable: false });
      throw new Error(message);
    }
    report({ type: "closed" });
  } finally {
    signal.removeEventListener("abort", onAbort);
    if (forceKillTimer) clearTimeout(forceKillTimer);
  }
}
