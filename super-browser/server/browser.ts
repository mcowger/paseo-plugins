import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { access, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type {
  acquireControlRpc,
  applyDevicePresetRpc,
  attachBrowserRpc,
  beginBrowserGestureRpc,
  captureBrowserRpc,
  closeBrowserRpc,
  closeBrowserTabRpc,
  createBrowserTabRpc,
  detachBrowserRpc,
  endBrowserGestureRpc,
  getBrowserVideoSettingsRpc,
  keepAliveBrowserGestureRpc,
  listBrowserTabsRpc,
  listOpenBrowserWorkspacesRpc,
  navigateBrowserRpc,
  releaseControlRpc,
  reopenBrowserRpc,
  resizeBrowserRpc,
  sendBrowserInputRpc,
  setBrowserVideoSettingsRpc,
  setCaptureDensityRpc,
  updateBrowserGestureRpc,
} from "../shared/browser";
import type { BrowserVideoReadInput, BrowserVideoReadReply } from "../shared/browser-video";
import { createBrowserOperationDiagnostics } from "./browser-operation-diagnostics";
import { computeRuntimeFingerprint, readBundleFingerprint } from "./runtime-fingerprint";
import { DATA_DIR_ENV, resolveBrowserRuntimeRoot, resolveDataDir } from "./runtime-path";
import type { JsonValue } from "./runtime-protocol";
import { resolveSupervisorPaths } from "./supervisor";
import { SupervisorClient } from "./supervisor-client";
import { requireWorkspace, ViewerOwners } from "./viewer-access";
import { listAllWorkspaces } from "./workspace-list";

export type {
  BrowserRuntimeClient,
  SessionManagerOptions,
  WorkspaceValidator,
} from "./browser-policy";
export { normalizeBrowserUrl, SessionManager } from "./browser-policy";

type AttachInput = RpcInput<typeof attachBrowserRpc>;
type AttachOutput = RpcOutput<typeof attachBrowserRpc>;
type DetachInput = RpcInput<typeof detachBrowserRpc>;
type DetachOutput = RpcOutput<typeof detachBrowserRpc>;
type DensityInput = RpcInput<typeof setCaptureDensityRpc>;
type DensityOutput = RpcOutput<typeof setCaptureDensityRpc>;
type CaptureInput = RpcInput<typeof captureBrowserRpc>;
type CaptureOutput = RpcOutput<typeof captureBrowserRpc>;
type CloseInput = RpcInput<typeof closeBrowserRpc>;
type CloseOutput = RpcOutput<typeof closeBrowserRpc>;
type CloseTabInput = RpcInput<typeof closeBrowserTabRpc>;
type CloseTabOutput = RpcOutput<typeof closeBrowserTabRpc>;
type CreateTabOutput = RpcOutput<typeof createBrowserTabRpc>;
type ListTabsOutput = RpcOutput<typeof listBrowserTabsRpc>;
type ReopenInput = RpcInput<typeof reopenBrowserRpc>;
type ReopenOutput = RpcOutput<typeof reopenBrowserRpc>;
type AcquireControlInput = RpcInput<typeof acquireControlRpc>;
type AcquireControlOutput = RpcOutput<typeof acquireControlRpc>;
type ReleaseControlInput = RpcInput<typeof releaseControlRpc>;
type ReleaseControlOutput = RpcOutput<typeof releaseControlRpc>;
type ListOpenOutput = RpcOutput<typeof listOpenBrowserWorkspacesRpc>;
type NavigateInput = RpcInput<typeof navigateBrowserRpc>;
type NavigateOutput = RpcOutput<typeof navigateBrowserRpc>;
type ResizeInput = RpcInput<typeof resizeBrowserRpc>;
type ResizeOutput = RpcOutput<typeof resizeBrowserRpc>;
type ApplyDevicePresetInput = RpcInput<typeof applyDevicePresetRpc>;
type ApplyDevicePresetOutput = RpcOutput<typeof applyDevicePresetRpc>;
type SendInput = RpcInput<typeof sendBrowserInputRpc>;
type SendOutput = RpcOutput<typeof sendBrowserInputRpc>;
type BeginGestureInput = RpcInput<typeof beginBrowserGestureRpc>;
type BeginGestureOutput = RpcOutput<typeof beginBrowserGestureRpc>;
type UpdateGestureInput = RpcInput<typeof updateBrowserGestureRpc>;
type UpdateGestureOutput = RpcOutput<typeof updateBrowserGestureRpc>;
type EndGestureInput = RpcInput<typeof endBrowserGestureRpc>;
type EndGestureOutput = RpcOutput<typeof endBrowserGestureRpc>;
type KeepAliveGestureInput = RpcInput<typeof keepAliveBrowserGestureRpc>;
type KeepAliveGestureOutput = RpcOutput<typeof keepAliveBrowserGestureRpc>;
type VideoSettingsOutput = RpcOutput<typeof getBrowserVideoSettingsRpc>;
type SetVideoSettingsInput = RpcInput<typeof setBrowserVideoSettingsRpc>;

function paseoHome(): string {
  return process.env.PASEO_HOME ?? join(homedir(), ".paseo");
}

class RemoteBrowserManager {
  private readonly diagnose = createBrowserOperationDiagnostics();

  private requestBrowser<Result = JsonValue>(operation: string, input: JsonValue): Promise<Result> {
    return this.diagnose(operation, () => this.client.requestBrowser<Result>(operation, input));
  }

  constructor(private readonly client: SupervisorClient) {}

  async connect(): Promise<void> {
    await this.client.connect();
  }

  attach(workspaceId: string, viewerLabel: string, tabId?: string): Promise<AttachOutput> {
    return this.requestBrowser<AttachOutput>("attach", {
      workspaceId,
      viewerLabel,
      ...(tabId ? { tabId } : {}),
    });
  }

  listTabs(viewerToken: string): Promise<ListTabsOutput> {
    return this.requestBrowser<ListTabsOutput>("tabs.list", { viewerToken });
  }

  createTab(viewerToken: string): Promise<CreateTabOutput> {
    return this.requestBrowser<CreateTabOutput>("tabs.create", { viewerToken });
  }

  closeTab(input: CloseTabInput): Promise<CloseTabOutput> {
    const { controlToken, ...rest } = input;
    return this.requestBrowser<CloseTabOutput>("tabs.close", {
      ...rest,
      ...(controlToken ? { controlToken } : {}),
    });
  }

  detach(viewerToken: string): Promise<DetachOutput> {
    return this.requestBrowser<DetachOutput>("detach", { viewerToken });
  }

  close(input: CloseInput): Promise<CloseOutput> {
    const { controlToken, ...rest } = input;
    return this.requestBrowser<CloseOutput>("close", {
      ...rest,
      ...(controlToken ? { controlToken } : {}),
    });
  }

  reopen(workspaceId: string): Promise<ReopenOutput> {
    return this.requestBrowser<ReopenOutput>("reopen", { workspaceId });
  }

  capture(
    viewerToken: string,
    quality: CaptureInput["quality"],
    knownFrameId: string | null,
  ): Promise<CaptureOutput> {
    return this.requestBrowser<CaptureOutput>("capture", {
      viewerToken,
      quality,
      knownFrameId,
    });
  }

  readVideo(input: BrowserVideoReadInput): Promise<BrowserVideoReadReply> {
    return this.requestBrowser<BrowserVideoReadReply>("video.read", input as unknown as JsonValue);
  }

  acquireControl(viewerToken: string, takeover: boolean): Promise<AcquireControlOutput> {
    return this.requestBrowser<AcquireControlOutput>("acquire-control", {
      viewerToken,
      takeover,
    });
  }

  releaseControl(viewerToken: string, controlToken: string): Promise<ReleaseControlOutput> {
    return this.requestBrowser<ReleaseControlOutput>("release-control", {
      viewerToken,
      controlToken,
    });
  }

  navigate(input: NavigateInput): Promise<NavigateOutput> {
    return this.requestBrowser<NavigateOutput>("navigate", input as unknown as JsonValue);
  }

  resize(input: ResizeInput): Promise<ResizeOutput> {
    return this.requestBrowser<ResizeOutput>("viewport", input as unknown as JsonValue);
  }

  setCaptureDensity(input: DensityInput): Promise<DensityOutput> {
    return this.requestBrowser<DensityOutput>("capture.density", input as unknown as JsonValue);
  }

  applyDevicePreset(input: ApplyDevicePresetInput): Promise<ApplyDevicePresetOutput> {
    return this.requestBrowser<ApplyDevicePresetOutput>("device", input as unknown as JsonValue);
  }

  sendInput(input: SendInput): Promise<SendOutput> {
    return this.requestBrowser<SendOutput>("input", input as unknown as JsonValue);
  }

  beginGesture(input: BeginGestureInput): Promise<BeginGestureOutput> {
    return this.requestBrowser("gesture.begin", input as unknown as JsonValue);
  }

  updateGesture(input: UpdateGestureInput): Promise<UpdateGestureOutput> {
    return this.requestBrowser("gesture.update", input as unknown as JsonValue);
  }

  endGesture(input: EndGestureInput): Promise<EndGestureOutput> {
    return this.requestBrowser("gesture.end", input as unknown as JsonValue);
  }

  keepAliveGesture(input: KeepAliveGestureInput): Promise<KeepAliveGestureOutput> {
    return this.requestBrowser("gesture.keepalive", input as unknown as JsonValue);
  }

  videoSettings(): Promise<VideoSettingsOutput> {
    return this.requestBrowser("video.settings", {});
  }

  setVideoSettings(input: SetVideoSettingsInput): Promise<VideoSettingsOutput> {
    return this.requestBrowser("video.set", input as unknown as JsonValue);
  }

  async listOpenWorkspaceIds(): Promise<string[]> {
    const result = await this.requestBrowser("list", {});
    if (
      !result ||
      typeof result !== "object" ||
      Array.isArray(result) ||
      !("workspaceIds" in result)
    )
      throw new Error("Supervisor returned an invalid workspace list");
    const workspaceIds = result.workspaceIds;
    if (
      !Array.isArray(workspaceIds) ||
      !workspaceIds.every((value): value is string => typeof value === "string")
    )
      throw new Error("Supervisor returned an invalid workspace list");
    return workspaceIds;
  }

  async archiveWorkspace(workspaceId: string): Promise<void> {
    await this.requestBrowser("archive", { workspaceId });
  }

  issueAgentTicket(ticket: string): Promise<void> {
    return this.client.issueAgentTicket(ticket);
  }

  bindAgentTicket(ticket: string, agentId: string, workspaceId: string): Promise<void> {
    return this.client.bindAgentTicket(ticket, agentId, workspaceId);
  }

  revokeAgent(agentId: string): Promise<void> {
    return this.client.revokeAgent(agentId);
  }

  disconnect(): void {
    this.client.disconnect();
  }
}

let productionManager: RemoteBrowserManager | null = null;
let productionStart: Promise<RemoteBrowserManager> | null = null;
let productionStopped = false;

const RUNTIME_PREPARATION_TIMEOUT_MS = 10 * 60_000;

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/** This plugin's install directory, from the daemon config's plugin source entry. */
async function pluginDirectory(): Promise<string | null> {
  try {
    const config = JSON.parse(await readFile(join(paseoHome(), "config.json"), "utf8")) as {
      plugins?: Record<string, { path?: unknown }>;
    };
    const path = config.plugins?.["super-browser"]?.path;
    return typeof path === "string" && path.length > 0 ? path : null;
  } catch {
    return null;
  }
}

async function prepareRuntime(script: string, fingerprint: string): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  const child = spawn(process.execPath, [script], {
    env: {
      ...process.env,
      [DATA_DIR_ENV]: resolveDataDir(),
      SUPER_BROWSER_BUNDLE_FINGERPRINT: fingerprint,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const timer = setTimeout(() => child.kill("SIGKILL"), RUNTIME_PREPARATION_TIMEOUT_MS);
  let stderr = "";
  child.stdout?.on("data", () => undefined);
  child.stderr?.on("data", (chunk: Buffer) => {
    stderr = (stderr + chunk.toString()).slice(-4096);
  });
  child.once("error", (error) => {
    clearTimeout(timer);
    reject(error);
  });
  child.once("close", (code) => {
    clearTimeout(timer);
    if (code === 0) resolve();
    else
      reject(
        new Error(`Super Browser runtime preparation failed (exit ${code}): ${stderr.trim()}`),
      );
  });
  return promise;
}

let runtimePreparation: Promise<void> | null = null;

/**
 * Builds the supervisor runtime when it is missing or stale. Paseo runs the manifest build
 * only for npm/git installs, so a directory install arrives without it; preparing here keeps
 * the plugin self-sufficient on every install path. A prepared bundle records the fingerprint
 * of the sources it was built from: when that no longer matches the installed sources (or a
 * legacy bundle has no fingerprint), the runtime is rebuilt instead of silently reused.
 * Concurrent callers share one preparation, and a failed one is retried by the next caller.
 */
export function ensureBrowserRuntime(): Promise<void> {
  runtimePreparation ??= (async () => {
    const runtimeRoot = () => resolveBrowserRuntimeRoot(resolveDataDir());
    const supervisorPath = () => join(runtimeRoot(), "supervisor.cjs");
    const directory = await pluginDirectory();
    const script = directory ? join(directory, "scripts", "prepare-runtime.mjs") : null;
    if (!directory || !script || !(await pathExists(script))) {
      // Without the installed sources there is nothing to compare against; keep a
      // bundle that already exists rather than failing every browser request.
      if (await pathExists(supervisorPath())) return;
      throw new Error(`Super Browser supervisor runtime is missing: ${supervisorPath()}`);
    }
    const expected = await computeRuntimeFingerprint(directory);
    if (
      (await pathExists(supervisorPath())) &&
      (await readBundleFingerprint(runtimeRoot())) === expected
    )
      return;
    await prepareRuntime(script, expected);
    if (!(await pathExists(supervisorPath())))
      throw new Error(`Super Browser supervisor runtime is missing: ${supervisorPath()}`);
  })().finally(() => {
    runtimePreparation = null;
  });
  return runtimePreparation;
}

function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

async function waitForProcessExit(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (processIsAlive(pid) && Date.now() < deadline) await sleep(50);
  return !processIsAlive(pid);
}

/**
 * Restarts a running supervisor whose bundle fingerprint is not the current one.
 * The supervisor is detached and survives plugin reloads by design, so without this
 * a stale bundle would keep serving old code indefinitely. Restarting it closes its
 * browser sessions; profiles and logins are preserved.
 */
async function restartStaleSupervisor(): Promise<void> {
  const paths = resolveSupervisorPaths();
  let reported: string | null;
  try {
    const endpoint = JSON.parse(await readFile(paths.endpoint, "utf8")) as {
      bundleFingerprint?: unknown;
    };
    reported =
      typeof endpoint.bundleFingerprint === "string" &&
      /^[a-f0-9]{64}$/u.test(endpoint.bundleFingerprint)
        ? endpoint.bundleFingerprint
        : null;
  } catch {
    return; // No supervisor is running; connect() will launch the current bundle.
  }
  const expected = await readBundleFingerprint(resolveBrowserRuntimeRoot(resolveDataDir()));
  if (!expected || reported === expected) return;
  let pid: number;
  try {
    pid = Number.parseInt(await readFile(join(paths.lock, "pid"), "utf8"), 10);
  } catch {
    console.warn(
      "super-browser: supervisor bundle is stale but its pid is unreadable; not restarting it",
    );
    return;
  }
  if (!Number.isSafeInteger(pid) || !processIsAlive(pid)) return;
  console.warn(
    `super-browser: restarting stale browser supervisor (running ${reported ?? "legacy bundle"}, expected ${expected}); open browser sessions will restart`,
  );
  try {
    process.kill(pid, "SIGTERM");
  } catch {
    return;
  }
  if (!(await waitForProcessExit(pid, 10_000))) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      return;
    }
    await waitForProcessExit(pid, 5_000);
  }
}

async function launchSupervisor(): Promise<void> {
  await ensureBrowserRuntime();
  const supervisorPath = join(resolveBrowserRuntimeRoot(resolveDataDir()), "supervisor.cjs");
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  const child = spawn(process.execPath, [supervisorPath], {
    detached: true,
    stdio: "ignore",
    env: { ...process.env, [DATA_DIR_ENV]: resolveDataDir() },
  });
  child.once("spawn", () => {
    child.unref();
    resolve();
  });
  child.once("error", reject);
  await promise;
}

async function getProductionManager(): Promise<RemoteBrowserManager> {
  if (productionStopped) throw new Error("Super Browser plugin is stopping");
  if (productionManager) return productionManager;
  productionStart ??= (async () => {
    const manager = new RemoteBrowserManager(
      new SupervisorClient({
        bridgeId: randomUUID(),
        paths: resolveSupervisorPaths(),
        launch: launchSupervisor,
      }),
    );
    await ensureBrowserRuntime();
    await restartStaleSupervisor();
    await manager.connect();
    if (productionStopped) {
      manager.disconnect();
      throw new Error("Super Browser plugin is stopping");
    }
    productionManager = manager;
    return manager;
  })();
  try {
    return await productionStart;
  } finally {
    productionStart = null;
  }
}

/** Claim the supervisor bridge on plugin load so live agent tickets stay usable across reloads. */
export async function connectBrowserSupervisor(): Promise<void> {
  await getProductionManager();
}

export async function issueAgentTicket(ticket: string): Promise<void> {
  await (await getProductionManager()).issueAgentTicket(ticket);
}

export async function bindAgentTicket(
  ticket: string,
  agentId: string,
  workspaceId: string,
): Promise<void> {
  await (await getProductionManager()).bindAgentTicket(ticket, agentId, workspaceId);
}

export async function revokeAgentBrowserAccess(agentId: string): Promise<void> {
  await (await getProductionManager()).revokeAgent(agentId);
}

const viewerOwners = new ViewerOwners();

/** The manager, once the caller is shown to own the viewer and still see its workspace. */
async function ownedManager(viewerToken: string, context: PluginHandlerContext) {
  await viewerOwners.require(viewerToken, context);
  return getProductionManager();
}

export async function handleAttachBrowser(
  input: AttachInput,
  context: PluginHandlerContext,
): Promise<AttachOutput> {
  await requireWorkspace(context, input.workspaceId);
  const attached = await (await getProductionManager()).attach(
    input.workspaceId,
    input.viewerLabel,
    input.tabId,
  );
  viewerOwners.record(attached.viewerToken, context, input.workspaceId);
  return attached;
}

export async function handleListBrowserTabs(
  {
    viewerToken,
  }: {
    viewerToken: string;
  },
  context: PluginHandlerContext,
): Promise<ListTabsOutput> {
  return (await ownedManager(viewerToken, context)).listTabs(viewerToken);
}

export async function handleCreateBrowserTab(
  {
    viewerToken,
  }: {
    viewerToken: string;
  },
  context: PluginHandlerContext,
): Promise<CreateTabOutput> {
  return (await ownedManager(viewerToken, context)).createTab(viewerToken);
}

export async function handleCloseBrowserTab(
  input: CloseTabInput,
  context: PluginHandlerContext,
): Promise<CloseTabOutput> {
  return (await ownedManager(input.viewerToken, context)).closeTab(input);
}

export async function handleDetachBrowser(
  { viewerToken }: DetachInput,
  context: PluginHandlerContext,
): Promise<DetachOutput> {
  if (!viewerOwners.owns(viewerToken, context)) return { detached: false };
  viewerOwners.forget(viewerToken);
  return (await getProductionManager()).detach(viewerToken);
}

export async function handleCloseBrowser(
  input: CloseInput,
  context: PluginHandlerContext,
): Promise<CloseOutput> {
  return (await ownedManager(input.viewerToken, context)).close(input);
}

export async function handleReopenBrowser(
  input: ReopenInput,
  context: PluginHandlerContext,
): Promise<ReopenOutput> {
  await requireWorkspace(context, input.workspaceId);
  return (await getProductionManager()).reopen(input.workspaceId);
}

export async function handleWorkspaceArchived(workspaceId: string): Promise<void> {
  if (productionStopped) return;
  await (await getProductionManager()).archiveWorkspace(workspaceId);
}

export async function handleListOpenBrowserWorkspaces(
  _input: unknown,
  context: PluginHandlerContext,
): Promise<ListOpenOutput> {
  const open = await (await getProductionManager()).listOpenWorkspaceIds();
  if (open.length === 0) return { workspaceIds: open };
  const visible = new Set((await listAllWorkspaces(context.paseo)).map(({ id }) => id));
  return { workspaceIds: open.filter((id) => visible.has(id)) };
}

export async function handleCaptureBrowser(
  { viewerToken, quality, knownFrameId }: CaptureInput,
  context: PluginHandlerContext,
): Promise<CaptureOutput> {
  return (await ownedManager(viewerToken, context)).capture(viewerToken, quality, knownFrameId);
}

export async function handleAcquireControl(
  { viewerToken, takeover }: AcquireControlInput,
  context: PluginHandlerContext,
): Promise<AcquireControlOutput> {
  return (await ownedManager(viewerToken, context)).acquireControl(viewerToken, takeover);
}

export async function handleReleaseControl(
  { viewerToken, controlToken }: ReleaseControlInput,
  context: PluginHandlerContext,
): Promise<ReleaseControlOutput> {
  return (await ownedManager(viewerToken, context)).releaseControl(viewerToken, controlToken);
}

export async function handleNavigateBrowser(
  input: NavigateInput,
  context: PluginHandlerContext,
): Promise<NavigateOutput> {
  return (await ownedManager(input.viewerToken, context)).navigate(input);
}

export async function handleResizeBrowser(
  input: ResizeInput,
  context: PluginHandlerContext,
): Promise<ResizeOutput> {
  return (await ownedManager(input.viewerToken, context)).resize(input);
}

export async function handleSetCaptureDensity(
  input: DensityInput,
  context: PluginHandlerContext,
): Promise<DensityOutput> {
  return (await ownedManager(input.viewerToken, context)).setCaptureDensity(input);
}

export async function handleApplyDevicePreset(
  input: ApplyDevicePresetInput,
  context: PluginHandlerContext,
): Promise<ApplyDevicePresetOutput> {
  return (await ownedManager(input.viewerToken, context)).applyDevicePreset(input);
}

export async function handleSendBrowserInput(
  input: SendInput,
  context: PluginHandlerContext,
): Promise<SendOutput> {
  return (await ownedManager(input.viewerToken, context)).sendInput(input);
}

/** Human-viewer live gestures use the existing authenticated supervisor, never an agent ticket. */
export async function handleBeginBrowserGesture(
  input: BeginGestureInput,
  context: PluginHandlerContext,
): Promise<BeginGestureOutput> {
  return (await ownedManager(input.viewerToken, context)).beginGesture(input);
}

export async function handleUpdateBrowserGesture(
  input: UpdateGestureInput,
  context: PluginHandlerContext,
): Promise<UpdateGestureOutput> {
  return (await ownedManager(input.viewerToken, context)).updateGesture(input);
}

export async function handleEndBrowserGesture(
  input: EndGestureInput,
  context: PluginHandlerContext,
): Promise<EndGestureOutput> {
  return (await ownedManager(input.viewerToken, context)).endGesture(input);
}

export async function handleKeepAliveBrowserGesture(
  input: KeepAliveGestureInput,
  context: PluginHandlerContext,
): Promise<KeepAliveGestureOutput> {
  return (await ownedManager(input.viewerToken, context)).keepAliveGesture(input);
}

export async function handleGetBrowserVideoSettings(): Promise<VideoSettingsOutput> {
  return (await getProductionManager()).videoSettings();
}

/** Host-wide: any current viewer may flip it, and open browsers relaunch to apply it. */
export async function handleSetBrowserVideoSettings(
  input: SetVideoSettingsInput,
  context: PluginHandlerContext,
): Promise<VideoSettingsOutput> {
  return (await ownedManager(input.viewerToken, context)).setVideoSettings(input);
}

export async function cleanupBrowserServer(): Promise<void> {
  productionStopped = true;
  if (productionStart) await productionStart.catch(() => undefined);
  productionManager?.disconnect();
  productionManager = null;
  viewerOwners.clear();
}

/** Read bounded native video without acquiring control or exposing another transport. */
export async function handleReadBrowserVideo(
  input: BrowserVideoReadInput,
  context: PluginHandlerContext,
): Promise<BrowserVideoReadReply> {
  return (await ownedManager(input.viewerToken, context)).readVideo(input);
}
