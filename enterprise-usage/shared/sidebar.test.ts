import { describe, expect, it } from "vitest";
import { sidebarPreferences } from "./sidebar";

describe("sidebar preferences", () => {
  it("retains hidden bars and values when saved settings are loaded", () => {
    expect(
      sidebarPreferences.schema.parse({
        orientation: "vertical",
        providers: [],
        openRouterValues: [],
        showPercent: false,
      }),
    ).toEqual({
      orientation: "vertical",
      meterHeight: 56,
      providers: [],
      openRouterValues: [],
      showPercent: false,
    });
  });

  it("retains a selected provider and its selected spend periods", () => {
    expect(
      sidebarPreferences.schema.parse({
        providers: ["openrouter"],
        openRouterValues: ["weekly", "monthSpend", "status"],
      }),
    ).toEqual({
      orientation: "horizontal",
      meterHeight: 56,
      providers: ["openrouter"],
      openRouterValues: ["weekly", "monthSpend", "status"],
      showPercent: true,
    });
  });

  it("persists one height for all meters and rejects unusable sizes", () => {
    expect(sidebarPreferences.schema.parse({ meterHeight: 96 }).meterHeight).toBe(96);
    for (const meterHeight of [0, 15, 241, 56.5, Number.NaN]) {
      expect(sidebarPreferences.schema.safeParse({ meterHeight }).success).toBe(false);
    }
  });
});
