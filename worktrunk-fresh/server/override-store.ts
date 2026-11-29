import { BASE_MODES, type BaseMode, METADATA_KEYS } from "../shared/settings.js";

export interface PolicyOverrides {
  baseMode?: BaseMode;
  respectUserConfig?: boolean;
  respectRepoConfig?: boolean;
}

/** Overrides from workspace metadata. Returns undefined when no override key is present. */
export function overridesFromMetadata(
  metadata: Readonly<Record<string, unknown>> | undefined,
): PolicyOverrides | undefined {
  if (!metadata) return undefined;
  const overrides: PolicyOverrides = {};
  const mode = metadata[METADATA_KEYS.baseMode];
  const user = metadata[METADATA_KEYS.respectUserConfig];
  const repo = metadata[METADATA_KEYS.respectRepoConfig];
  if (mode !== undefined) {
    const found = BASE_MODES.find((m) => m === mode);
    if (found) overrides.baseMode = found;
  }
  if (typeof user === "boolean") overrides.respectUserConfig = user;
  if (typeof repo === "boolean") overrides.respectRepoConfig = repo;
  return Object.keys(overrides).length > 0 ? overrides : undefined;
}

export interface OverrideStore {
  stash(key: string, overrides: PolicyOverrides): void;
  /** Returns and removes the oldest unexpired entry for the key. */
  take(key: string): PolicyOverrides | undefined;
}

interface Entry {
  readonly overrides: PolicyOverrides;
  readonly expiresAt: number;
}

export function createOverrideStore(options: {
  ttlMs: number;
  now?: () => number;
  onExpired?: (key: string) => void;
}): OverrideStore {
  const now = options.now ?? Date.now;
  const entries = new Map<string, Entry[]>();

  function prune(time: number): void {
    for (const [key, queue] of entries) {
      const live = queue.filter((entry) => entry.expiresAt > time);
      for (let i = live.length; i < queue.length; i++) options.onExpired?.(key);
      if (live.length === 0) entries.delete(key);
      else entries.set(key, live);
    }
  }

  return {
    stash(key, overrides) {
      const time = now();
      prune(time);
      const queue = entries.get(key) ?? [];
      queue.push({ overrides, expiresAt: time + options.ttlMs });
      entries.set(key, queue);
    },
    take(key) {
      const time = now();
      prune(time);
      const queue = entries.get(key);
      const entry = queue?.shift();
      if (queue && queue.length === 0) entries.delete(key);
      return entry?.overrides;
    },
  };
}

/**
 * Correlation key shared by the workspace.create.before hook and the worktree manager.
 * The hook computes the branch the manager will see: `checkout` uses `refName`; `branch-off` uses
 * `branchName ?? worktreeSlug ?? "worktree"` (the same expression Paseo's resolver uses). The source
 * checkout is `git rev-parse --show-toplevel` of the request cwd, matching the manager's `sourceCheckout`.
 */
export function correlationKey(sourceCheckout: string, branch: string): string {
  return `branch\u0000${sourceCheckout}\u0000${branch}`;
}

/** Change-request checkouts are matched by source checkout and change-request number. */
export function changeRequestCorrelationKey(
  sourceCheckout: string,
  changeRequestNumber: number,
): string {
  return `change-request\u0000${sourceCheckout}\u0000${changeRequestNumber}`;
}
