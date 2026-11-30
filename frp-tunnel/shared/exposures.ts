import { z } from "zod";

export const exposureSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  scriptName: z.string(),
  host: z.string(),
  port: z.number().int(),
  state: z.enum(["connecting", "ready", "error", "closed"]),
  url: z.string().nullable(),
  error: z.string().nullable(),
});

export type Exposure = z.infer<typeof exposureSchema>;

export const serviceRefSchema = z.object({
  workspaceId: z.string().min(1),
  scriptName: z.string().min(1),
});

export type ServiceRef = z.infer<typeof serviceRefSchema>;
