import type { OpenRouterReading, OpenRouterState } from "../shared/openrouter";

function object(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
function spend(value: unknown): number | null {
  const amount = finite(value);
  return amount !== null && amount >= 0 ? amount : null;
}
function budgetLabel(scope: unknown): string {
  switch (scope) {
    case "workspace_default_member":
      return "Monthly workspace-default member limit";
    case "workspace_default_key":
      return "Monthly workspace-default API-key limit";
    case "member":
      return "Monthly member limit";
    case "api_key":
    case "key_limit":
      return "Monthly API-key limit";
    case "workspace":
      return "Monthly workspace limit";
    default:
      return "Monthly budget limit";
  }
}
function monthlyLimit(data: Record<string, unknown>): {
  monthlyLimit: number | null;
  limitLabel: string | null;
} {
  const ownLimit = spend(data.limit);
  if (data.limit_reset === "monthly" && ownLimit !== null)
    return { monthlyLimit: ownLimit, limitLabel: "Monthly API-key limit" };

  const budgets = Array.isArray(data.budgets) ? data.budgets : [data.effective_budget];
  let selected: Record<string, unknown> | null = null;
  let limit: number | null = null;
  let leastRemaining = Infinity;
  for (const value of budgets) {
    const budget = object(value);
    if (!budget || budget.reset_interval !== "monthly") continue;
    const amount = spend(budget.limit_usd);
    if (amount === null) continue;
    const used = spend(budget.spend_usd);
    const remaining = finite(budget.remaining_usd) ??
      (used === null ? Infinity : amount - used);
    if (selected === null || remaining < leastRemaining) {
      selected = budget;
      limit = amount;
      leastRemaining = remaining;
    }
  }
  return {
    monthlyLimit: limit,
    limitLabel: selected === null ? null : budgetLabel(selected.scope),
  };
}
function parseReading(value: unknown): OpenRouterReading {
  const data = object(object(value)?.data);
  const today = spend(data?.usage_daily);
  const week = spend(data?.usage_weekly);
  const month = spend(data?.usage_monthly);
  if (!data || (today === null && week === null && month === null))
    throw new Error("Invalid OpenRouter usage.");
  return {
    today,
    week,
    month,
    ...monthlyLimit(data),
    updatedAt: new Date().toISOString(),
    stale: false,
  };
}

export interface OpenRouterUsageReader {
  read(refresh: boolean): Promise<OpenRouterState>;
  dispose(): void;
}

export function createOpenRouterUsageReader(): OpenRouterUsageReader {
  let configuredKey: string | undefined;
  let cached: { state: OpenRouterState; completedAt: number } | null = null;
  let lastReading: OpenRouterReading | null = null;
  let pending: Promise<OpenRouterState> | null = null;
  let controller: AbortController | null = null;
  let disposed = false;

  async function fetchUsage(apiKey: string): Promise<OpenRouterState> {
    const previous = lastReading;
    const activeController = new AbortController();
    controller = activeController;
    const timeout = setTimeout(() => activeController.abort(), 15_000);
    let state: OpenRouterState;
    try {
      const response = await fetch("https://openrouter.ai/api/v1/key", {
        headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
        redirect: "error",
        signal: activeController.signal,
      });
      if (!response.ok) throw new Error("OpenRouter usage unavailable.");
      const reading = parseReading(await response.json());
      state = { status: "available", reading };
    } catch {
      state = previous
        ? { status: "stale", reading: { ...previous, stale: true } }
        : { status: "unavailable", reading: null };
    } finally {
      clearTimeout(timeout);
    }
    if (!disposed && controller === activeController) {
      if (state.status === "available") lastReading = state.reading;
      cached = { state, completedAt: Date.now() };
      controller = null;
    }
    return state;
  }

  return {
    async read(refresh: boolean): Promise<OpenRouterState> {
      if (disposed) throw new Error("Usage plugin stopped.");
      const apiKey = process.env.OPENROUTER_API_KEY?.trim() || undefined;
      if (apiKey !== configuredKey) {
        configuredKey = apiKey;
        controller?.abort();
        controller = null;
        pending = null;
        cached = null;
        lastReading = null;
      }
      if (!apiKey) return { status: "not-configured", reading: null };
      if (pending) return pending;
      if (!refresh && cached && Date.now() - cached.completedAt < 60_000)
        return cached.state;
      const task = fetchUsage(apiKey);
      pending = task;
      try {
        return await task;
      } finally {
        if (pending === task) pending = null;
      }
    },
    dispose() {
      disposed = true;
      controller?.abort();
      controller = null;
      pending = null;
      cached = null;
      lastReading = null;
      configuredKey = undefined;
    },
  };
}
