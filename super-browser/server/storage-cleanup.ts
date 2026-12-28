// Reclaims disk under `<PASEO_HOME>/plugin-data/super-browser`: per-workspace
// Chromium profiles and the heavy assets of superseded runtime builds.
import { createHash } from "node:crypto";
import { readdir, rm, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { resolveBrowserRuntimeRoot } from "./runtime-path";

const PROFILE_NAME = /^[a-f0-9]{64}$/u;
const RUNTIME_NAME = /^\.runtime-[0-9a-f-]{36}$/u;
/** A younger build may still be staging, before `runtime-current` points at it. */
const STAGING_GRACE_MS = 60 * 60 * 1000;
const REMOVE_OPTIONS = { recursive: true, force: true, maxRetries: 5, retryDelay: 200 } as const;

function dataRoot(paseoHome: string): string {
  return join(paseoHome, "plugin-data", "super-browser");
}

export function workspaceProfileName(workspaceId: string): string {
  return createHash("sha256").update(workspaceId).digest("hex");
}

async function directoryNames(path: string): Promise<string[]> {
  try {
    return await readdir(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export async function removeWorkspaceProfile(
  paseoHome: string,
  workspaceId: string,
): Promise<void> {
  await rm(
    join(dataRoot(paseoHome), "profiles", workspaceProfileName(workspaceId)),
    REMOVE_OPTIONS,
  );
}

/**
 * Removes profiles whose workspace the daemon no longer lists, which covers archives missed
 * while the plugin was not running. `listWorkspaces` must return every active workspace or throw.
 */
export async function removeOrphanProfiles(
  paseoHome: string,
  listWorkspaces: () => Promise<readonly { id: string }[]>,
): Promise<number> {
  const profiles = join(dataRoot(paseoHome), "profiles");
  // Read before listing: a profile created afterwards is never a candidate.
  const candidates = (await directoryNames(profiles)).filter((name) => PROFILE_NAME.test(name));
  if (candidates.length === 0) return 0;
  const workspaces = await listWorkspaces();
  // An empty answer is more likely a daemon that has not loaded than a reason to drop every login.
  if (workspaces.length === 0) return 0;
  const live = new Set(workspaces.map((workspace) => workspaceProfileName(workspace.id)));
  const orphans = candidates.filter((name) => !live.has(name));
  for (const name of orphans) await rm(join(profiles, name), REMOVE_OPTIONS);
  return orphans.length;
}

/**
 * Drops Chromium and packages from superseded builds. The small bundles stay, because an agent
 * session keeps launching the MCP entry of the build it was created with.
 * Only the supervisor may call this, once it holds the startup lock: no other browser is running.
 */
export async function pruneStaleRuntimes(
  paseoHome: string,
  ownRuntimeRoot: string,
  now: number = Date.now(),
): Promise<void> {
  const root = dataRoot(paseoHome);
  const keep = new Set([basename(resolveBrowserRuntimeRoot(paseoHome)), basename(ownRuntimeRoot)]);
  for (const name of await directoryNames(root)) {
    if (!RUNTIME_NAME.test(name) || keep.has(name)) continue;
    const runtime = join(root, name);
    if (now - (await stat(runtime)).mtimeMs < STAGING_GRACE_MS) continue;
    await rm(join(runtime, "chromium"), REMOVE_OPTIONS);
    await rm(join(runtime, "node_modules"), REMOVE_OPTIONS);
  }
}
