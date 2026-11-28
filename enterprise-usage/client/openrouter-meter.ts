import type { OpenRouterReading, OpenRouterState } from "../shared/openrouter";

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 4,
});
const compact = new Intl.NumberFormat("en-US", {
  useGrouping: false,
  maximumFractionDigits: 1,
});
const percent = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export const formatSpend = (value: number | null | undefined) =>
  value == null ? "Not reported" : usd.format(value);

export function openRouterSummary(reading: OpenRouterReading | null | undefined) {
  const month = reading?.month ?? null;
  const limit = reading?.monthlyLimit ?? null;
  const used = month !== null && limit !== null && limit > 0 ? (month / limit) * 100 : null;
  const usedLabel =
    used === null ? "—" : used > 0 && used < 0.01 ? "<0.01%" : `${percent.format(used)}%`;
  return {
    fill: spendPercent(month, limit),
    daily: formatSpend(reading?.today),
    monthly: usedLabel,
    limit:
      limit === null
        ? "—"
        : limit >= 1_000_000_000
          ? `$${compact.format(limit / 1_000_000_000)}B`
          : limit >= 1_000_000
            ? `$${compact.format(limit / 1_000_000)}M`
            : limit >= 1_000
              ? `$${compact.format(limit / 1_000)}K`
              : `$${compact.format(limit)}`,
  };
}

export function spendPercent(spend: number | null, monthlyLimit: number | null) {
  if (spend === null || monthlyLimit === null || monthlyLimit <= 0) return null;
  return Math.max(0, Math.min(100, (spend / monthlyLimit) * 100));
}

export function staleOpenRouter(previous: OpenRouterState | undefined): OpenRouterState {
  return previous?.reading
    ? { status: "stale", reading: { ...previous.reading, stale: true } }
    : { status: "unavailable", reading: null };
}
