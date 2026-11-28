import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openRouterStateSchema } from "../shared/openrouter";
import { createOpenRouterUsageReader, type OpenRouterUsageReader } from "./openrouter-usage";

const fetchMock = vi.fn<typeof fetch>();
let reader: OpenRouterUsageReader;

function response(data: unknown): Response {
  return new Response(JSON.stringify({ data }), { status: 200 });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-28T00:00:00.000Z"));
  vi.stubEnv("OPENROUTER_API_KEY", "server-only-key");
  vi.stubGlobal("fetch", fetchMock);
  reader = createOpenRouterUsageReader();
});
afterEach(() => {
  reader.dispose();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetchMock.mockReset();
});

describe("OpenRouter usage mapping", () => {
  it("passes numeric API windows through unchanged at a day boundary", async () => {
    fetchMock.mockImplementation(async () =>
      response({
        usage_daily: 0.25,
        usage_weekly: 18.75,
        usage_monthly: 642.125,
        limit: 10_000,
        limit_reset: "monthly",
        label: "never return API key metadata",
      }),
    );
    const state = await reader.read(false);
    expect(state).toEqual({
      status: "available",
      reading: {
        today: 0.25,
        week: 18.75,
        month: 642.125,
        monthlyLimit: 10_000,
        limitLabel: "Monthly API-key limit",
        updatedAt: "2026-11-28T00:00:00.000Z",
        stale: false,
      },
    });
    expect(openRouterStateSchema.parse(state)).toEqual(state);
    expect(fetchMock).toHaveBeenCalledWith("https://openrouter.ai/api/v1/key", {
      headers: { Authorization: "Bearer server-only-key", Accept: "application/json" },
      redirect: "error",
      signal: expect.any(AbortSignal),
    });
    vi.advanceTimersByTime(60_000);
    expect((await reader.read(false)).reading).toMatchObject({
      today: 0.25,
      week: 18.75,
      month: 642.125,
    });
  });

  it.each(["daily", "weekly", "yearly", null, undefined])(
    "does not call a %s key limit monthly",
    async (limit_reset) => {
      fetchMock.mockResolvedValue(response({ usage_daily: 1, limit: 500, limit_reset }));
      expect((await reader.read(false)).reading).toMatchObject({
        monthlyLimit: null,
        limitLabel: null,
      });
    },
  );

  it.each([null, -1, "10000"])("rejects an invalid monthly limit %s", async (limit) => {
    fetchMock.mockResolvedValue(response({ usage_daily: 1, limit, limit_reset: "monthly" }));
    expect((await reader.read(false)).reading).toMatchObject({
      monthlyLimit: null,
      limitLabel: null,
    });
  });

  it("preserves a real zero for spend and the key's own monthly limit", async () => {
    fetchMock.mockResolvedValue(
      response({
        usage_daily: 0,
        usage_weekly: 0,
        usage_monthly: 0,
        limit: 0,
        limit_reset: "monthly",
        budgets: [
          { scope: "workspace", reset_interval: "monthly", limit_usd: 100, remaining_usd: 1 },
        ],
      }),
    );
    expect((await reader.read(false)).reading).toMatchObject({
      today: 0,
      week: 0,
      month: 0,
      monthlyLimit: 0,
      limitLabel: "Monthly API-key limit",
    });
  });

  it("keeps missing or malformed windows unknown instead of deriving them", async () => {
    fetchMock.mockResolvedValue(response({ usage_weekly: 2, usage_monthly: "15", usage: 200 }));
    expect((await reader.read(false)).reading).toMatchObject({ today: null, week: 2, month: null });
    fetchMock.mockResolvedValue(
      response({ usage_daily: -1, usage_weekly: null, usage_monthly: 0 }),
    );
    expect((await reader.read(true)).reading).toMatchObject({ today: null, week: null, month: 0 });
  });

  it.each([
    null,
    {},
    [],
    { usage: 40, limit: 100, limit_reset: "monthly" },
    { usage_daily: "1", usage_weekly: -1, usage_monthly: null },
  ])("rejects an unrecognizable data payload %j", async (data) => {
    fetchMock.mockResolvedValue(response(data));
    expect(await reader.read(false)).toEqual({ status: "unavailable", reading: null });
  });

  it("treats nonfinite spend and limits as unknown", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        '{"data":{"usage_daily":1e999,"usage_weekly":-1e999,"usage_monthly":0,"limit":1e999,"limit_reset":"monthly"}}',
      ),
    );
    expect((await reader.read(false)).reading).toMatchObject({
      today: null,
      week: null,
      month: 0,
      monthlyLimit: null,
      limitLabel: null,
    });
  });
});

describe("OpenRouter monthly budgets", () => {
  it("prefers the key's own monthly limit over broader monthly budgets", async () => {
    fetchMock.mockResolvedValue(
      response({
        usage_monthly: 2,
        limit: 1200,
        limit_reset: "monthly",
        budgets: [
          { scope: "workspace", reset_interval: "monthly", limit_usd: 500, remaining_usd: 1 },
        ],
      }),
    );
    expect((await reader.read(false)).reading).toMatchObject({
      monthlyLimit: 1200,
      limitLabel: "Monthly API-key limit",
    });
  });

  it("chooses the monthly budget with least remaining, not the smallest limit", async () => {
    fetchMock.mockResolvedValue(
      response({
        usage_monthly: 18,
        limit: 20,
        limit_reset: "daily",
        budgets: [
          { scope: "api_key", reset_interval: "daily", limit_usd: 1, remaining_usd: -10 },
          { scope: "member", reset_interval: "monthly", limit_usd: 100, remaining_usd: 40 },
          { scope: "workspace", reset_interval: "monthly", limit_usd: 1000, remaining_usd: 5 },
          { scope: "api_key", reset_interval: null, limit_usd: 2, remaining_usd: 0 },
          { scope: "member", reset_interval: "monthly", limit_usd: -1, remaining_usd: -100 },
        ],
      }),
    );
    expect((await reader.read(false)).reading).toMatchObject({
      monthlyLimit: 1000,
      limitLabel: "Monthly workspace limit",
    });
  });

  it("falls back to limit minus spend and honors negative remaining", async () => {
    fetchMock.mockResolvedValue(
      response({
        usage_monthly: 18,
        budgets: [
          { scope: "workspace", reset_interval: "monthly", limit_usd: 1000, remaining_usd: 0 },
          { scope: "member", reset_interval: "monthly", limit_usd: 100, spend_usd: 102 },
        ],
      }),
    );
    expect((await reader.read(false)).reading).toMatchObject({
      monthlyLimit: 100,
      limitLabel: "Monthly member limit",
    });
  });

  it.each([
    ["workspace_default_member", "Monthly workspace-default member limit"],
    ["workspace_default_key", "Monthly workspace-default API-key limit"],
    ["api_key", "Monthly API-key limit"],
    ["key_limit", "Monthly API-key limit"],
    ["unrecognized-secret-label", "Monthly budget limit"],
  ])("labels the %s scope without exposing raw metadata", async (scope, limitLabel) => {
    fetchMock.mockResolvedValue(
      response({
        usage_daily: 1,
        budgets: [{ scope, reset_interval: "monthly", limit_usd: 75, remaining_usd: 0 }],
      }),
    );
    expect((await reader.read(false)).reading).toMatchObject({ monthlyLimit: 75, limitLabel });
  });

  it("uses a monthly effective budget only when the budget list is absent", async () => {
    const effective_budget = {
      scope: "workspace",
      reset_interval: "monthly",
      limit_usd: 250,
      remaining_usd: 20,
    };
    fetchMock.mockResolvedValue(response({ usage_daily: 1, effective_budget }));
    expect((await reader.read(false)).reading).toMatchObject({
      monthlyLimit: 250,
      limitLabel: "Monthly workspace limit",
    });
    fetchMock.mockResolvedValue(response({ usage_daily: 1, budgets: [], effective_budget }));
    expect((await reader.read(true)).reading).toMatchObject({
      monthlyLimit: null,
      limitLabel: null,
    });
  });

  it.each(["daily", "weekly", null])("ignores a %s effective budget", async (reset_interval) => {
    fetchMock.mockResolvedValue(
      response({
        usage_daily: 1,
        effective_budget: { scope: "workspace", reset_interval, limit_usd: 250, remaining_usd: 0 },
      }),
    );
    expect((await reader.read(false)).reading).toMatchObject({
      monthlyLimit: null,
      limitLabel: null,
    });
  });
});

describe("OpenRouter usage lifecycle", () => {
  it("caches success for 60 seconds while manual refresh bypasses the cache", async () => {
    fetchMock.mockImplementation(async () => response({ usage_daily: 1 }));
    const first = await reader.read(false);
    vi.advanceTimersByTime(59_999);
    expect(await reader.read(false)).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    await reader.read(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await reader.read(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("deduplicates automatic and manual requests already in flight", async () => {
    let resolve!: (value: Response) => void;
    fetchMock.mockReturnValue(
      new Promise<Response>((done) => {
        resolve = done;
      }),
    );
    const automatic = reader.read(false);
    const manual = reader.read(true);
    const nextAutomatic = reader.read(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    resolve(response({ usage_daily: 3 }));
    const states = await Promise.all([automatic, manual, nextAutomatic]);
    expect(states[1]).toEqual(states[0]);
    expect(states[2]).toEqual(states[0]);
  });

  it("caches failed attempts for 60 seconds and allows immediate manual recovery", async () => {
    fetchMock
      .mockRejectedValueOnce(new Error("private transport details"))
      .mockImplementation(async () => response({ usage_daily: 2 }));
    const failed = await reader.read(false);
    expect(failed).toEqual({ status: "unavailable", reading: null });
    vi.advanceTimersByTime(59_999);
    expect(await reader.read(false)).toEqual(failed);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect((await reader.read(false)).status).toBe("available");
    fetchMock.mockRejectedValueOnce(new Error("private failure"));
    expect((await reader.read(true)).status).toBe("stale");
    expect((await reader.read(true)).status).toBe("available");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it.each(["401", "403", "429", "500", "transport", "parse", "unknown"])(
    "sanitizes %s errors and preserves the last successful reading and timestamp",
    async (failure) => {
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      fetchMock.mockResolvedValueOnce(
        response({ usage_daily: 4, usage_weekly: 20, usage_monthly: 80 }),
      );
      const first = await reader.read(false);
      vi.advanceTimersByTime(5000);
      if (failure === "transport")
        fetchMock.mockRejectedValueOnce(new Error("server-only-key private cause"));
      else if (failure === "parse")
        fetchMock.mockResolvedValueOnce(new Response("server-only-key invalid json"));
      else if (failure === "unknown")
        fetchMock.mockResolvedValueOnce(response({ secret: "server-only-key" }));
      else
        fetchMock.mockResolvedValueOnce(
          new Response("server-only-key private response", { status: Number(failure) }),
        );
      const stale = await reader.read(true);
      expect(stale).toEqual({ status: "stale", reading: { ...first.reading, stale: true } });
      expect(await reader.read(false)).toEqual(stale);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(log).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
      fetchMock.mockResolvedValueOnce(response({ usage_daily: 5 }));
      expect(await reader.read(true)).toEqual({
        status: "available",
        reading: {
          today: 5,
          week: null,
          month: null,
          monthlyLimit: null,
          limitLabel: null,
          updatedAt: "2026-11-28T00:00:05.000Z",
          stale: false,
        },
      });
    },
  );

  it("reports missing configuration without fetching or retaining old readings", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "");
    expect(await reader.read(false)).toEqual({ status: "not-configured", reading: null });
    expect(fetchMock).not.toHaveBeenCalled();
    vi.stubEnv("OPENROUTER_API_KEY", "server-only-key");
    fetchMock.mockResolvedValue(response({ usage_daily: 1 }));
    expect((await reader.read(false)).status).toBe("available");
    vi.stubEnv("OPENROUTER_API_KEY", "  ");
    expect(await reader.read(true)).toEqual({ status: "not-configured", reading: null });
    vi.stubEnv("OPENROUTER_API_KEY", "server-only-key");
    fetchMock.mockRejectedValueOnce(new Error("private detail"));
    expect(await reader.read(false)).toEqual({ status: "unavailable", reading: null });
  });

  it("aborts timed-out requests and returns a sanitized failure", async () => {
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("private abort detail")), {
            once: true,
          });
        }),
    );
    const pending = reader.read(false);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await pending).toEqual({ status: "unavailable", reading: null });
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it("aborts requests on disposal and rejects subsequent reads", async () => {
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("private abort detail")), {
            once: true,
          });
        }),
    );
    const pending = reader.read(false);
    reader.dispose();
    expect(await pending).toEqual({ status: "unavailable", reading: null });
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
    await expect(reader.read(true)).rejects.toThrow("Usage plugin stopped.");
  });
});
