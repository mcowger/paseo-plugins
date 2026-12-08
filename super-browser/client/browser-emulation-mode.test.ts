import { describe, expect, it } from "vitest";
import {
  createEmulationChoices,
  matchingResolutionPresetId,
  selectionFlipsMobile,
  selectionMode,
} from "./browser-emulation-mode";

describe("device defaults for shared emulation", () => {
  it("keeps an already matching mode; an explicit toggle applies the remembered profile's native display", () => {
    const choices = createEmulationChoices({ platform: "web" });
    choices.remember(null);
    expect(choices.toggle("desktop")).toEqual({ presetId: "pixel-7-sharp" });
    expect(createEmulationChoices({ platform: "ios" }).toggle("desktop")).toEqual({
      presetId: "iphone-15-pro",
    });
    expect(choices.toggle("mobile")).toEqual({ presetId: "desktop-chrome" });
    expect(selectionMode(null)).toBe("desktop");
    expect(selectionMode("pixel-7")).toBe("mobile");
  });
  it("remembers behavior profiles for explicit toggles without claiming their native dimensions", () => {
    const choices = createEmulationChoices({ platform: "web" });
    choices.remember("desktop-1920x1080");
    choices.remember("iphone-15-pro");
    expect(choices.toggle("desktop")).toEqual({ presetId: "iphone-15-pro" });
    expect(choices.toggle("mobile")).toEqual({ presetId: "desktop-1920x1080" });
    expect(
      matchingResolutionPresetId({
        devicePresetId: "iphone-15-pro",
        viewport: { width: 1920, height: 1080 },
        captureScale: 1,
      }),
    ).toBeNull();
  });
  it("reloads only on an explicit desktop<->mobile flip", () => {
    expect(selectionFlipsMobile(null, { presetId: "pixel-7-sharp" })).toBe(true);
    expect(selectionFlipsMobile("pixel-7", { presetId: "desktop-chrome" })).toBe(true);
    expect(selectionFlipsMobile("pixel-7", { presetId: "iphone-15-pro" })).toBe(false);
    expect(selectionFlipsMobile("desktop-chrome", { presetId: "desktop-1920x1080" })).toBe(false);
    expect(selectionFlipsMobile(null, { presetId: "iphone-15-pro", preserveDisplay: true })).toBe(
      false,
    );
  });
  it("checks exact viewport and capture density in resolution selection", () => {
    const base = {
      devicePresetId: "pixel-7-sharp" as const,
      viewport: { width: 412, height: 839 },
      captureScale: 2,
    };
    expect(matchingResolutionPresetId(base)).toBe("pixel-7-sharp");
    expect(matchingResolutionPresetId({ ...base, captureScale: 1 })).toBeNull();
    expect(
      matchingResolutionPresetId({ ...base, viewport: { width: 1920, height: 1200 } }),
    ).toBeNull();
    expect(matchingResolutionPresetId(null)).toBeNull();
  });
});
