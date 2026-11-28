import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readClaudeCodeCredentials } from "./claude-code-credentials";
import { ompToken } from "./omp-token";
import { createUsageReader } from "./usage";

vi.mock("./omp-token", () => ({ ompToken: vi.fn() }));
vi.mock("./claude-code-credentials", () => ({ readClaudeCodeCredentials: vi.fn() }));
beforeEach(() => {
  vi.mocked(ompToken).mockResolvedValue("test-token");
  vi.mocked(readClaudeCodeCredentials).mockResolvedValue(null);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("Claude Enterprise usage", () => {
  it("reports OMP and Claude Code accounts separately, each with its source", async () => {
    vi.mocked(readClaudeCodeCredentials).mockResolvedValue({
      accessToken: "code-token",
      expiresAt: null,
      subscriptionType: "max",
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ five_hour: { utilization: 10 } }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const reader = createUsageReader();
    try {
      const { accounts } = await reader.read(false);
      expect(accounts.map(({ id, source }) => ({ id, source }))).toEqual([
        { id: "claude", source: "OMP" },
        { id: "claude-code", source: "Claude Code" },
      ]);
      expect(accounts[1]?.plan).toBe("max");
      const tokens = fetchMock.mock.calls.map(([, init]) => init.headers.Authorization);
      expect(tokens).toEqual(["Bearer test-token", "Bearer code-token"]);
    } finally {
      reader.dispose();
    }
  });

  it("reports an expired Claude Code login without calling the API", async () => {
    vi.mocked(ompToken).mockRejectedValue(new Error("no login"));
    vi.mocked(readClaudeCodeCredentials).mockResolvedValue({
      accessToken: "code-token",
      expiresAt: Date.now() - 1000,
      subscriptionType: null,
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const reader = createUsageReader();
    try {
      const { accounts } = await reader.read(false);
      expect(accounts).toHaveLength(1);
      expect(accounts[0]).toMatchObject({ id: "claude-code", status: "unavailable" });
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      reader.dispose();
    }
  });

  it("reports no account when neither source has a login", async () => {
    vi.mocked(ompToken).mockRejectedValue(new Error("no login"));
    const reader = createUsageReader();
    try {
      expect((await reader.read(false)).accounts).toEqual([]);
    } finally {
      reader.dispose();
    }
  });

  it("reports a spend-only account in dollars without inventing quota windows", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            five_hour: null,
            seven_day: null,
            extra_usage: {
              is_enabled: true,
              monthly_limit: 150000,
              used_credits: 433,
              currency: "USD",
              decimal_places: 2,
            },
          }),
          { status: 200 },
        ),
      ),
    );
    const reader = createUsageReader();
    try {
      const {
        accounts: [account],
      } = await reader.read(false);
      expect(account.status).toBe("available");
      expect(account.windows).toEqual([]);
      expect(account.balances[0]).toMatchObject({
        id: "spend",
        used: 4.33,
        limit: 1500,
        remaining: 1495.67,
      });
      expect(account.balances[0].usedPct).toBeCloseTo(0.2886666667);
    } finally {
      reader.dispose();
    }
  });

  it("keeps missing spend unknown and retains the last reading after rate limiting", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              extra_usage: {
                is_enabled: true,
                monthly_limit: 10000,
                used_credits: null,
                currency: "USD",
              },
            }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(new Response(null, { status: 429 })),
    );
    const reader = createUsageReader();
    try {
      const first = (await reader.read(false)).accounts[0];
      expect(first.balances[0]).toMatchObject({
        limit: 100,
        used: null,
        remaining: null,
        usedPct: null,
      });
      vi.advanceTimersByTime(31_000);
      const next = (await reader.read(true)).accounts[0];
      expect(next).toMatchObject({
        status: "error",
        stale: true,
        message: "Anthropic rate limited this request. Try again shortly.",
      });
      expect(next.balances).toEqual(first.balances);
    } finally {
      reader.dispose();
    }
  });

  it("preserves the last reading when OMP credential retrieval fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ extra_usage: { monthly_limit: 10000, used_credits: 500 } }),
            { status: 200 },
          ),
        ),
    );
    const reader = createUsageReader();
    try {
      const first = (await reader.read(false)).accounts[0];
      vi.mocked(ompToken).mockRejectedValueOnce(new Error("unavailable"));
      const next = (await reader.read(true)).accounts[0];
      expect(next).toMatchObject({ status: "unavailable", stale: true, balances: first.balances });
    } finally {
      reader.dispose();
    }
  });
});
