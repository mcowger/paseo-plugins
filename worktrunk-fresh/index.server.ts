import { homedir } from "node:os";
import { join } from "node:path";
import { execCommand, type PluginServerContext } from "@getpaseo/plugin/server";
import {
  changeRequestCorrelationKey,
  correlationKey,
  createOverrideStore,
  overridesFromMetadata,
} from "./server/override-store.js";
import { createWithWorktrunk, removeWithWorktrunk, restoreWithWorktrunk } from "./server/wt.js";
import { DEFAULT_POLICY, type WorktreePolicy, worktreeSettings } from "./shared/settings.js";

/** Long enough for the create request to reach the worktree manager; short enough not to leak. */
const OVERRIDE_TTL_MS = 5 * 60_000;

/** Expands `~` and `~/...` only; `~user` is left alone. */
function expandHome(path: string): string {
  if (path === "~") return homedir();
  if (path.startsWith("~/")) return join(homedir(), path.slice(2));
  return path;
}

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(worktreeSettings);
  const overrides = createOverrideStore({
    ttlMs: OVERRIDE_TTL_MS,
    onExpired: () =>
      console.warn(
        "[worktrunk-fresh] workspace overrides expired before their worktree was created; Settings defaults applied.",
      ),
  });

  async function defaults(): Promise<WorktreePolicy> {
    const state = await settings.read();
    if (state.status === "ready") return state.values;
    console.warn(`[worktrunk-fresh] Settings are invalid (${state.error}); using defaults.`);
    return DEFAULT_POLICY;
  }

  const cleanups = [
    server.addHook("workspace.create.before", async ({ request }) => {
      if (request.source.kind !== "worktree") return;
      const found = overridesFromMetadata(request.metadata);
      if (!found) return;
      const source = request.source;
      if (!source.cwd) {
        console.warn(
          "[worktrunk-fresh] workspace overrides need a source cwd to correlate with the worktree; Settings defaults applied.",
        );
        return;
      }
      let sourceCheckout: string;
      try {
        const { stdout } = await execCommand("git", ["rev-parse", "--show-toplevel"], {
          cwd: expandHome(source.cwd),
        });
        sourceCheckout = stdout.trim();
      } catch {
        console.warn(
          "[worktrunk-fresh] could not resolve the source checkout for workspace overrides; Settings defaults applied.",
        );
        return;
      }
      const changeRequestNumber = source.checkoutSource?.number ?? source.githubPrNumber;
      if (changeRequestNumber !== undefined) {
        overrides.stash(changeRequestCorrelationKey(sourceCheckout, changeRequestNumber), found);
        return;
      }
      const branch =
        source.action === "checkout"
          ? source.refName?.trim() || undefined
          : (source.branchName ?? source.worktreeSlug ?? "worktree");
      if (branch === undefined) return;
      overrides.stash(correlationKey(sourceCheckout, branch), found);
    }),

    server.registerWorktreeManager({
      create: async (request, { signal }) => {
        const key =
          request.kind === "checkout-change-request"
            ? changeRequestCorrelationKey(request.sourceCheckout, request.changeRequestNumber)
            : request.kind === "checkout-github-pr"
              ? changeRequestCorrelationKey(request.sourceCheckout, request.githubPrNumber)
              : correlationKey(request.sourceCheckout, request.branch);
        const policy = { ...(await defaults()), ...overrides.take(key) };
        return createWithWorktrunk(request, policy, signal);
      },
      remove: async (request, { signal }) => removeWithWorktrunk(request, await defaults(), signal),
      restore: async (request, { signal }) =>
        restoreWithWorktrunk(request, await defaults(), signal),
    }),
  ];

  return () => {
    for (const cleanup of cleanups) cleanup();
  };
}
