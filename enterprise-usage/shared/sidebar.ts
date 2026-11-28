import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const sidebarPreferences = defineSettings({
  id: "sidebar",
  scope: "host",
  version: 1,
  schema: z.object({
    orientation: z.enum(["horizontal", "vertical"]).default("horizontal"),
    meterHeight: z.number().int().min(16).max(240).default(56),
    providers: z
      .array(z.enum(["claude", "codex", "openrouter"]))
      .default(["claude", "codex", "openrouter"]),
    openRouterValues: z
      .array(z.enum(["daily", "weekly", "monthSpend", "monthly", "limit", "status"]))
      .default(["daily", "monthly", "limit"]),
    showPercent: z.boolean().default(true),
  }),
});

export type SidebarOptions = z.output<typeof sidebarPreferences.schema>;
export const defaultSidebarOptions = sidebarPreferences.schema.parse({});
