import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const hostPreferences = defineSettings({
  id: "usage-hosts",
  scope: "device",
  version: 1,
  schema: z.object({
    hostIds: z.array(z.string()).optional(),
    accounts: z.record(z.string(), z.array(z.string())).default({}),
    labels: z.record(z.string(), z.string().max(40)).default({}),
  }),
});

export function hostSectionLabel(
  labels: Readonly<Record<string, string>>,
  hostId: string,
  fallback: string,
) {
  return labels[hostId]?.trim() || fallback;
}
