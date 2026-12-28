import type { UsageReport } from "@getpaseo/plugin/server";
import { describe, expect, it } from "vitest";
import type { OpenRouterState } from "../shared/openrouter";
import {
  accountSelectionKey,
  decodeUsageReports,
  isAccountSelected,
  openRouterAccountId,
  openRouterSourceId,
  publishedUsagePayloadPrefix,
  type UsageEntry,
} from "../shared/published-usage";
import { createOpenRouterUsageSource, publishOpenRouter } from "./published-usage";

type Report = UsageEntry["report"];
function entry(id: string, report: Report, extra: Partial<UsageEntry> = {}): UsageEntry {
  return {
    id,
    sourceId: id.slice(0, id.indexOf(":")),
    sourceLabel: "Claude",
    account: { label: "me@example.test" },
    fetchedAt: "2026-11-28T12:00:00.000Z",
    report,
    ...extra,
  };
}
const published = (report: UsageReport) => entry(`${openRouterSourceId}:key`, report as Report);
const reading = {
  today: null,
  week: 0,
  month: 0,
  monthlyLimit: 100,
  limitLabel: null,
  updatedAt: "2026-11-27T01:02:03.000Z",
  stale: false,
};

describe("native account reports", () => {
  it("takes Claude and Codex accounts from their sources and from OMP only", () => {
    const empty: Report = { status: "available", windows: [] };
    const usage = decodeUsageReports(
      [
        "claude:a",
        "omp:anthropic.b",
        "codex:c",
        "omp:openai-codex.d",
        "omp:github-copilot.e",
        "cursor:f",
        "openrouter-host:key",
      ].map((id) => entry(id, empty)),
    );
    expect(usage.claude.map(({ id }) => id)).toEqual(["claude:a", "omp:anthropic.b"]);
    expect(usage.codex.map(({ id }) => id)).toEqual(["codex:c", "omp:openai-codex.d"]);
    expect(usage.openrouter).toBeNull();
  });

  it("shows an enterprise spend limit once, with its percentage", () => {
    const [account] = decodeUsageReports([
      entry("claude:a", {
        status: "available",
        windows: [
          { id: "extra_usage_monthly", label: "Monthly spend", summary: true, usedPct: 25 },
        ],
        balances: [
          { id: "extra_usage_monthly", label: "Extra usage", used: 25, limit: 100, unit: "usd" },
        ],
      }),
    ]).claude;
    expect(account?.windows).toEqual([]);
    expect(account?.balances).toMatchObject([{ id: "spend", usedPct: 25, unit: "usd" }]);
  });

  it("replaces prepaid credits with the Codex spend limit", () => {
    const [account] = decodeUsageReports([
      entry("codex:a", {
        status: "available",
        windows: [{ id: "individual_limit", label: "Individual spend limit", usedPct: 40 }],
        balances: [
          { id: "credits", label: "Credits", remaining: 0, unit: "credits" },
          { id: "individual_limit_credits", label: "Spend credits", limit: 10, unit: "credits" },
        ],
      }),
    ]).codex;
    expect(account?.balances).toMatchObject([{ id: "spend", usedPct: 40 }]);
    expect(account?.windows).toEqual([]);
  });

  it("names OMP session and week windows like the built-in sources", () => {
    const [account] = decodeUsageReports([
      entry("omp:anthropic.a", {
        status: "available",
        windows: [
          { id: "anthropic:5h", label: "5 hour", summary: true, durationSeconds: 18_000 },
          { id: "anthropic:7d", label: "7 day", summary: true, durationSeconds: 604_800 },
          { id: "anthropic:7d:opus", label: "Opus", durationSeconds: 604_800 },
        ],
      }),
    ]).claude;
    expect(account?.windows.map(({ id }) => id)).toEqual([
      "five_hour",
      "weekly",
      "anthropic:7d:opus",
    ]);
  });

  it("keeps the last reading, marked stale, when the latest fetch fails", () => {
    const failed = entry(
      "claude:a",
      { status: "error", error: "rate limited" },
      {
        lastSuccessful: {
          fetchedAt: "2026-11-27T00:00:00.000Z",
          report: { windows: [{ id: "weekly", label: "Weekly", usedPct: 10 }] },
        },
      },
    );
    expect(decodeUsageReports([failed]).claude[0]).toMatchObject({
      status: "error",
      message: "rate limited",
      stale: true,
      updatedAt: "2026-11-27T00:00:00.000Z",
      windows: [{ usedPct: 10 }],
    });
  });

  it("shows every account of a provider when the saved choice predates report ids", () => {
    const legacy = [accountSelectionKey("claude", "claude-code")];
    expect(isAccountSelected(legacy, "claude", "claude:a")).toBe(true);
    expect(isAccountSelected(legacy, "codex", "codex:a")).toBe(false);
    const current = [accountSelectionKey("claude", "claude:a")];
    expect(isAccountSelected(current, "claude", "claude:a")).toBe(true);
    expect(isAccountSelected(current, "claude", "claude:b")).toBe(false);
  });
});

describe("published OpenRouter reading", () => {
  it.each(["available", "stale", "unavailable", "not-configured"] as const)(
    "roundtrips the %s state",
    (status) => {
      const state: OpenRouterState = {
        status,
        reading: status === "available" || status === "stale" ? reading : null,
      };
      expect(decodeUsageReports([published(publishOpenRouter(state))]).openrouter).toEqual(state);
    },
  );

  it("publishes one blank detail row and no bars for Paseo's context meter", () => {
    expect(publishOpenRouter({ status: "available", reading })).toMatchObject({
      windows: [],
      balances: [],
      details: [{ label: "", value: "" }],
    });
  });

  it("ignores malformed or newer payloads", () => {
    const broken = ["not json", JSON.stringify({ version: 2, data: {} })].map((value) =>
      published({
        status: "available",
        windows: [],
        balances: [],
        details: [{ id: `${publishedUsagePayloadPrefix}${value}`, label: "", value: "" }],
      }),
    );
    expect(decodeUsageReports(broken).openrouter).toBeNull();
  });

  it("resolves only the host's own account", async () => {
    const state: OpenRouterState = { status: "unavailable", reading: null };
    const source = createOpenRouterUsageSource({ read: async () => state });
    const found = await source.discover({ kind: "global" });
    expect(accountSelectionKey("openrouter", openRouterAccountId)).toBe('["openrouter","api-key"]');
    const report = await source.fetch(found[0]?.input);
    expect(decodeUsageReports([published(report)]).openrouter).toEqual(state);
    expect((await source.fetch({ accountId: "0".repeat(64) })).status).toBe("unavailable");
  });

  it("publishes nothing for an unconfigured key", async () => {
    const source = createOpenRouterUsageSource({
      read: async () => ({ status: "not-configured", reading: null }),
    });
    expect(await source.discover({ kind: "global" })).toEqual([]);
  });
});
