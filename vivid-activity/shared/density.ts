import type { Density } from "./settings";

/**
 * 本地补丁：行密度与行距。
 *
 * Paseo gives each timeline entry `marginBottom = getGapBetweenStreamItems(above, below)` (`agent-stream/spacing.ts`).
 * A plugin row that replaced a tool call, thought or todo list stays a work row, so work rows stack with no host gap
 * (getpaseo/paseo#14879): the space between two of them is the rows' own margins.
 */
export interface DensityMetrics {
  dense: boolean;
  /** Half the gap to the neighbouring work row, above and below. */
  marginTop: number;
  marginBottom: number;
  /**
   * Phones: reaches into the host's per-row side padding (`streamItemWrapper`, spacing[2] = 8px inside the list's own
   * 12px), so rows use the width the narrow screen has. Stays inside the cell, so nothing is clipped. 0 on wide layouts.
   */
  marginHorizontal: number;
  rowMinHeight: number;
  rowPaddingVertical: number;
  tile: number;
  gap: number;
  lineHeight: number;
  /** Header padding of the non-vivid palettes. */
  plainPaddingVertical: number;
}

const cache = new Map<string, DensityMetrics>();

/**
 * Visual gap between two plugin rows: compact 2px, standard 4px. Stable objects per input.
 * `native`: the phone/tablet app, whose rows stay taller.
 */
export function densityMetrics(density: Density, compactLayout: boolean, native = compactLayout): DensityMetrics {
  const id = `${density}|${compactLayout ? 1 : 0}|${native ? 1 : 0}`;
  const cached = cache.get(id);
  if (cached) return cached;
  const metrics = computeMetrics(density, compactLayout, native);
  cache.set(id, metrics);
  return metrics;
}

function computeMetrics(density: Density, compactLayout: boolean, native: boolean): DensityMetrics {
  const dense = density === "compact";
  const margin = dense ? 1 : 2;
  return {
    dense,
    marginTop: margin,
    marginBottom: margin,
    marginHorizontal: compactLayout ? -8 : 0,
    rowMinHeight: dense ? (compactLayout || native ? 30 : 24) : compactLayout ? 32 : 30,
    rowPaddingVertical: dense ? 1 : 3,
    tile: dense ? 18 : 20,
    gap: compactLayout ? (dense ? 5 : 6) : dense ? 7 : 8,
    lineHeight: dense ? 16 : 18,
    plainPaddingVertical: dense ? 0 : 2,
  };
}

