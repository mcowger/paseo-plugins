import type { PluginSurfaceProps } from "@getpaseo/plugin/client";

export function meterColor(theme: PluginSurfaceProps["theme"], usedPct: number | null) {
  return usedPct === null
    ? theme.colors.foregroundMuted
    : usedPct > 90
      ? theme.colors.statusDanger
      : usedPct >= 75
        ? theme.colors.statusWarning
        : theme.colors.statusSuccess;
}
