import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const DEFAULT_SERVER_PORT = 7000;

export const frpSettings = defineSettings({
  id: "frp",
  scope: "host",
  version: 1,
  schema: z.object({
    binaryPath: z.string().trim().min(1).optional(),
    /** frps address that frpc connects to. */
    serverAddr: z.string().trim().min(1).optional(),
    serverPort: z.number().int().min(1).max(65535).optional(),
    /** Must match `auth.token` on frps. Stored in plugin settings and written to a 0600 temp file per exposure. */
    authToken: z.string().min(1).optional(),
    /** frps `subdomainHost`; each exposure is served at `<random>.<subdomainHost>`. */
    subdomainHost: z.string().trim().min(1).optional(),
    /**
     * Hostname label for each exposure, e.g. `{project}-{branch}`. Variables: project, branch,
     * worktree, service, random. Unset: a random `paseo-<hex>` label.
     */
    subdomainTemplate: z.string().trim().min(1).optional(),
    /** Scheme of the public URL. Use `https` when TLS terminates in front of frps. */
    publicScheme: z.enum(["https", "http"]).optional(),
    /** Public port, only when it differs from the scheme default (frps `vhostHTTPPort`). */
    publicPort: z.number().int().min(1).max(65535).optional(),
  }),
});

export type FrpSettings = z.infer<typeof frpSettings.schema>;
