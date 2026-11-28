import { z } from "zod";

/**
 * Serializable view model shared by the server handlers and the panel.
 *
 * A row carries the fields Plexus's logs table renders, plus what live behaviour needs: `startTime` for
 * the in-flight ticker and `status` for deciding whether a request is still running. Scoping by exact
 * `apiKey` happens on the server; the panel only displays the key name.
 */

export const connectionStateSchema = z.enum([
  "unconfigured",
  "connecting",
  "live",
  "degraded",
  "retrying",
  "unauthorized",
  "error",
]);

export type ConnectionState = z.infer<typeof connectionStateSchema>;

export const tokenBucketsSchema = z.object({
  input: z.number().nullable(),
  cached: z.number().nullable(),
  cacheWrite: z.number().nullable(),
  output: z.number().nullable(),
  reasoning: z.number().nullable(),
  estimated: z.boolean(),
});

export type TokenBuckets = z.infer<typeof tokenBucketsSchema>;

export const usageRowSchema = z.object({
  requestId: z.string().min(1),
  startTime: z.number(),
  /** Plexus `date` (ISO). The panel renders its time and date. */
  date: z.string().nullable(),
  /** Plexus `responseStatus` (`success`, `pending`, `error`, ...). Drives the status icon and the ticker. */
  status: z.string().nullable(),
  /** API key name the request was attributed to. */
  apiKey: z.string().nullable(),
  incomingApiType: z.string().nullable(),
  outgoingApiType: z.string().nullable(),
  isStreamed: z.boolean(),
  isRaw: z.boolean(),
  isPassthrough: z.boolean(),
  isVisionFallthrough: z.boolean(),
  /** Plexus `incomingModelAlias`: the name the client asked for. */
  incomingModelAlias: z.string().nullable(),
  /** Plexus `provider` (the route's provider). */
  provider: z.string().nullable(),
  /** Route model: `finalAttemptModel`, falling back to `selectedModelName`. Shown as `provider:model`. */
  modelSlug: z.string().nullable(),
  reasoningEffort: z.string().nullable(),
  serviceTier: z.string().nullable(),
  requestedServiceTier: z.string().nullable(),
  /** Request metadata: number of chat messages sent upstream. */
  messageCount: z.number().nullable(),
  /** Request metadata: number of tool definitions sent. */
  toolsDefined: z.number().nullable(),
  /** Response metadata: number of tool calls the model made. */
  toolCallsCount: z.number().nullable(),
  /** Plexus `finishReason` (`stop`, `tool_calls`, `length`, ...). */
  finishReason: z.string().nullable(),
  tokens: tokenBucketsSchema,
  costTotal: z.number().nullable(),
  durationMs: z.number().nullable(),
  ttftMs: z.number().nullable(),
  tokensPerSec: z.number().nullable(),
  /** Plexus `attemptCount`: upstream attempts made for the request, including failovers. */
  attemptCount: z.number().nullable(),
  /** Estimated live throughput from a `progress` event; null once the request completes. */
  liveTokensPerSec: z.number().nullable(),
  /** Server sequence number of the last mutation; merges duplicate or out-of-order updates per row. */
  updatedSeq: z.number(),
});

export type UsageRow = z.infer<typeof usageRowSchema>;

export const connectionStatusSchema = z.object({
  configured: z.boolean(),
  connection: connectionStateSchema,
  lastEventAt: z.number().nullable(),
  lastError: z.string().nullable(),
  retryInMs: z.number().nullable(),
});

export type ConnectionStatus = z.infer<typeof connectionStatusSchema>;

export const snapshotInputSchema = z.object({
  /** API key name to scope to, or null for every key. */
  scope: z.string().min(1).nullable(),
  /** Cursor from the previous update, or null for a full snapshot. */
  since: z.number().int().nonnegative().nullable(),
});

export type SnapshotInput = z.infer<typeof snapshotInputSchema>;

/**
 * One state update for the panel, used both as the snapshot RPC output and as every pushed event.
 * `reset` replaces the client's list; otherwise `rows` are upserts keyed by `requestId`. `status` is
 * always current so connection changes travel in the same stream as row changes.
 */
export const activityUpdateSchema = z.object({
  status: connectionStatusSchema,
  cursor: z.number().int().nonnegative(),
  /** Server clock at emit time, for client-side live-duration skew correction. */
  serverNow: z.number(),
  /** True when the client must replace its list instead of merging the rows. */
  reset: z.boolean(),
  rows: z.array(usageRowSchema),
});

export type ActivityUpdate = z.infer<typeof activityUpdateSchema>;

export const activitySubscribeInputSchema = z.object({
  /** API key name to scope to, or null for every key. */
  scope: z.string().min(1).nullable(),
  /**
   * Client-chosen restart counter. Bumping it re-subscribes after a closed or failed stream; the
   * server ignores its value beyond the subscription identity.
   */
  epoch: z.number().int().nonnegative(),
});

export type ActivitySubscribeInput = z.infer<typeof activitySubscribeInputSchema>;

export const keyEntrySchema = z.object({
  name: z.string().min(1),
  /** True when Plexus reports the key as disabled. */
  disabled: z.boolean(),
});

export type KeyEntry = z.infer<typeof keyEntrySchema>;

export const keysInputSchema = z.object({
  /** Ask the server to re-read the key list from Plexus instead of using its cache. */
  refresh: z.boolean().optional(),
});

export type KeysInput = z.infer<typeof keysInputSchema>;

export const keysOutputSchema = z.object({
  status: z.enum(["ok", "unavailable", "unauthorized"]),
  /** The admin key can see every key; a limited key is already scoped by Plexus. */
  role: z.enum(["admin", "limited"]).nullable(),
  keys: z.array(keyEntrySchema),
});

export type KeysOutput = z.infer<typeof keysOutputSchema>;

export const verifyInputSchema = z.object({
  baseUrl: z.string().min(1),
  adminKey: z.string().min(1),
});

export type VerifyInput = z.infer<typeof verifyInputSchema>;

export const verifyOutputSchema = z.object({
  ok: z.boolean(),
  role: z.enum(["admin", "limited"]).nullable(),
  keyName: z.string().nullable(),
  /** Redacted, human-readable failure reason. Never contains credentials. */
  error: z.string().nullable(),
});

export type VerifyOutput = z.infer<typeof verifyOutputSchema>;
