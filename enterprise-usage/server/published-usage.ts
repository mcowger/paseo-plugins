import type { UsageDetail, UsageReport, UsageSourceRegistration } from "@getpaseo/plugin/server";
import { hashAccountKey } from "@getpaseo/plugin/server/usage";
import { z } from "zod";
import type { OpenRouterState } from "../shared/openrouter";
import {
  openRouterAccountId,
  publishedUsageDetailPrefix,
  usageSourceIds,
} from "../shared/published-usage";
import type { Account } from "../shared/usage";

const accountInput = z.object({ accountId: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
function detail(id: string, label: string, value: string | number | boolean | null): UsageDetail {
  return {
    id: `${publishedUsageDetailPrefix}${id}`,
    label,
    value: value === null ? "Not reported" : String(value),
  };
}

export function publishAccount(account: Account): UsageReport {
  const details = [
    detail("version", "Usage format version", "1"),
    detail("account-id", "Account ID", account.id),
    detail("account-label", "Account", account.label),
    detail("status", "Usage status", account.status),
    detail("stale", "Previous reading", account.stale),
  ];
  if (account.source !== undefined)
    details.push(detail("source", "Credential source", account.source));
  if (account.message !== null) details.push(detail("message", "Usage message", account.message));
  if (account.updatedAt !== null)
    details.push(detail("updated-at", "Measured at", account.updatedAt));
  account.balances.forEach((balance, index) => {
    details.push(
      detail(`balance-${index}-used-percent`, `${balance.label}: used percent`, balance.usedPct),
      detail(`balance-${index}-unit`, `${balance.label}: reported unit`, balance.unit ?? null),
    );
  });
  // An available transport envelope retains reader failure/stale metadata and previous metrics.
  // The SDK's unavailable/error envelopes discard windows, balances and details.
  return {
    status: "available",
    ...(account.plan === null ? {} : { planLabel: account.plan }),
    ...(account.updatedAt === null ? {} : { observedAt: account.updatedAt }),
    windows: account.windows,
    balances: account.balances.map((balance) => ({
      id: balance.id,
      label: balance.label,
      used: balance.used,
      remaining: balance.remaining,
      limit: balance.limit,
      resetsAt: balance.resetsAt,
      unit: balance.unit ?? "usd",
    })),
    details,
  };
}

export function publishOpenRouter(state: OpenRouterState): UsageReport {
  const details = [
    detail("version", "Usage format version", "1"),
    detail("account-id", "Account ID", openRouterAccountId),
    detail("status", "Usage status", state.status),
    detail("has-reading", "Has measured usage", state.reading !== null),
  ];
  const reading = state.reading;
  if (!reading) return { status: "available", windows: [], balances: [], details };
  details.push(
    detail("updated-at", "Measured at", reading.updatedAt),
    detail("stale", "Previous reading", reading.stale),
  );
  if (reading.limitLabel !== null)
    details.push(detail("limit-label", "Monthly limit source", reading.limitLabel));
  const usedPct =
    reading.month !== null && reading.monthlyLimit !== null && reading.monthlyLimit > 0
      ? (reading.month / reading.monthlyLimit) * 100
      : null;
  return {
    status: "available",
    observedAt: reading.updatedAt,
    windows: [{ id: "month", label: "Monthly spend", shortLabel: "mo", summary: true, usedPct }],
    balances: [
      { id: "today", label: "Today", used: reading.today, unit: "usd" },
      { id: "week", label: "This week", used: reading.week, unit: "usd" },
      {
        id: "month",
        label: "This month",
        used: reading.month,
        limit: reading.monthlyLimit,
        unit: "usd",
        remaining:
          reading.month === null || reading.monthlyLimit === null
            ? null
            : reading.monthlyLimit - reading.month,
      },
    ],
    details,
  };
}

export function createAccountUsageSource(
  provider: "claude" | "codex",
  reader: { read(refresh: boolean): Promise<{ accounts: Account[] }> },
): UsageSourceRegistration {
  return {
    id: usageSourceIds[provider],
    label: provider === "claude" ? "Claude" : "Codex",
    providers: [provider],
    input: accountInput,
    async discover() {
      const { accounts } = await reader.read(false);
      return accounts.map((account) => {
        const accountId = hashAccountKey(account.id);
        return {
          key: accountId,
          label: account.label,
          harness: account.source ?? "OMP",
          provider,
          input: { accountId },
        };
      });
    },
    async fetch(input) {
      const { accountId } = accountInput.parse(input);
      const { accounts } = await reader.read(false);
      const account = accounts.find((entry) => hashAccountKey(entry.id) === accountId);
      return account
        ? publishAccount(account)
        : {
            status: "unavailable",
            problem: {
              kind: "no_quota",
              detail: "This account is no longer available on this host.",
            },
          };
    },
  };
}

export function createOpenRouterUsageSource(reader: {
  read(refresh: boolean): Promise<OpenRouterState>;
}): UsageSourceRegistration {
  const accountId = hashAccountKey(openRouterAccountId);
  return {
    id: usageSourceIds.openrouter,
    label: "OpenRouter",
    input: accountInput,
    async discover() {
      // An unconfigured account is not published, so hosts show nothing for it.
      const state = await reader.read(false);
      return state.status === "not-configured"
        ? []
        : [{ key: accountId, label: "API key", input: { accountId } }];
    },
    async fetch(input) {
      if (accountInput.parse(input).accountId !== accountId)
        return {
          status: "unavailable",
          problem: {
            kind: "no_quota",
            detail: "This OpenRouter account is not available on this host.",
          },
        };
      return publishOpenRouter(await reader.read(false));
    },
  };
}
