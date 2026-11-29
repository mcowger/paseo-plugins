import { execCommand } from "@getpaseo/plugin/server";
import type { BaseMode } from "../shared/settings.js";

const DEFAULT_REMOTE = "origin";

function warn(message: string): void {
  console.warn(`[worktrunk-fresh] ${message}`);
}

function errorText(error: unknown): string {
  const stderr =
    error instanceof Error && "stderr" in error && typeof error.stderr === "string"
      ? error.stderr
      : "";
  // Strip credentials from URLs that git may echo in its output.
  const text = stderr || (error instanceof Error ? error.message : String(error));
  return text.replace(/\/\/[^/\s@]+@/g, "//***@").trim();
}

async function git(repoRoot: string, args: string[], signal?: AbortSignal): Promise<string | null> {
  try {
    const { stdout } = await execCommand("git", args, { cwd: repoRoot, signal });
    return stdout.trim();
  } catch {
    return null;
  }
}

async function refExists(repoRoot: string, ref: string, signal?: AbortSignal): Promise<boolean> {
  return (
    (await git(repoRoot, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], signal)) !== null
  );
}

/** The remote and remote branch a local branch tracks; defaults to `origin` and the same name. */
async function upstreamOf(
  repoRoot: string,
  branch: string,
  signal?: AbortSignal,
): Promise<{ remote: string; branch: string }> {
  const remote = await git(repoRoot, ["config", "--get", `branch.${branch}.remote`], signal);
  const merge = await git(repoRoot, ["config", "--get", `branch.${branch}.merge`], signal);
  return {
    remote: remote || DEFAULT_REMOTE,
    branch: merge?.replace(/^refs\/heads\//, "") || branch,
  };
}

async function remoteExists(
  repoRoot: string,
  remote: string,
  signal?: AbortSignal,
): Promise<boolean> {
  const remotes = await git(repoRoot, ["remote"], signal);
  return (remotes?.split(/\r?\n/) ?? []).includes(remote);
}

/**
 * Resolve the ref a new worktree branches from.
 *
 * `latest` fetches only the base branch from its remote and uses the remote-tracking ref. `remote`
 * uses the remote-tracking ref as it is. `local` uses the local branch. The local branch is never
 * moved. When a mode cannot be honored, this warns and falls back to a usable ref; it never throws
 * over a base mode.
 */
export async function resolveBaseRef(options: {
  repoRoot: string;
  baseRef: string;
  mode: BaseMode;
  signal?: AbortSignal;
}): Promise<string> {
  const { repoRoot, mode, signal } = options;
  const branch = options.baseRef.replace(/^refs\/heads\//, "");
  if (!(await refExists(repoRoot, `refs/heads/${branch}`, signal))) {
    // Not a local branch (already a remote-tracking or other ref): nothing for a mode to change.
    return options.baseRef;
  }
  if (mode === "local") return branch;

  const upstream = await upstreamOf(repoRoot, branch, signal);
  const { remote } = upstream;
  const remoteRef = `refs/remotes/${remote}/${upstream.branch}`;
  if (!(await remoteExists(repoRoot, remote, signal))) {
    warn(
      `base mode "${mode}" needs remote "${remote}", which is not configured; using local "${branch}".`,
    );
    return branch;
  }

  if (mode === "latest") {
    try {
      await execCommand(
        "git",
        ["fetch", "--quiet", remote, `+refs/heads/${upstream.branch}:${remoteRef}`],
        { cwd: repoRoot, signal },
      );
    } catch (error) {
      warn(`fetch of "${branch}" from "${remote}" failed: ${errorText(error)}`);
    }
  }

  if (await refExists(repoRoot, remoteRef, signal)) return remoteRef;
  warn(`no remote-tracking ref for "${branch}" on "${remote}"; using local "${branch}".`);
  return branch;
}
