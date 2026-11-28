import { type OpenRouterState, openRouterStateSchema } from "./openrouter";
import { type Account, accountSchema } from "./usage";

export const usageSourceIds = {
  claude: "enterprise-usage-claude",
  codex: "enterprise-usage-codex",
  openrouter: "enterprise-usage-openrouter",
} as const;
export const openRouterAccountId = "api-key";
export const publishedUsageDetailPrefix = "enterprise-usage.";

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

function metadata(provider: PublishedProvider) {
  const values = new Map<string, string>();
  for (const detail of provider.details ?? []) {
    if (!detail.id.startsWith(publishedUsageDetailPrefix)) continue;
    const key = detail.id.slice(publishedUsageDetailPrefix.length);
    if (values.has(key) || typeof detail.value !== "string")
      throw new Error("Invalid usage metadata");
    values.set(key, detail.value);
  }
  const required = (key: string) => {
    const value = values.get(key);
    if (value === undefined) throw new Error("Missing usage metadata");
    return value;
  };
  const boolean = (key: string) => {
    const value = required(key);
    if (value !== "true" && value !== "false") throw new Error("Invalid usage flag");
    return value === "true";
  };
  const number = (key: string) => {
    const value = required(key);
    if (value === "Not reported") return null;
    if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/.test(value))
      throw new Error("Invalid usage number");
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) throw new Error("Invalid usage number");
    return parsed;
  };
  if (required("version") !== "1") throw new Error("Unsupported usage metadata");
  return { required, boolean, number, optional: (key: string) => values.get(key) ?? null };
}

function decodeAccount(provider: PublishedProvider): Account {
  const fields = metadata(provider);
  return accountSchema.parse({
    id: fields.required("account-id"),
    label: fields.required("account-label"),
    source: fields.optional("source") ?? undefined,
    plan: provider.planLabel,
    status: fields.required("status"),
    message: fields.optional("message"),
    updatedAt: fields.optional("updated-at"),
    stale: fields.boolean("stale"),
    windows: provider.windows,
    balances: (provider.balances ?? []).map((balance, index) => {
      const unit = fields.required(`balance-${index}-unit`);
      if (unit !== "Not reported" && unit !== balance.unit) throw new Error("Invalid balance unit");
      return {
        ...balance,
        usedPct: fields.number(`balance-${index}-used-percent`),
        unit: unit === "Not reported" ? undefined : unit,
      };
    }),
  });
}

function decodeOpenRouter(provider: PublishedProvider): OpenRouterState {
  const fields = metadata(provider);
  if (fields.required("account-id") !== openRouterAccountId)
    throw new Error("Invalid OpenRouter account");
  let reading = null;
  if (fields.boolean("has-reading")) {
    const balance = (id: string) => {
      const matches = (provider.balances ?? []).filter((entry) => entry.id === id);
      const [match] = matches;
      if (matches.length !== 1 || match?.unit !== "usd") throw new Error("Invalid spend balance");
      return match;
    };
    reading = {
      today: balance("today").used,
      week: balance("week").used,
      month: balance("month").used,
      monthlyLimit: balance("month").limit,
      limitLabel: fields.optional("limit-label"),
      updatedAt: fields.required("updated-at"),
      stale: fields.boolean("stale"),
    };
  }
  return openRouterStateSchema.parse({ status: fields.required("status"), reading });
}

export function decodePublishedUsage(providers: PublishedProvider[]): HostUsage {
  const result: HostUsage = { claude: [], codex: [], openrouter: null };
  for (const provider of providers) {
    if (provider.status !== "available") continue;
    try {
      if (provider.providerId === usageSourceIds.claude)
        result.claude.push(decodeAccount(provider));
      else if (provider.providerId === usageSourceIds.codex)
        result.codex.push(decodeAccount(provider));
      else if (provider.providerId === usageSourceIds.openrouter)
        result.openrouter = decodeOpenRouter(provider);
    } catch {
      // A malformed or newer publication must not turn into a plausible zero reading.
    }
  }
  return result;
}
