import type { PaseoProviderUsageResult } from "@getpaseo/client";
import type { UsageReport } from "@getpaseo/plugin/server";
import { describe, expect, it, vi } from "vitest";
import type { OpenRouterState } from "../shared/openrouter";
import {
  accountSelectionKey,
  decodePublishedUsage,
  openRouterAccountId,
  publishedUsageDetailPrefix,
  usageSourceIds,
} from "../shared/published-usage";
import type { Account } from "../shared/usage";
import {
  createAccountUsageSource,
  createOpenRouterUsageSource,
  publishAccount,
  publishOpenRouter,
} from "./published-usage";

type Provider = PaseoProviderUsageResult["providers"][number];
function itemAt<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Missing item ${index}`);
  return item;
}
function transport(providerId: string, report: UsageReport): Provider {
  return {
    providerId,
    displayName: "Source (account label)",
    status: report.status,
    planLabel: report.status === "available" ? (report.planLabel ?? null) : null,
    fetchedAt: "2026-11-28T12:00:00.000Z",
    windows: report.status === "available" ? report.windows : [],
    ...(report.status === "available"
      ? { balances: report.balances, details: report.details }
      : {}),
  };
}
const account: Account = {
  id: "opaque/account:one",
  label: "Production — exact label",
  plan: "Enterprise",
  status: "available",
  message: null,
  updatedAt: "2026-11-27T01:02:03.000Z",
  stale: false,
  windows: [
    {
      id: "five-hour",
      label: "Five hours",
      shortLabel: "5h",
      summary: true,
      usedPct: 0,
      resetsAt: "2026-11-28T15:00:00.000Z",
    },
    {
      id: "weekly",
      label: "Weekly",
      shortLabel: "",
      summary: false,
      usedPct: null,
      resetsAt: null,
    },
  ],
  balances: [
    {
      id: "spend",
      label: "Spend",
      used: 0,
      remaining: 100,
      limit: 100,
      usedPct: 0,
      resetsAt: null,
      unit: "usd",
    },
    {
      id: "unknown",
      label: "Unknown",
      used: null,
      remaining: null,
      limit: null,
      usedPct: null,
      resetsAt: null,
    },
    {
      id: "credits",
      label: "Credits",
      used: 3,
      remaining: 7,
      limit: 10,
      usedPct: 30.125,
      resetsAt: "2026-12-01T00:00:00.000Z",
      unit: "credits",
    },
  ],
};

function replaceDetail(provider: Provider, id: string, value: string): Provider {
  return {
    ...provider,
    details: provider.details?.map((entry) =>
      entry.id === `${publishedUsageDetailPrefix}${id}` ? { ...entry, value } : entry,
    ),
  };
}

describe("published host usage", () => {
  it.each(["claude", "codex"] as const)(
    "roundtrips %s identities, windows, budgets and nulls",
    (provider) => {
      const result = decodePublishedUsage([
        transport(usageSourceIds[provider], publishAccount(account)),
      ]);
      expect(result[provider]).toEqual([account]);
      expect(result.openrouter).toBeNull();
    },
  );

  it.each(["available", "unavailable", "error"] as const)(
    "retains %s state and stale metrics inside the transport envelope",
    (status) => {
      const original: Account = {
        ...account,
        status,
        stale: true,
        message: "Previous reading retained.",
      };
      const report = publishAccount(original);
      expect(report.status).toBe("available");
      expect(decodePublishedUsage([transport(usageSourceIds.claude, report)]).claude).toEqual([
        original,
      ]);
    },
  );

  it("does not substitute transport fetch time for a missing measurement time", () => {
    const original: Account = {
      ...account,
      updatedAt: null,
      plan: null,
      message: "",
      windows: [],
      balances: [],
    };
    expect(
      decodePublishedUsage([transport(usageSourceIds.codex, publishAccount(original))]).codex,
    ).toEqual([original]);
    const emptyPlan = { ...original, plan: "" };
    expect(
      decodePublishedUsage([transport(usageSourceIds.codex, publishAccount(emptyPlan))]).codex[0]
        ?.plan,
    ).toBe("");
  });

  it("ignores unrelated sources, missing sources and reports without valid metadata", () => {
    const valid = transport(usageSourceIds.claude, publishAccount(account));
    expect(decodePublishedUsage([])).toEqual({ claude: [], codex: [], openrouter: null });
    expect(
      decodePublishedUsage([
        { ...valid, providerId: "claude" },
        { ...valid, details: [] },
        replaceDetail(valid, "version", "2"),
        replaceDetail(valid, "stale", "sometimes"),
        replaceDetail(valid, "balance-0-used-percent", "NaN"),
        replaceDetail(valid, "balance-0-used-percent", ""),
        replaceDetail(valid, "balance-0-unit", "credits"),
        { ...valid, windows: [{ ...valid.windows[0], usedPct: Infinity }] },
        { ...valid, details: [...(valid.details ?? []), ...(valid.details ?? []).slice(0, 1)] },
      ]),
    ).toEqual({ claude: [], codex: [], openrouter: null });
  });

  it("keeps identical account IDs independent on separate hosts and across providers", () => {
    const hosts = [
      {
        serverId: "host-a",
        usage: decodePublishedUsage([transport(usageSourceIds.claude, publishAccount(account))]),
      },
      {
        serverId: "host-b",
        usage: decodePublishedUsage([
          transport(
            usageSourceIds.claude,
            publishAccount({ ...account, label: "Host B", stale: true }),
          ),
        ]),
      },
    ];
    const selected = hosts.map(({ serverId, usage }) => ({
      serverId,
      accounts: usage.claude.filter(
        (entry) =>
          accountSelectionKey("claude", entry.id) === accountSelectionKey("claude", account.id),
      ),
    }));
    expect(selected.map(({ serverId, accounts }) => [serverId, accounts[0]?.label])).toEqual([
      ["host-a", account.label],
      ["host-b", "Host B"],
    ]);
    expect(selected[0].accounts[0]?.stale).toBe(false);
    expect(selected[1].accounts[0]?.stale).toBe(true);
    expect(accountSelectionKey("claude", account.id)).not.toBe(
      accountSelectionKey("codex", account.id),
    );
    expect(accountSelectionKey("claude", 'a", "b')).not.toBe(accountSelectionKey("claude", "a,b"));
  });

  it.each(["available", "stale", "unavailable", "not-configured"] as const)(
    "roundtrips OpenRouter %s state",
    (status) => {
      const state: OpenRouterState = {
        status,
        reading:
          status === "unavailable" || status === "not-configured"
            ? null
            : {
                today: 0,
                week: null,
                month: 12.75,
                monthlyLimit: 100,
                limitLabel: "Monthly organization budget",
                updatedAt: "2026-11-27T01:02:03.000Z",
                stale: status === "stale",
              },
      };
      expect(
        decodePublishedUsage([transport(usageSourceIds.openrouter, publishOpenRouter(state))])
          .openrouter,
      ).toEqual(state);
    },
  );

  it.each([null, 0, 100])(
    "preserves an OpenRouter monthly limit of %s without inventing spend",
    (monthlyLimit) => {
      const state: OpenRouterState = {
        status: "available",
        reading: {
          today: null,
          week: 0,
          month: 0,
          monthlyLimit,
          limitLabel: null,
          updatedAt: "2026-11-27T01:02:03.000Z",
          stale: false,
        },
      };
      expect(
        decodePublishedUsage([transport(usageSourceIds.openrouter, publishOpenRouter(state))])
          .openrouter,
      ).toEqual(state);
    },
  );

  it("rejects malformed OpenRouter identity and metadata rather than displaying zero", () => {
    const provider = transport(
      usageSourceIds.openrouter,
      publishOpenRouter({ status: "not-configured", reading: null }),
    );
    expect(
      decodePublishedUsage([replaceDetail(provider, "account-id", "other-key")]).openrouter,
    ).toBeNull();
    expect(
      decodePublishedUsage([replaceDetail(provider, "has-reading", "yes")]).openrouter,
    ).toBeNull();
    expect(
      decodePublishedUsage([replaceDetail(provider, "status", "unknown")]).openrouter,
    ).toBeNull();
  });
});

describe("host-local usage sources", () => {
  it("discovers opaque stable keys and resolves the requested account rather than the first", async () => {
    const first = { ...account, id: "first@example.test", label: "First" };
    const second = { ...account, id: "second / account", label: "Second" };
    const read = vi.fn(async (_refresh: boolean) => ({ accounts: [first, second] }));
    const source = createAccountUsageSource("codex", { read });
    const found = await source.discover({ kind: "global" });
    expect(source.id).toBe(usageSourceIds.codex);
    expect(found).toHaveLength(2);
    expect(found[0]?.key).toMatch(/^[a-f0-9]{64}$/);
    expect(found[1]?.key).toMatch(/^[a-f0-9]{64}$/);
    expect(found[0]?.key).not.toBe(found[1]?.key);
    expect(JSON.stringify(found.map(({ key, input }) => ({ key, input })))).not.toContain(
      "example.test",
    );
    const report = await source.fetch(itemAt(found, 1).input);
    expect(decodePublishedUsage([transport(source.id, report)]).codex).toEqual([second]);
    expect(await source.discover({ kind: "global" })).toEqual(found);
    expect(read.mock.calls.every((args) => args[0] === false)).toBe(true);
  });

  it("does not redirect a removed account to a different account", async () => {
    let accounts = [account];
    const source = createAccountUsageSource("claude", { read: async () => ({ accounts }) });
    const found = await source.discover({ kind: "global" });
    accounts = [{ ...account, id: "different-account" }];
    expect((await source.fetch(itemAt(found, 0).input)).status).toBe("unavailable");
    await expect(source.fetch({ accountId: "raw@example.test" })).rejects.toThrow();
  });

  it("publishes the host OpenRouter state without exposing its configuration", async () => {
    const state: OpenRouterState = { status: "unavailable", reading: null };
    const source = createOpenRouterUsageSource({ read: async () => state });
    const found = await source.discover({ kind: "global" });
    expect(found[0]?.key).toMatch(/^[a-f0-9]{64}$/);
    expect(accountSelectionKey("openrouter", openRouterAccountId)).toBe('["openrouter","api-key"]');
    expect(
      decodePublishedUsage([transport(source.id, await source.fetch(itemAt(found, 0).input))])
        .openrouter,
    ).toEqual(state);
    expect((await source.fetch({ accountId: "0".repeat(64) })).status).toBe("unavailable");
  });

  it("publishes nothing for an unconfigured OpenRouter key", async () => {
    const source = createOpenRouterUsageSource({
      read: async () => ({ status: "not-configured", reading: null }),
    });
    expect(await source.discover({ kind: "global" })).toEqual([]);
  });

  it("roundtrips the credential source and names it as the harness", async () => {
    const read = async () => ({ accounts: [{ ...account, source: "Claude Code" }] });
    const source = createAccountUsageSource("claude", { read });
    const found = await source.discover({ kind: "global" });
    expect(found[0]?.harness).toBe("Claude Code");
    const decoded = decodePublishedUsage([
      transport(source.id, await source.fetch(itemAt(found, 0).input)),
    ]);
    expect(decoded.claude[0]?.source).toBe("Claude Code");
  });
});
