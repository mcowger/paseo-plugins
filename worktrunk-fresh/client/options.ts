import { BASE_MODES, type BaseMode, METADATA_KEYS, type WorktreePolicy } from "../shared/settings";

const BASE_MODE_DETAILS: Record<BaseMode, { label: string; hint: string }> = {
  latest: {
    label: "Latest",
    hint: "Fetch the base branch, then branch from it.",
  },
  remote: {
    label: "Remote",
    hint: "Branch from the remote ref as last fetched. No fetch.",
  },
  local: {
    label: "Local",
    hint: "Branch from the local branch as it is. Never fast-forwarded.",
  },
};

export const BASE_MODE_OPTIONS = BASE_MODES.map((value) => ({
  value,
  label: BASE_MODE_DETAILS[value].label,
  hint: BASE_MODE_DETAILS[value].hint,
}));

export const USER_CONFIG_LABEL = "Respect user wt config";
export const USER_CONFIG_HINT =
  "Off ignores your wt config and places the worktree at Paseo's path (wt switch --path).";
export const REPO_CONFIG_LABEL = "Respect repo wt config";
export const REPO_CONFIG_HINT =
  "On runs repo hooks unattended. Off passes --no-hooks, which also skips your user hooks.";

export function baseModeOption(mode: BaseMode) {
  return BASE_MODE_DETAILS[mode];
}

export type MetadataPatch = Record<string, string | boolean | null>;

/** Writes an override only when it differs from the default; `null` removes the key. */
function overridePatch(
  metadataKey: string,
  value: string | boolean,
  defaultValue: string | boolean,
): MetadataPatch {
  return { [metadataKey]: value === defaultValue ? null : value };
}

export function baseModeOverride(value: BaseMode, defaults: WorktreePolicy): MetadataPatch {
  return overridePatch(METADATA_KEYS.baseMode, value, defaults.baseMode);
}

export function userConfigOverride(value: boolean, defaults: WorktreePolicy): MetadataPatch {
  return overridePatch(METADATA_KEYS.respectUserConfig, value, defaults.respectUserConfig);
}

export function repoConfigOverride(value: boolean, defaults: WorktreePolicy): MetadataPatch {
  return overridePatch(METADATA_KEYS.respectRepoConfig, value, defaults.respectRepoConfig);
}

/** Overrides that differ from the defaults, as short phrases. Omits the base mode when it does not apply. */
export function overrideSummary(
  policy: WorktreePolicy,
  defaults: WorktreePolicy,
  baseModeApplies: boolean,
): string[] {
  const parts: string[] = [];
  if (baseModeApplies && policy.baseMode !== defaults.baseMode) {
    parts.push(`${baseModeOption(policy.baseMode).label} base`);
  }
  if (policy.respectUserConfig !== defaults.respectUserConfig) {
    parts.push(policy.respectUserConfig ? "user config on" : "user config off");
  }
  if (policy.respectRepoConfig !== defaults.respectRepoConfig) {
    parts.push(policy.respectRepoConfig ? "repo config on" : "repo config off");
  }
  return parts;
}
