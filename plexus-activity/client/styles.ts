import type { PluginTheme } from "@getpaseo/plugin";
import type { TextStyle, ViewStyle } from "react-native";

/**
 * Colours come only from the host theme tokens (`PluginTheme.colors`), so the panel follows the active
 * Paseo theme. Each role maps onto one token:
 * - `success`: successful status, output tokens, tool calls.
 * - `warning`: in-flight rows, cache read, tools defined.
 * - `danger`: error status.
 * - `accent`: input and message counts, reasoning effort.
 * - `foreground`: cache write.
 * - `muted`: labels and secondary values.
 */
export interface ActivityPalette {
  readonly foreground: string;
  readonly muted: string;
  readonly accent: string;
  readonly success: string;
  readonly warning: string;
  readonly danger: string;
}

/** Horizontal padding of the list; row width is the list width less twice this. */
export const LIST_PADDING = 8;
/** Upper bound on the list width, so the table can use a wide main window. Matches `listContent.maxWidth`. */
export const LIST_MAX_WIDTH = 1400;

/** Gap between table cells, and horizontal padding of the table header and rows. */
export const TABLE_GAP = 6;
const TABLE_PADDING = 10;

export type ColumnId =
  | "status"
  | "time"
  | "key"
  | "api"
  | "model"
  | "tokens"
  | "cost"
  | "perf"
  | "meta";

export interface TableColumn {
  readonly id: ColumnId;
  readonly label: string;
  /** Fixed width, or the minimum width when `grow` is set. */
  readonly width: number;
  /** The column takes the space left over after the fixed columns. */
  readonly grow?: true;
}

/**
 * Logs-table columns, left to right, matching Plexus's logs table. The header and every row render
 * from this list, so a label and the values under it always share one width.
 */
export const TABLE_COLUMNS: readonly TableColumn[] = [
  { id: "status", label: "STATUS", width: 32 },
  { id: "time", label: "DATE", width: 92 },
  { id: "key", label: "KEY", width: 180 },
  { id: "api", label: "API", width: 56 },
  { id: "model", label: "MODEL", width: 140, grow: true },
  { id: "tokens", label: "TOKENS", width: 184 },
  { id: "cost", label: "COST", width: 84 },
  { id: "perf", label: "PERF", width: 92 },
  { id: "meta", label: "META", width: 150 },
];

/** Narrowest row that fits every column at its minimum width, its gaps, and the row padding. */
const TABLE_MIN_ROW_WIDTH =
  TABLE_COLUMNS.reduce((sum, column) => sum + column.width, 0) +
  (TABLE_COLUMNS.length - 1) * TABLE_GAP +
  2 * TABLE_PADDING;

/** Whether a list of this measured width gets the table layout. */
export function isWideLayout(listWidth: number): boolean {
  return Math.min(listWidth, LIST_MAX_WIDTH) - 2 * LIST_PADDING >= TABLE_MIN_ROW_WIDTH;
}

/** Layout of one table column; the header and the rows both use it. */
export function columnStyle(column: TableColumn): ViewStyle {
  return column.grow
    ? { flex: 1, minWidth: column.width, justifyContent: "center" }
    : { width: column.width, flexShrink: 0, justifyContent: "center" };
}

export interface ActivityStyles {
  readonly palette: ActivityPalette;
  readonly root: ViewStyle;
  readonly header: ViewStyle;
  readonly scopeButton: ViewStyle;
  readonly scopeLabel: TextStyle;
  readonly pill: ViewStyle;
  readonly dot: ViewStyle;
  readonly pillLabel: TextStyle;
  readonly iconButton: ViewStyle;
  readonly listContent: ViewStyle;
  readonly card: ViewStyle;
  readonly cardPending: ViewStyle;
  readonly cardLine: ViewStyle;
  readonly cardTitle: TextStyle;
  readonly effortChip: ViewStyle;
  readonly effortText: TextStyle;
  readonly metaItem: ViewStyle;
  readonly metaText: TextStyle;
  readonly metaProvider: TextStyle;
  readonly cardChevron: ViewStyle;
  readonly detailGrid: ViewStyle;
  readonly detailField: ViewStyle;
  readonly detailValue: TextStyle;
  readonly inlineRow: ViewStyle;
  readonly tokenFigure: ViewStyle;
  readonly cellStack: ViewStyle;
  readonly statusBadge: ViewStyle;
  readonly tableHeader: ViewStyle;
  readonly tableHeaderText: TextStyle;
  readonly tableRow: ViewStyle;
  readonly tableRowPending: ViewStyle;
  readonly primaryText: TextStyle;
  readonly secondaryText: TextStyle;
  readonly keyText: TextStyle;
  readonly numericText: TextStyle;
  readonly costText: TextStyle;
  readonly perfText: TextStyle;
  readonly centerState: ViewStyle;
  readonly stateTitle: TextStyle;
  readonly stateBody: TextStyle;
  readonly actionButton: ViewStyle;
  readonly actionLabel: TextStyle;
  readonly optionRow: ViewStyle;
  readonly optionRowSelected: ViewStyle;
  readonly optionLabel: TextStyle;
  readonly optionMeta: TextStyle;
}

export function createActivityStyles(theme: PluginTheme, compact: boolean): ActivityStyles {
  const small = compact ? 10 : 11;
  const base = compact ? 11 : 12;
  const palette: ActivityPalette = {
    foreground: theme.colors.foreground,
    muted: theme.colors.foregroundMuted,
    accent: theme.colors.accent,
    success: theme.colors.statusSuccess,
    warning: theme.colors.statusWarning,
    danger: theme.colors.statusDanger,
  };
  // The UI font with tabular figures keeps digits aligned without a monospace face.
  const numeric: TextStyle = {
    fontSize: small,
    fontVariant: ["tabular-nums"],
  };

  return {
    palette,
    root: { flex: 1, backgroundColor: theme.colors.surface0 },
    header: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderBottomWidth: 1,
      borderBottomColor: theme.colors.border,
    },
    scopeButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 6,
      backgroundColor: theme.colors.surface2,
      flexShrink: 1,
    },
    scopeLabel: {
      color: theme.colors.foreground,
      fontSize: small,
      fontWeight: "600",
      flexShrink: 1,
    },
    pill: { flexDirection: "row", alignItems: "center", gap: 4, marginLeft: "auto" },
    dot: { width: 6, height: 6, borderRadius: 3 },
    pillLabel: { color: theme.colors.foregroundMuted, fontSize: small },
    iconButton: { padding: 4, borderRadius: 4 },
    // Also used by the full-screen surface, where a centred column reads better than full-bleed rows.
    listContent: {
      padding: LIST_PADDING,
      gap: 8,
      paddingBottom: 24,
      width: "100%",
      maxWidth: LIST_MAX_WIDTH,
      alignSelf: "center",
    },
    card: {
      backgroundColor: theme.colors.surface1,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.colors.border,
      paddingVertical: 10,
      paddingHorizontal: 12,
      gap: 8,
    },
    cardPending: { borderLeftWidth: 3, borderLeftColor: theme.colors.statusWarning },
    cardLine: { flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 },
    cardTitle: {
      flex: 1,
      minWidth: 0,
      color: theme.colors.foreground,
      fontSize: base + 2,
      fontWeight: "500",
    },
    effortChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      maxWidth: 80,
      flexShrink: 1,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 4,
      backgroundColor: theme.colors.surface2,
    },
    effortText: { color: theme.colors.accent, fontSize: small, fontWeight: "500", flexShrink: 1 },
    metaItem: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1, minWidth: 0 },
    metaText: { ...numeric, color: theme.colors.foregroundMuted, fontSize: base },
    metaProvider: { color: theme.colors.foregroundMuted, fontSize: base, flexShrink: 1 },
    cardChevron: { marginLeft: "auto", flexShrink: 0 },
    detailGrid: { gap: 12 },
    detailField: { gap: 2 },
    detailValue: { color: theme.colors.foreground, fontSize: base + 1 },
    inlineRow: { flexDirection: "row", alignItems: "center", gap: 3, minWidth: 0 },
    tokenFigure: { flexDirection: "row", alignItems: "center", gap: 2 },
    cellStack: { gap: 1, minWidth: 0 },
    statusBadge: {
      width: 24,
      height: 24,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
    },
    tableHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: TABLE_GAP,
      paddingHorizontal: TABLE_PADDING,
      paddingVertical: 6,
      borderBottomWidth: 1,
      borderBottomColor: theme.colors.border,
    },
    tableHeaderText: { color: theme.colors.foregroundMuted, fontSize: small, fontWeight: "600" },
    tableRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: TABLE_GAP,
      paddingHorizontal: TABLE_PADDING,
      paddingVertical: 7,
      borderBottomWidth: 1,
      borderBottomColor: theme.colors.border,
    },
    tableRowPending: { borderLeftWidth: 3, borderLeftColor: theme.colors.statusWarning },
    primaryText: { color: theme.colors.foreground, fontSize: base, fontWeight: "600" },
    secondaryText: { color: theme.colors.foregroundMuted, fontSize: small },
    keyText: { color: theme.colors.foreground, fontSize: base, fontWeight: "500" },
    numericText: { ...numeric, color: theme.colors.foreground },
    costText: { ...numeric, color: theme.colors.foreground, fontWeight: "600" },
    perfText: { ...numeric, color: theme.colors.foregroundMuted },
    centerState: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 20,
      paddingVertical: 32,
      gap: 8,
    },
    stateTitle: {
      color: theme.colors.foreground,
      fontSize: base + 1,
      fontWeight: "600",
      textAlign: "center",
    },
    stateBody: {
      color: theme.colors.foregroundMuted,
      fontSize: small,
      lineHeight: small + 5,
      textAlign: "center",
    },
    actionButton: {
      marginTop: 4,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface2,
    },
    actionLabel: { color: theme.colors.foreground, fontSize: small, fontWeight: "600" },
    optionRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
      paddingVertical: 10,
      paddingHorizontal: 6,
      borderBottomWidth: 1,
      borderBottomColor: theme.colors.border,
    },
    optionRowSelected: { backgroundColor: theme.colors.surface2 },
    optionLabel: { color: theme.colors.foreground, fontSize: base, flexShrink: 1 },
    optionMeta: { color: theme.colors.foregroundMuted, fontSize: small },
  };
}
