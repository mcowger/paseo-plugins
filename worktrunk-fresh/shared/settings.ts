import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const BASE_MODES = ["latest", "remote", "local"] as const;
export type BaseMode = (typeof BASE_MODES)[number];

const policySchema = z.object({
  baseMode: z.enum(BASE_MODES).default("latest"),
  respectUserConfig: z.boolean().default(true),
  respectRepoConfig: z.boolean().default(true),
});

export const worktreeSettings = defineSettings({
  id: "worktrees",
  scope: "host",
  version: 1,
  schema: policySchema,
});

export type WorktreePolicy = z.infer<typeof policySchema>;

export const DEFAULT_POLICY: WorktreePolicy = policySchema.parse({});

/** Metadata keys written by the New workspace item. A missing key means the Settings default. */
export const METADATA_KEYS = {
  baseMode: "worktrunk-fresh.baseMode",
  respectUserConfig: "worktrunk-fresh.respectUserConfig",
  respectRepoConfig: "worktrunk-fresh.respectRepoConfig",
} as const;

export function policyFromMetadata(
  metadata: Readonly<Record<string, unknown>> | undefined,
  defaults: WorktreePolicy,
): WorktreePolicy {
  const mode = metadata?.[METADATA_KEYS.baseMode];
  const user = metadata?.[METADATA_KEYS.respectUserConfig];
  const repo = metadata?.[METADATA_KEYS.respectRepoConfig];
  return {
    baseMode: BASE_MODES.find((m) => m === mode) ?? defaults.baseMode,
    respectUserConfig: typeof user === "boolean" ? user : defaults.respectUserConfig,
    respectRepoConfig: typeof repo === "boolean" ? repo : defaults.respectRepoConfig,
  };
}
