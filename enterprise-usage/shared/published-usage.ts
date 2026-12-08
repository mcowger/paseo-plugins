import { z } from "zod";
import { type OpenRouterState, openRouterStateSchema } from "./openrouter";
import { type Account, accountSchema } from "./usage";

export const usageSourceIds = {
  claude: "enterprise-usage-claude",
  codex: "enterprise-usage-codex",
  openrouter: "enterprise-usage-openrouter",
} as const;
export const openRouterAccountId = "api-key";
export const publishedUsagePayloadPrefix = "enterprise-usage.payload:";
export const publishedUsageVersion = 1;

// Structural transport types keep shared code independent of either SDK runtime.
export interface PublishedProvider {
  providerId: string;
  displayName: string;
  status: "available" | "unavailable" | "error";
  planLabel: string | null;
  windows: {
    id: string;
    label: string;
    shortLabel?: string;
    summary?: boolean;
    usedPct?: number | null;
    resetsAt?: string | null;
  }[];
  balances?: {
    id: string;
    label: string;
    used?: number | null;
    remaining?: number | null;
    limit?: number | null;
    unit: "usd" | "credits" | "requests" | "tokens";
    resetsAt?: string | null;
  }[];
  details?: { id: string; label: string; value: string }[];
  error?: string | null;
}
export interface HostUsage {
  claude: Account[];
  codex: Account[];
  openrouter: OpenRouterState | null;
}

export function accountSelectionKey(
  provider: "claude" | "codex" | "openrouter",
  accountId: string,
): string {
  return JSON.stringify([provider, accountId]);
}

function payload(provider: PublishedProvider): unknown {
  const matches = (provider.details ?? []).filter((detail) => detail.id.startsWith(publishedUsagePayloadPrefix));
  const [match] = matches;
  if (matches.length !== 1 || match === undefined) throw new Error("Missing usage payload");
  const envelope = z.object({ version: z.literal(publishedUsageVersion), data: z.unknown() }).parse(
    JSON.parse(match.id.slice(publishedUsagePayloadPrefix.length)),
  );
  return envelope.data;
}

export function decodePublishedUsage(providers: PublishedProvider[]): HostUsage {
  const result: HostUsage = { claude: [], codex: [], openrouter: null };
  for (const provider of providers) {
    if (provider.status !== "available") continue;
    try {
      if (provider.providerId === usageSourceIds.claude)
        result.claude.push(accountSchema.parse(payload(provider)));
      else if (provider.providerId === usageSourceIds.codex)
        result.codex.push(accountSchema.parse(payload(provider)));
      else if (provider.providerId === usageSourceIds.openrouter)
        result.openrouter = openRouterStateSchema.parse(payload(provider));
    } catch {
      // A malformed or newer publication must not turn into a plausible zero reading.
    }
  }
  return result;
}
