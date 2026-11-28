import { Icon, Modal } from "@getpaseo/plugin/client/ui";
import { memo, type ReactElement, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { formatApiType } from "../shared/api-types";
import {
  computeEndToEndTps,
  computeLiveDurationMs,
  formatClockTime,
  formatCompactReasoningEffort,
  formatCost,
  formatCount,
  formatDayStamp,
  formatMs,
  formatReasoningEffort,
  formatRowThroughput,
  formatTokens,
  formatTps,
} from "../shared/format";
import type { UsageRow } from "../shared/view";
import {
  type ActivityPalette,
  type ActivityStyles,
  type ColumnId,
  columnStyle,
  TABLE_COLUMNS,
} from "./styles";

/**
 * Mirrors Plexus's logs table (`components/logs/DesktopLogRow.tsx` and `MobileLogRow.tsx`): the same
 * lucide icons, the same cell structure, and the same `-` for missing values. The wide list renders
 * one table row from `TABLE_COLUMNS`, and the header renders the same list, so they stay aligned. The
 * narrow list renders the same cells as a stack of strips.
 *
 * Icon names are PascalCase lucide exports and must stay that way (`card.test.ts` checks it).
 */

export interface ActivityCardProps {
  readonly row: UsageRow;
  /** Skew-corrected client clock; only needed while the request is in flight. */
  readonly now: number | null;
  readonly styles: ActivityStyles;
  /** Table layout (wide list) rather than the compact card. */
  readonly wide: boolean;
}

type Tone = keyof ActivityPalette;

interface Glyph {
  readonly name: string;
  readonly tone: Tone;
}

interface CellProps {
  readonly row: UsageRow;
  readonly now: number | null;
  readonly styles: ActivityStyles;
}

const ICON_SIZE = 14;
const LOGO_SIZE = 16;
/** Width of each line's leading token count, so the bracket groups start in one column. */
const TOKEN_LEAD_WIDTH = 42;

const GLYPH = {
  success: { name: "CircleCheck", tone: "success" },
  pending: { name: "LoaderCircle", tone: "warning" },
  error: { name: "CircleX", tone: "danger" },
  unknownStatus: { name: "CircleQuestionMark", tone: "muted" },
  input: { name: "CloudUpload", tone: "accent" },
  output: { name: "CloudDownload", tone: "success" },
  cacheRead: { name: "PackageOpen", tone: "warning" },
  cacheWrite: { name: "PencilLine", tone: "foreground" },
  reasoning: { name: "BrainCog", tone: "accent" },
  streamed: { name: "Zap", tone: "accent" },
  notStreamed: { name: "ZapOff", tone: "muted" },
  passthrough: { name: "MoveHorizontal", tone: "warning" },
  vision: { name: "Eye", tone: "warning" },
  arrow: { name: "ArrowRight", tone: "muted" },
  unknownApi: { name: "CircleQuestionMark", tone: "muted" },
  messages: { name: "MessagesSquare", tone: "accent" },
  toolCalls: { name: "PlugZap", tone: "success" },
  toolsDefined: { name: "Wrench", tone: "warning" },
  endTurn: { name: "CirclePause", tone: "warning" },
  toolUse: { name: "Hammer", tone: "success" },
  stop: { name: "Octagon", tone: "danger" },
  length: { name: "RulerDimensionLine", tone: "danger" },
  otherFinish: { name: "ChevronDown", tone: "muted" },
} satisfies Record<string, Glyph>;

/**
 * Lucide stand-ins for Plexus's API_LOGOS, keyed by protocol label. Inline-SVG icons do not render
 * in the native app, so provider logos are approximated with lucide glyphs only.
 */
const API_GLYPH: Readonly<Record<string, Glyph>> = {
  messages: { name: "Asterisk", tone: "foreground" },
  chat: { name: "Aperture", tone: "foreground" },
  completions: { name: "Aperture", tone: "foreground" },
  responses: { name: "Orbit", tone: "foreground" },
  gemini: { name: "Sparkles", tone: "foreground" },
  vertex: { name: "Sparkles", tone: "foreground" },
  ollama: { name: "Box", tone: "foreground" },
  antigravity: { name: "Rocket", tone: "foreground" },
};

function statusGlyph(status: string | null): Glyph {
  if (status === "success") return GLYPH.success;
  if (status === "pending") return GLYPH.pending;
  if (status === "error") return GLYPH.error;
  return GLYPH.unknownStatus;
}

function finishGlyph(reason: string | null): Glyph | null {
  if (reason === null) return null;
  if (reason === "end_turn") return GLYPH.endTurn;
  if (reason === "tool_calls" || reason === "tool_use") return GLYPH.toolUse;
  if (reason === "stop") return GLYPH.stop;
  if (reason === "length") return GLYPH.length;
  return GLYPH.otherFinish;
}

function count(value: number | null): string {
  return value === null ? "-" : formatCount(value);
}

function ColorIcon({
  glyph,
  styles,
  size = ICON_SIZE,
}: {
  readonly glyph: Glyph;
  readonly styles: ActivityStyles;
  readonly size?: number;
}): ReactElement {
  return <Icon name={glyph.name} size={size} color={styles.palette[glyph.tone]} />;
}

/** A round status badge: a faint tint of the tone behind the icon, using theme tokens only. */
function StatusBadge({ row, styles }: CellProps): ReactElement {
  const glyph = statusGlyph(row.status);
  return (
    <View style={styles.statusBadge}>
      <View
        style={[
          StyleSheet.absoluteFillObject,
          { borderRadius: 11, opacity: 0.18, backgroundColor: styles.palette[glyph.tone] },
        ]}
      />
      <ColorIcon glyph={glyph} styles={styles} />
    </View>
  );
}

function TimeCell({ row, styles }: CellProps): ReactElement {
  return (
    <View style={styles.cellStack}>
      <Text style={styles.primaryText} numberOfLines={1}>
        {formatClockTime(row.date)}
      </Text>
      <Text style={styles.secondaryText} numberOfLines={1}>
        {formatDayStamp(row.date)}
      </Text>
    </View>
  );
}

function KeyCell({ row, styles }: CellProps): ReactElement {
  return (
    <Text style={styles.keyText} numberOfLines={1} ellipsizeMode="tail">
      {row.apiKey ?? "-"}
    </Text>
  );
}

/** Lucide stand-in for a protocol's logo, or a muted fallback for protocols with none. */
function ApiLogo({
  apiType,
  styles,
}: {
  readonly apiType: string | null;
  readonly styles: ActivityStyles;
}): ReactElement {
  const glyph = API_GLYPH[formatApiType(apiType)] ?? GLYPH.unknownApi;
  return <ColorIcon glyph={glyph} styles={styles} size={LOGO_SIZE} />;
}

/** Incoming logo → outgoing logo over the stream and passthrough flags. */
function ApiCell({ row, styles }: CellProps): ReactElement {
  const stream = row.isStreamed ? GLYPH.streamed : GLYPH.notStreamed;
  return (
    <View style={styles.cellStack}>
      <View style={styles.inlineRow}>
        <ApiLogo apiType={row.incomingApiType} styles={styles} />
        <ColorIcon glyph={GLYPH.arrow} styles={styles} />
        <ApiLogo apiType={row.outgoingApiType} styles={styles} />
      </View>
      <View style={styles.inlineRow}>
        <ColorIcon glyph={stream} styles={styles} />
        {row.isPassthrough ? <ColorIcon glyph={GLYPH.passthrough} styles={styles} /> : null}
        {row.isVisionFallthrough ? <ColorIcon glyph={GLYPH.vision} styles={styles} /> : null}
      </View>
    </View>
  );
}

function ModelCell({ row, styles }: CellProps): ReactElement {
  const slug =
    row.provider !== null && row.modelSlug !== null
      ? `${row.provider}:${row.modelSlug}`
      : row.modelSlug;
  const effort = formatReasoningEffort(row.reasoningEffort);
  return (
    <View style={styles.cellStack}>
      <Text style={styles.primaryText} numberOfLines={1}>
        {row.incomingModelAlias ?? row.modelSlug ?? "-"}
      </Text>
      <Text style={styles.secondaryText} numberOfLines={1}>
        {slug ?? "-"}
      </Text>
      {effort !== null ? (
        <View style={styles.inlineRow}>
          <ColorIcon glyph={GLYPH.reasoning} styles={styles} />
          <Text style={[styles.secondaryText, { color: styles.palette.accent }]} numberOfLines={1}>
            {effort}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** One token figure: an icon and its value. `leadWidth` fixes the width of a line's leading count only. */
function TokenFigure({
  glyph,
  value,
  estimated,
  leadWidth,
  styles,
}: {
  readonly glyph: Glyph;
  readonly value: number | null;
  readonly estimated: boolean;
  readonly leadWidth?: number;
  readonly styles: ActivityStyles;
}): ReactElement {
  const text = formatTokens(value);
  return (
    <View style={styles.tokenFigure}>
      <ColorIcon glyph={glyph} styles={styles} />
      <Text
        style={
          leadWidth === undefined
            ? styles.numericText
            : [styles.numericText, { width: leadWidth, textAlign: "right" }]
        }
        numberOfLines={1}
      >
        {text === "-" || !estimated ? text : `~${text}`}
      </Text>
    </View>
  );
}

/** Two inline runs like Plexus: `↑2 (⛁75.1k / ✎851)` and `↓148 (🧠-)`. Only the leading count has a fixed width. */
function TokensCell({ row, styles }: CellProps): ReactElement {
  const { tokens } = row;
  return (
    <View style={styles.cellStack}>
      <View style={styles.inlineRow}>
        <TokenFigure
          glyph={GLYPH.input}
          value={tokens.input}
          estimated={tokens.estimated}
          leadWidth={TOKEN_LEAD_WIDTH}
          styles={styles}
        />
        <Text style={styles.secondaryText}>(</Text>
        <TokenFigure
          glyph={GLYPH.cacheRead}
          value={tokens.cached}
          estimated={tokens.estimated}
          styles={styles}
        />
        <Text style={styles.secondaryText}>/</Text>
        <TokenFigure
          glyph={GLYPH.cacheWrite}
          value={tokens.cacheWrite}
          estimated={tokens.estimated}
          styles={styles}
        />
        <Text style={styles.secondaryText}>)</Text>
      </View>
      <View style={styles.inlineRow}>
        <TokenFigure
          glyph={GLYPH.output}
          value={tokens.output}
          estimated={tokens.estimated}
          leadWidth={TOKEN_LEAD_WIDTH}
          styles={styles}
        />
        <Text style={styles.secondaryText}>(</Text>
        <TokenFigure
          glyph={GLYPH.reasoning}
          value={tokens.reasoning}
          estimated={tokens.estimated}
          styles={styles}
        />
        <Text style={styles.secondaryText}>)</Text>
      </View>
    </View>
  );
}

function CostCell({ row, styles }: CellProps): ReactElement {
  return (
    <Text style={styles.costText} numberOfLines={1}>
      {formatCost(row.costTotal)}
    </Text>
  );
}

function PerfCell({ row, now, styles }: CellProps): ReactElement {
  // Live duration while in flight, otherwise the recorded duration.
  const duration = now === null ? row.durationMs : computeLiveDurationMs(row.startTime, now);
  const tps = row.tokensPerSec ?? row.liveTokensPerSec;
  const e2e = computeEndToEndTps(row.tokens.output, row.tokens.reasoning, duration);
  return (
    <View style={styles.cellStack}>
      <Text style={styles.primaryText} numberOfLines={1}>
        {`Dur: ${formatMs(duration)}`}
      </Text>
      <Text style={styles.perfText} numberOfLines={1}>
        {`TTFT: ${formatMs(row.ttftMs)}`}
      </Text>
      <Text style={styles.perfText} numberOfLines={1}>
        {`TPS: ${formatTps(tps)}`}
      </Text>
      <Text style={styles.perfText} numberOfLines={1}>
        {`E2E: ${formatTps(e2e)}`}
      </Text>
    </View>
  );
}

/** Counts in a 2×2 grid: messages and tool calls, then tools defined and the finish reason. */
function MetaCell({ row, styles }: CellProps): ReactElement {
  const finish = finishGlyph(row.finishReason);
  return (
    <View style={styles.cellStack}>
      <View style={styles.inlineRow}>
        <ColorIcon glyph={GLYPH.messages} styles={styles} />
        <Text style={styles.numericText}>{count(row.messageCount)}</Text>
        <ColorIcon glyph={GLYPH.toolCalls} styles={styles} />
        <Text style={styles.numericText}>{count(row.toolCallsCount)}</Text>
      </View>
      <View style={styles.inlineRow}>
        <ColorIcon glyph={GLYPH.toolsDefined} styles={styles} />
        <Text style={styles.numericText}>{count(row.toolsDefined)}</Text>
        {finish !== null ? (
          <>
            <ColorIcon glyph={finish} styles={styles} />
            <Text style={styles.secondaryText} numberOfLines={1}>
              {row.finishReason}
            </Text>
          </>
        ) : null}
      </View>
    </View>
  );
}

/** Each column's cell, keyed by column id. The header and rows both walk `TABLE_COLUMNS`. */
const CELLS: Record<ColumnId, (props: CellProps) => ReactElement> = {
  status: StatusBadge,
  time: TimeCell,
  key: KeyCell,
  api: ApiCell,
  model: ModelCell,
  tokens: TokensCell,
  cost: CostCell,
  perf: PerfCell,
  meta: MetaCell,
};

export function ActivityTableHeader({ styles }: { readonly styles: ActivityStyles }): ReactElement {
  return (
    <View style={styles.tableHeader}>
      {TABLE_COLUMNS.map((column) => (
        <View key={column.id} style={columnStyle(column)}>
          {column.id === "status" ? (
            <Icon name="Circle" size={12} color={styles.palette.muted} />
          ) : (
            <Text style={styles.tableHeaderText} numberOfLines={1}>
              {column.label}
            </Text>
          )}
        </View>
      ))}
    </View>
  );
}

/** One table row: each column's cell, laid out by the same `columnStyle` as the header. */
function WideRow({ row, now, styles }: CellProps): ReactElement {
  return (
    <>
      {TABLE_COLUMNS.map((column) => {
        const Cell = CELLS[column.id];
        return (
          <View key={column.id} style={columnStyle(column)}>
            <Cell row={row} now={now} styles={styles} />
          </View>
        );
      })}
    </>
  );
}

/** Plexus's MobileLogRow breakpoint: the attempts count shows from 22rem (352px). */
const ATTEMPTS_MIN_WIDTH = 352;

/** Recorded duration, or the live elapsed time while the request is in flight. */
function rowDurationMs(row: UsageRow, now: number | null): number | null {
  if (row.durationMs !== null) return row.durationMs;
  return row.status === "pending" && now !== null
    ? computeLiveDurationMs(row.startTime, now)
    : null;
}

function optionalCount(value: number | null): string | null {
  return value === null ? null : formatCount(value);
}

/** Plexus's request details: label and value pairs, with missing values left out. */
function RequestDetails({ row, now, styles }: CellProps): ReactElement {
  const status = row.status ?? "unknown";
  const duration = rowDurationMs(row, now);
  const fields: readonly (readonly [string, string | null])[] = [
    ["Model alias", row.incomingModelAlias],
    ["Status", status],
    ["Timestamp", `${formatDayStamp(row.date)} ${formatClockTime(row.date)}`],
    [status === "pending" ? "Elapsed" : "Duration", duration === null ? null : formatMs(duration)],
    ["Cost", row.costTotal === null ? null : formatCost(row.costTotal)],
    ["Reasoning effort", formatReasoningEffort(row.reasoningEffort)],
    ["Route", [row.provider, row.modelSlug].filter(Boolean).join(" / ") || null],
    ["Service tier", row.serviceTier],
    ["Key name", row.apiKey],
    ["Incoming API", row.incomingApiType === null ? null : formatApiType(row.incomingApiType)],
    ["Outgoing API", row.outgoingApiType === null ? null : formatApiType(row.outgoingApiType)],
    ["Input tokens", optionalCount(row.tokens.input)],
    ["Output tokens", optionalCount(row.tokens.output)],
    ["Reasoning tokens", optionalCount(row.tokens.reasoning)],
    ["Cached tokens", optionalCount(row.tokens.cached)],
    ["Cache write tokens", optionalCount(row.tokens.cacheWrite)],
    [
      status === "pending" ? "Estimated throughput" : "End-to-end throughput",
      formatRowThroughput({
        status: row.status,
        tokensOutput: row.tokens.output,
        tokensReasoning: row.tokens.reasoning,
        durationMs: row.durationMs,
        liveTokensPerSec: row.liveTokensPerSec,
      }),
    ],
    ["Messages", optionalCount(row.messageCount)],
    ["Tool calls", optionalCount(row.toolCallsCount)],
    ["Attempts", optionalCount(row.attemptCount)],
    ["Request ID", row.requestId],
  ];

  return (
    <View style={styles.detailGrid}>
      {fields.map(([label, value]) =>
        value === null ? null : (
          <View key={label} style={styles.detailField}>
            <Text style={styles.secondaryText}>{label}</Text>
            <Text style={styles.detailValue} selectable>
              {value}
            </Text>
          </View>
        ),
      )}
    </View>
  );
}

/**
 * Narrow row, replicating Plexus's MobileLogRow. Line one: alias, throughput, effort chip and status.
 * Line two: time, duration, cost, provider and attempts, then a chevron. Tapping opens the details.
 */
function NarrowCard({ row, now, styles }: CellProps): ReactElement {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [wideEnough, setWideEnough] = useState(false);
  const status = row.status ?? "unknown";
  const alias = row.incomingModelAlias ?? row.modelSlug ?? "-";
  const time = formatClockTime(row.date);
  const duration = rowDurationMs(row, now);
  const cost = row.costTotal === null ? null : formatCost(row.costTotal);
  const effort = formatCompactReasoningEffort(row.reasoningEffort);
  const throughput = formatRowThroughput({
    status: row.status,
    tokensOutput: row.tokens.output,
    tokensReasoning: row.tokens.reasoning,
    durationMs: row.durationMs,
    liveTokensPerSec: row.liveTokensPerSec,
  });
  const attempts =
    wideEnough && row.attemptCount !== null && row.attemptCount > 1
      ? `${row.attemptCount} attempts`
      : null;
  const meta: readonly (readonly [string, string | null])[] = [
    ["time", time],
    ["duration", duration === null ? null : formatMs(duration)],
    ["cost", cost],
    ["provider", row.provider],
    ["attempts", attempts],
  ];

  return (
    <>
      <Pressable
        style={[styles.card, row.status === "pending" && styles.cardPending]}
        onPress={() => setDetailsOpen(true)}
        onLayout={(event) => setWideEnough(event.nativeEvent.layout.width >= ATTEMPTS_MIN_WIDTH)}
        accessibilityRole="button"
        accessibilityLabel={`${alias}, ${status}, ${time}. View request details`}
      >
        <View style={styles.cardLine}>
          <Text style={styles.cardTitle} numberOfLines={1}>
            {alias}
          </Text>
          {throughput !== null ? (
            <Text style={styles.perfText} numberOfLines={1}>
              {throughput}
            </Text>
          ) : null}
          {effort !== null ? (
            <View style={styles.effortChip}>
              <ColorIcon glyph={GLYPH.reasoning} styles={styles} size={12} />
              <Text style={styles.effortText} numberOfLines={1}>
                {effort}
              </Text>
            </View>
          ) : null}
          <StatusBadge row={row} now={now} styles={styles} />
        </View>
        <View style={styles.cardLine}>
          {meta.map(([key, value]) =>
            value === null ? null : (
              <View key={key} style={styles.metaItem}>
                {key === "time" ? null : <Text style={styles.metaText}>·</Text>}
                <Text
                  style={key === "provider" ? styles.metaProvider : styles.metaText}
                  numberOfLines={1}
                >
                  {value}
                </Text>
              </View>
            ),
          )}
          <View style={styles.cardChevron}>
            <Icon name="ChevronRight" size={16} color={styles.palette.muted} />
          </View>
        </View>
      </Pressable>
      <Modal title="Request details" open={detailsOpen} onOpenChange={setDetailsOpen}>
        <Modal.Content>
          <RequestDetails row={row} now={now} styles={styles} />
        </Modal.Content>
      </Modal>
    </>
  );
}

export const ActivityCard = memo(function ActivityCard({
  row,
  now,
  styles,
  wide,
}: ActivityCardProps): ReactElement {
  const pending = row.status === "pending";
  if (wide) {
    return (
      <View style={[styles.tableRow, pending && styles.tableRowPending]}>
        <WideRow row={row} now={now} styles={styles} />
      </View>
    );
  }
  return <NarrowCard row={row} now={now} styles={styles} />;
});
