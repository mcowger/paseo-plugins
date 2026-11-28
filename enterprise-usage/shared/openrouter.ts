import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

const spend = z.number().finite().nonnegative().nullable();
export const openRouterReadingSchema = z.object({
  today: spend,
  week: spend,
  month: spend,
  monthlyLimit: spend,
  limitLabel: z.string().nullable(),
  updatedAt: z.string(),
  stale: z.boolean(),
});
export const openRouterStateSchema = z.object({
  status: z.enum(["available", "stale", "unavailable", "not-configured"]),
  reading: openRouterReadingSchema.nullable(),
});
export const openRouterRpc = defineRpc({
  name: "openrouter.usage.read",
  input: z.object({ refresh: z.boolean().default(false) }).strict(),
  output: openRouterStateSchema,
});
export type OpenRouterReading = z.infer<typeof openRouterReadingSchema>;
export type OpenRouterState = z.infer<typeof openRouterStateSchema>;
