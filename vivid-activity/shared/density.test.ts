import { describe, expect, it } from "vitest";
import { densityMetrics } from "./density";

describe("row density", () => {
  const gap = (metrics: ReturnType<typeof densityMetrics>) => metrics.marginTop + metrics.marginBottom;

  it("leaves 2px between rows in 紧凑 and 4px in 标准", () => {
    expect(gap(densityMetrics("compact", false))).toBe(2);
    expect(gap(densityMetrics("standard", false))).toBe(4);
    expect(densityMetrics("standard", true)).toMatchObject({ rowMinHeight: 32, rowPaddingVertical: 3, tile: 20, marginTop: 2, marginBottom: 2 });
    expect(densityMetrics("standard", false).rowMinHeight).toBe(30);
  });

  it("makes compact rows shorter: phone 36 → 32px per row, desktop 34 → 26px", () => {
    const pitch = (density: "compact" | "standard", phone: boolean) => densityMetrics(density, phone).rowMinHeight + gap(densityMetrics(density, phone));
    expect(pitch("standard", true)).toBe(36);
    expect(pitch("compact", true)).toBe(32);
    expect(pitch("standard", false)).toBe(34);
    expect(pitch("compact", false)).toBe(26);
  });

  it("keeps compact native rows taller, tablets included", () => {
    expect(densityMetrics("compact", false, true).rowMinHeight).toBe(30);
    expect(densityMetrics("compact", false, false).rowMinHeight).toBe(24);
  });

  it("returns stable objects so memoised styles survive re-renders", () => {
    expect(densityMetrics("compact", true)).toBe(densityMetrics("compact", true));
  });
});
