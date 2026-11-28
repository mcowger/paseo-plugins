import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const hostPreferences = defineSettings({
  id: "usage-hosts",
  scope: "device",
  version: 1,
  schema: z.object({
    hostIds: z.array(z.string()).optional(),
    accounts: z.record(z.string(), z.array(z.string())).default({}),
  }),
});
