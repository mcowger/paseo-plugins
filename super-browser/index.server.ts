import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import type {
  PluginHookContext,
  PluginServerContext,
  PluginSessionOpenRequest,
} from "@getpaseo/plugin/server";
import {
  bindAgentTicket,
  cleanupBrowserServer,
  connectBrowserSupervisor,
  ensureBrowserRuntime,
  handleAcquireControl,
  handleApplyDevicePreset,
  handleAttachBrowser,
  handleBeginBrowserGesture,
  handleCaptureBrowser,
  handleCloseBrowser,
  handleCloseBrowserTab,
  handleCreateBrowserTab,
  handleDetachBrowser,
  handleEndBrowserGesture,
  handleGetBrowserVideoSettings,
  handleKeepAliveBrowserGesture,
  handleListBrowserTabs,
  handleListOpenBrowserWorkspaces,
  handleNavigateBrowser,
  handleReadBrowserVideo,
  handleReleaseControl,
  handleReopenBrowser,
  handleResizeBrowser,
  handleSendBrowserInput,
  handleSetBrowserVideoSettings,
  handleSetCaptureDensity,
  handleUpdateBrowserGesture,
  handleWorkspaceArchived,
  issueAgentTicket,
  revokeAgentBrowserAccess,
} from "./server/browser";
import { readFolderTags } from "./server/folder-tags";
import { resolveBrowserRuntimeRoot } from "./server/runtime-path";
import { removeOrphanProfiles, removeWorkspaceProfile } from "./server/storage-cleanup";
import { listAllWorkspaces } from "./server/workspace-list";
import {
  type AgentAccess,
  accessFromState,
  agentAccessSettings,
  agentGetsBrowser,
  agentGetsBrowserAtOpen,
  DEFAULT_AGENT_ACCESS,
} from "./shared/agent-access";
import {
  EVALUATE_ENV,
  HAR_RECORDING_ENV,
  NETWORK_BODIES_ENV,
  NETWORK_BODY_INLINE_BYTES_ENV,
  STORAGE_ACCESS_ENV,
} from "./shared/agent-inspect";
import {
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
} from "./shared/browser";
import { browserDisplayPreferences } from "./shared/browser-display-preferences";
import { readBrowserVideoRpc } from "./shared/browser-video";

const TICKET_ENV = "PASEO_SUPER_BROWSER_TICKET";
const MCP_SERVER_ID = "super-browser";
const TICKET_ISSUE_TIMEOUT_MS = 2_000;
const ACCESS_DECISION_TIMEOUT_MS = 2_000;

/** The result of `work`, or a rejection when it has not settled within `ms`. */
async function withinDeadline<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
        timer.unref();
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function issueTicketWithinDeadline(ticket: string): Promise<boolean> {
  try {
    await withinDeadline(
      issueAgentTicket(ticket),
      TICKET_ISSUE_TIMEOUT_MS,
      "Super Browser ticket issuance timed out",
    );
    return true;
  } catch {
    return false;
  }
}

function paseoHome(): string {
  return process.env.PASEO_HOME ?? join(homedir(), ".paseo");
}

function mcpBundlePath(): string {
  return join(resolveBrowserRuntimeRoot(paseoHome()), "super-browser-mcp.cjs");
}

/** Fields of the session-open request that only newer Paseo releases send. */
interface OptionalOpenFields {
  provider?: string;
  labels?: Readonly<Record<string, string>>;
  background?: boolean;
  mcpServers?: Record<string, unknown>;
}

/** The stdio server entry that runs the browser adapter for one ticket. */
function browserMcpServer(ticket: string, access: AgentAccess) {
  return {
    type: "stdio" as const,
    command: process.execPath,
    args: [mcpBundlePath()],
    env: {
      PASEO_HOME: paseoHome(),
      [TICKET_ENV]: ticket,
      [EVALUATE_ENV]: access.evaluate ? "1" : "0",
      [HAR_RECORDING_ENV]: access.harRecording ? "1" : "0",
      [NETWORK_BODIES_ENV]: access.networkBodies ? "1" : "0",
      [STORAGE_ACCESS_ENV]: access.storageAccess ? "1" : "0",
      [NETWORK_BODY_INLINE_BYTES_ENV]: String(access.networkBodyInlineBytes),
      ELECTRON_RUN_AS_NODE: "1",
    },
  };
}

export default function contribute(server: PluginServerContext) {
  server.registerSettings(browserDisplayPreferences);
  const agentAccess = server.registerSettings(agentAccessSettings);
  // Directory installs never run the manifest build, so prepare the browser runtime in the
  // background; a missing or stale runtime is then rebuilt before the first agent needs it.
  void ensureBrowserRuntime().catch((error: unknown) => {
    console.warn(
      `super-browser: browser runtime preparation failed (${error instanceof Error ? error.message : "error"}); retrying on next use`,
    );
  });
  void connectBrowserSupervisor().catch((error: unknown) => {
    console.warn(
      `super-browser: browser supervisor connection failed (${error instanceof Error ? error.message : "error"}); retrying on next use`,
    );
  });
  // The deadline covers the settings read alone: a setting that cannot be read in time is an unreadable
  // setting, and that falls back to the default (every new agent).
  // `quiet` is for the session-open path, which runs on every open: the fallback is still taken, without a log line each time.
  const readAccess = async (quiet = false) => {
    try {
      const state = await withinDeadline(
        Promise.resolve(agentAccess.read()),
        ACCESS_DECISION_TIMEOUT_MS,
        "the read timed out",
      );
      const access = accessFromState(state);
      if (access === DEFAULT_AGENT_ACCESS && !quiet) {
        console.warn(
          `super-browser: the agent-access setting is ${state?.status ?? "missing"}; every new agent gets the browser tool`,
        );
      }
      return access;
    } catch (error) {
      if (!quiet) {
        console.warn(
          `super-browser: the agent-access setting could not be read (${error instanceof Error ? error.message : "error"}); every new agent gets the browser tool`,
        );
      }
      return DEFAULT_AGENT_ACCESS;
    }
  };
  // The workspace lookup has its own deadline; a timeout or any other failure there is no match.
  const lookupWorkspaces = async (paseo: PluginHookContext["paseo"]) => {
    try {
      return await withinDeadline(
        listAllWorkspaces(paseo),
        ACCESS_DECISION_TIMEOUT_MS,
        "the workspace lookup timed out",
      );
    } catch (error) {
      console.warn(
        `super-browser: the workspace lookup failed (${error instanceof Error ? error.message : "error"}); the agent is not matched to a workspace or project`,
      );
      throw error;
    }
  };
  server.handle(attachBrowserRpc, handleAttachBrowser);
  server.handle(detachBrowserRpc, handleDetachBrowser);
  server.handle(closeBrowserRpc, handleCloseBrowser);
  server.handle(closeBrowserTabRpc, handleCloseBrowserTab);
  server.handle(createBrowserTabRpc, handleCreateBrowserTab);
  server.handle(listBrowserTabsRpc, handleListBrowserTabs);
  server.handle(reopenBrowserRpc, handleReopenBrowser);
  server.handle(captureBrowserRpc, handleCaptureBrowser);
  server.handle(setCaptureDensityRpc, handleSetCaptureDensity);
  server.handle(readBrowserVideoRpc, handleReadBrowserVideo);
  server.handle(listOpenBrowserWorkspacesRpc, handleListOpenBrowserWorkspaces);
  server.handle(acquireControlRpc, handleAcquireControl);
  server.handle(releaseControlRpc, handleReleaseControl);
  server.handle(beginBrowserGestureRpc, handleBeginBrowserGesture);
  server.handle(updateBrowserGestureRpc, handleUpdateBrowserGesture);
  server.handle(endBrowserGestureRpc, handleEndBrowserGesture);
  server.handle(keepAliveBrowserGestureRpc, handleKeepAliveBrowserGesture);
  server.handle(getBrowserVideoSettingsRpc, handleGetBrowserVideoSettings);
  server.handle(setBrowserVideoSettingsRpc, handleSetBrowserVideoSettings);
  server.handle(navigateBrowserRpc, handleNavigateBrowser);
  server.handle(resizeBrowserRpc, handleResizeBrowser);
  server.handle(applyDevicePresetRpc, handleApplyDevicePreset);
  server.handle(sendBrowserInputRpc, handleSendBrowserInput);
  server.addHook("agent.create.before", async ({ request }, context) => {
    if (request.config.internal) return request;
    // Decide before any ticket or supervisor work, so an agent that is not allowed costs nothing.
    const access = await readAccess();
    const allowed = await agentGetsBrowser(access, request.config, () =>
      lookupWorkspaces(context.paseo),
    );
    if (!allowed) return request;
    const ticket = randomBytes(32).toString("base64url");
    if (!(await issueTicketWithinDeadline(ticket))) return request;
    return {
      ...request,
      env: { ...request.env, [TICKET_ENV]: ticket },
      config: {
        ...request.config,
        mcpServers: {
          ...request.config.mcpServers,
          [MCP_SERVER_ID]: browserMcpServer(ticket, access),
        },
      },
    };
  });

  server.addHook("agent.open.before", async ({ request }, context) => {
    const ticket = request.env[TICKET_ENV];
    if (request.reason === "create" && ticket) {
      if (request.purpose !== "interactive" || !request.workspaceId) return request;
      const { agentId, workspaceId } = request;
      const bind = () =>
        withinDeadline(
          bindAgentTicket(ticket, agentId, workspaceId),
          TICKET_ISSUE_TIMEOUT_MS,
          "Super Browser ticket binding timed out",
        );
      try {
        try {
          await bind();
        } catch (error) {
          // The supervisor no longer holds the ticket (expired before the session opened, or lost). The agent's stored
          // MCP server still carries it, so registering the same ticket again restores access. Other rejections stand.
          if (!(error instanceof Error && error.message === "Unknown agent ticket")) throw error;
          if (!(await issueTicketWithinDeadline(ticket))) throw error;
          await bind();
        }
      } catch (error) {
        console.warn(
          `super-browser: could not bind the agent's browser ticket (${error instanceof Error ? error.message : "error"}); the session opens without browser access`,
        );
      }
      const { [TICKET_ENV]: _ticket, ...environment } = request.env;
      return { ...request, env: environment };
    }
    // The env ticket is the only signal that the create hook already stored the server on this agent: the host sends
    // mcpServers as {} to out-of-process plugins, so that field says nothing about what is stored.
    if (ticket) return request;
    return injectForSession(request, context);
  });

  // Session-only servers get a fresh ticket on each open, so list changes apply on resume.
  const injectForSession = async (
    request: PluginSessionOpenRequest,
    context: PluginHookContext | undefined,
  ) => {
    // Older Paseo releases (0.13) do not send labels, a background flag or MCP servers on this request, so a missing field
    // never matches, and an omitted background flag keeps any list from matching (it cannot
    // be told from a helper). The open request carries the provider, the workspace id and the labels; only the project is looked up.
    const { labels, background, mcpServers, provider } = request as PluginSessionOpenRequest &
      OptionalOpenFields;
    if (request.purpose !== "interactive" || background === true || !request.workspaceId)
      return request;
    const projectOf = async (workspaceId: string) =>
      (await lookupWorkspaces(context?.paseo as PluginHookContext["paseo"])).find(
        (workspace) => workspace.id === workspaceId,
      )?.projectId ?? undefined;
    const access = await readAccess(true);
    let tagged = labels;
    if (labels !== undefined && request.cwd !== undefined) {
      try {
        tagged = { ...(await readFolderTags(request.cwd)), ...labels };
      } catch (error) {
        console.warn(
          `super-browser: could not read the folder tags (${error instanceof Error ? error.message : "error"}); the session opens without browser access`,
        );
        return request;
      }
    }
    const allowed = await agentGetsBrowserAtOpen(
      access,
      { provider, workspaceId: request.workspaceId, labels: tagged, background },
      projectOf,
    );
    if (!allowed) return request;
    const ticket = randomBytes(32).toString("base64url");
    if (!(await issueTicketWithinDeadline(ticket))) {
      console.warn("super-browser: could not issue a browser ticket; the session opens without it");
      return request;
    }
    try {
      await withinDeadline(
        bindAgentTicket(ticket, request.agentId, request.workspaceId),
        TICKET_ISSUE_TIMEOUT_MS,
        "Super Browser ticket binding timed out",
      );
    } catch (error) {
      console.warn(
        `super-browser: could not bind the browser ticket (${error instanceof Error ? error.message : "error"}); the session opens without it`,
      );
      return request;
    }
    return {
      ...request,
      mcpServers: {
        ...mcpServers,
        [MCP_SERVER_ID]: browserMcpServer(ticket, access),
      },
    } as PluginSessionOpenRequest;
  };

  server.addHook("agent.archive.after", async ({ agent }) => {
    await revokeAgentBrowserAccess(agent.id);
  });

  const sweepProfiles = async (paseo: PluginHookContext["paseo"]) => {
    try {
      await removeOrphanProfiles(paseoHome(), () => listAllWorkspaces(paseo));
    } catch (error) {
      console.warn(
        `super-browser: could not remove unused profiles (${error instanceof Error ? error.message : "error"})`,
      );
    }
  };
  server.addHook("workspace.archive.after", async ({ workspace }, context) => {
    await handleWorkspaceArchived(workspace.id);
    await removeWorkspaceProfile(paseoHome(), workspace.id);
    await sweepProfiles(context.paseo);
  });

  // Hosts newer than the 0.22.4 baseline give the entry its own client, so the sweep can run at
  // startup. Older ones run it at the next workspace archive.
  const { paseo } = server as PluginServerContext & { paseo?: PluginHookContext["paseo"] };
  if (paseo) void sweepProfiles(paseo);

  return cleanupBrowserServer;
}
