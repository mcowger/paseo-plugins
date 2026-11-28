import { describe, expect, it } from "vitest";
import type { OpenRouterReading, OpenRouterState } from "../shared/openrouter";
import { openRouterSummary, spendPercent, staleOpenRouter } from "./openrouter-meter";

describe("OpenRouter spend bar scale", () => {
  it("scales spend against the actual monthly limit", () => {
    expect(spendPercent(200, 10_000)).toBe(2);
    expect(spendPercent(3_000, 10_000)).toBe(30);
  });

  it("does not invent a limit or show unknown spend as zero", () => {
    expect(spendPercent(200, null)).toBeNull();
    expect(spendPercent(null, 10_000)).toBeNull();
    expect(spendPercent(0, 10_000)).toBe(0);
    expect(spendPercent(1, 0)).toBeNull();
  });

  it("caps over-budget bars without changing the reported spend", () => {
    expect(spendPercent(12_000, 10_000)).toBe(100);
  });
});

describe("OpenRouter compact sidebar summary", () => {
  const reading: OpenRouterReading = {
    today: 0.0185,
    week: 900,
    month: 3_300,
    monthlyLimit: 10_000,
    limitLabel: "Monthly API-key limit",
    updatedAt: "2026-11-28T01:00:00.000Z",
    stale: false,
  };

  it("shows daily dollars but fills the bar from monthly spend and actual quota", () => {
    expect(openRouterSummary(reading)).toEqual({
      fill: 33,
      daily: "$0.0185",
      monthly: "33%",
      limit: "$10K",
    });
  });

  it("uses the reported quota, not an assumed ten thousand dollars", () => {
    expect(openRouterSummary({ ...reading, monthlyLimit: 5_000 })).toEqual({
      fill: 66,
      daily: "$0.0185",
      monthly: "66%",
      limit: "$5K",
    });
  });

  it("reports overspend honestly while capping only the bar fill", () => {
    expect(openRouterSummary({ ...reading, month: 12_000 })).toEqual({
      fill: 100,
      daily: "$0.0185",
      monthly: "120%",
      limit: "$10K",
    });
  });

  it("keeps large limits compact without native compact-notation support", () => {
    expect(openRouterSummary({ ...reading, monthlyLimit: 12_500 }).limit).toBe("$12.5K");
    expect(openRouterSummary({ ...reading, monthlyLimit: 1_000_000 }).limit).toBe("$1M");
    expect(openRouterSummary({ ...reading, monthlyLimit: 2_500_000_000 }).limit).toBe("$2.5B");
  });

  it("keeps missing spend and quota distinct from real zero", () => {
    expect(openRouterSummary(undefined)).toEqual({
      fill: null,
      daily: "Not reported",
      monthly: "—",
      limit: "—",
    });
    expect(openRouterSummary({ ...reading, monthlyLimit: null })).toEqual({
      fill: null,
      daily: "$0.0185",
      monthly: "—",
      limit: "—",
    });
    expect(openRouterSummary({ ...reading, month: null })).toEqual({
      fill: null,
      daily: "$0.0185",
      monthly: "—",
      limit: "$10K",
    });
    expect(openRouterSummary({ ...reading, today: 0, month: 0 })).toEqual({
      fill: 0,
      daily: "$0.00",
      monthly: "0%",
      limit: "$10K",
    });
    expect(openRouterSummary({ ...reading, monthlyLimit: 0 })).toEqual({
      fill: null,
      daily: "$0.0185",
      monthly: "—",
      limit: "$0",
    });
  });

  it("does not round small positive usage down to zero", () => {
    expect(openRouterSummary({ ...reading, month: 0.0185 })).toEqual({
      fill: expect.closeTo(0.000185, 10),
      daily: "$0.0185",
      monthly: "<0.01%",
      limit: "$10K",
    });
  });
});

describe("OpenRouter transport failure", () => {
  it("retains the last successful values and timestamp after an RPC failure", () => {
    const previous: OpenRouterState = {
      status: "available",
      reading: {
        today: 200,
        week: 1_000,
        month: 3_000,
        monthlyLimit: 10_000,
        limitLabel: "Monthly API-key limit",
        updatedAt: "2026-11-28T01:00:00.000Z",
        stale: false,
      },
    };
    expect(staleOpenRouter(previous)).toEqual({
      status: "stale",
      reading: { ...previous.reading, stale: true },
    });
    expect(previous.reading?.stale).toBe(false);
  });

  it("shows unavailable rather than zero before the first successful response", () => {
    expect(staleOpenRouter(undefined)).toEqual({ status: "unavailable", reading: null });
  });
});
