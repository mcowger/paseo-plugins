import { describe, expect, it } from "vitest";
import { meterColor } from "./meter-color";

const theme = {
  colors: {
    surface0: "#111",
    surface1: "#222",
    surface2: "#333",
    border: "#444",
    foreground: "#fff",
    foregroundMuted: "#aaa",
    accent: "#00f",
    accentForeground: "#fff",
    statusSuccess: "green",
    statusWarning: "yellow",
    statusDanger: "red",
  },
};

describe("meter fill colors", () => {
  it.each([
    [0, "green"],
    [74, "green"],
    [74.99, "green"],
    [75, "yellow"],
    [76, "yellow"],
    [90, "yellow"],
    [90.01, "red"],
    [100, "red"],
    [120, "red"],
    [null, "#aaa"],
  ] as const)("colors %s percent used as %s", (usedPct, color) => {
    expect(meterColor(theme, usedPct)).toBe(color);
  });
});
