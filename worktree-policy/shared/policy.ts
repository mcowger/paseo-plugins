import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

const modeSchema = z.enum([
  "none",
  "default-local",
  "default-worktree",
  "always-local",
  "always-worktree",
]);

export type Mode = z.infer<typeof modeSchema>;
export type Isolation = "local" | "worktree";

export const MODE_OPTIONS: { value: Mode; label: string }[] = [
  { value: "none", label: "No policy (Paseo's last choice)" },
  { value: "default-local", label: "Default to local" },
  { value: "default-worktree", label: "Default to worktree" },
  { value: "always-local", label: "Never use a worktree" },
  { value: "always-worktree", label: "Always use a worktree" },
];

export const policySettings = defineSettings({
  id: "policy",
  scope: "host",
  version: 1,
  schema: z.object({
    fallback: modeSchema.default("none"),
    projects: z.record(z.string(), modeSchema).default({}),
  }),
});

export type Policy = z.output<typeof policySettings.schema>;

export function resolveMode(policy: Policy, projectId: string | undefined): Mode {
  return (projectId === undefined ? undefined : policy.projects[projectId]) ?? policy.fallback;
}

export function preferredIsolation(mode: Mode): Isolation | null {
  if (mode === "none") return null;
  return mode.endsWith("worktree") ? "worktree" : "local";
}
