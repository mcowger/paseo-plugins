import { t } from "../shared/text";
import type { ReactNode } from "react";
import { Text, View } from "react-native";
import type { ActivityPalette } from "../shared/presentation";
import {
  parseSuperBrowserOutput,
  superBrowserDialog,
  superBrowserEvaluate,
  superBrowserFile,
  superBrowserLogIsError,
  superBrowserLogs,
  superBrowserPerformance,
  superBrowserSelected,
  superBrowserSnapshot,
  superBrowserStateFields,
  superBrowserStorage,
  superBrowserTabs,
  superBrowserToolKind,
  superBrowserWait,
  type SuperBrowserLogView,
  type SuperBrowserOutput,
} from "../shared/super-browser";
import type { ActivityStyles } from "./activity";
import { PaseoCodeBlock, PaseoFields, Section } from "./paseo";
import { StatusPill } from "./status-pill";
import type { PluginTimelineItemProps } from "@getpaseo/plugin/client";

type Theme = PluginTimelineItemProps["theme"];
type JsonRecord = Record<string, unknown>;

export interface SuperBrowserToolDetailProps {
  toolName: string;
  input: unknown;
  output: unknown;
  running?: boolean;
  errorText?: string;
  theme: Theme;
  palette: ActivityPalette;
  styles: ActivityStyles;
}

function asRecord(value: unknown): JsonRecord | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

function stringField(record: JsonRecord | null, key: string): string | undefined {
  const value = record?.[key];
  return typeof value === "string" && value.trim() ? value : undefined;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Scalar result fields as rows, minus state/session internals that duplicate the Page section. */
function scalarFields(result: unknown): Array<[string, string]> {
  const record = asRecord(result);
  if (!record) return [];
  const hidden = /token|session|runtime|epoch|generation|userAgent|workspaceId|viewer/i;
  const rows: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(record)) {
    if (hidden.test(key)) continue;
    if (typeof value === "string" && value.trim()) rows.push([key, value.slice(0, 240)]);
    else if (typeof value === "number" && Number.isFinite(value)) rows.push([key, String(value)]);
    else if (typeof value === "boolean") rows.push([key, value ? "yes" : "no"]);
    if (rows.length >= 8) break;
  }
  return rows;
}

function PageSection({
  parsed,
  palette,
  styles,
}: {
  parsed: SuperBrowserOutput;
  palette: ActivityPalette;
  styles: ActivityStyles;
}): ReactNode {
  const fields = superBrowserStateFields(parsed.state);
  if (fields.length === 0 && !parsed.hasImage) return null;
  return (
    <Section title="Page" styles={styles}>
      <PaseoFields fields={fields} palette={palette} styles={styles} />
      {parsed.hasImage ? (
        <Text style={styles.paseoHeroSubtitle}>Frame captured — see the browser panel.</Text>
      ) : null}
    </Section>
  );
}

const LOG_ENTRIES_SHOWN = 30;

function logLine(entry: SuperBrowserLogView): string {
  if (entry.kind === "network") {
    const parts = [
      entry.method,
      entry.status !== undefined ? String(entry.status) : undefined,
      entry.durationMs !== undefined ? `${Math.round(entry.durationMs)} ms` : undefined,
      entry.fromCache ? "cache" : undefined,
      entry.pending ? "pending" : undefined,
      entry.failed,
      entry.url,
    ];
    return parts.filter(Boolean).join(" · ");
  }
  const level = entry.level ? `[${entry.level}] ` : "";
  const text = entry.text ?? entry.url ?? "";
  const at = entry.url && entry.text ? ` ${entry.url}` : "";
  return `${level}${text}${at}`;
}

function InputEventFields({
  input,
  palette,
  styles,
}: {
  input: unknown;
  palette: ActivityPalette;
  styles: ActivityStyles;
}): ReactNode {
  const event = asRecord(asRecord(input)?.event);
  if (!event) return null;
  const point = asRecord(event.point);
  const pointText =
    typeof point?.x === "number" && typeof point?.y === "number"
      ? `${Math.round(point.x)}, ${Math.round(point.y)}`
      : undefined;
  const fields: Array<[string, string]> = [];
  const kind = stringField(event, "kind");
  if (kind) fields.push(["Event", kind]);
  if (pointText) fields.push(["At", pointText]);
  const button = stringField(event, "button");
  if (button) fields.push(["Button", button]);
  if (typeof event.clickCount === "number") fields.push(["Clicks", String(event.clickCount)]);
  const deltaX = typeof event.deltaX === "number" ? event.deltaX : undefined;
  const deltaY = typeof event.deltaY === "number" ? event.deltaY : undefined;
  if (deltaX !== undefined || deltaY !== undefined)
    fields.push(["Δ", `${deltaX ?? 0}, ${deltaY ?? 0}`]);
  const key = stringField(event, "key");
  if (key) fields.push(["Key", key]);
  const text = stringField(event, "text");
  if (text) fields.push(["Typed", `${text.length} chars`]);
  if (fields.length === 0) return null;
  return (
    <Section title={t("ui.input")} styles={styles}>
      <PaseoFields fields={fields} palette={palette} styles={styles} />
    </Section>
  );
}

export function SuperBrowserToolDetail({
  toolName,
  input,
  output,
  running = false,
  errorText,
  theme,
  palette,
  styles,
}: SuperBrowserToolDetailProps): ReactNode {
  const kind = superBrowserToolKind(toolName, input);
  if (!kind) return null;
  const parsed = parseSuperBrowserOutput(output);
  const inputRecord = asRecord(input);
  // The row already draws the error line under the body; a text part repeating it is the error, not output.
  const error = errorText?.trim();
  const texts = parsed.texts.filter(
    (text) => !error || (text.trim() !== error && !error.includes(text.trim())),
  );
  const fallbackText = texts.join("\n\n").trim();

  const sections: ReactNode[] = [];
  sections.push(<PageSection key="page" parsed={parsed} palette={palette} styles={styles} />);

  if (kind === "input") {
    sections.push(<InputEventFields key="input" input={input} palette={palette} styles={styles} />);
  }

  if (kind === "tabs") {
    const tabs = superBrowserTabs(parsed);
    if (tabs.length > 0) {
      sections.push(
        <Section key="tabs" title="Tabs" styles={styles}>
          <View style={styles.paseoRows}>
            {tabs.map((tab) => (
              <View key={tab.id} style={styles.paseoRow}>
                <Text selectable style={styles.paseoValue}>
                  {tab.title ?? tab.url ?? tab.id}
                  {tab.selected ? "  ·  selected" : ""}
                </Text>
                {tab.url && tab.title ? (
                  <Text selectable style={styles.paseoHeroSubtitle}>
                    {tab.url}
                  </Text>
                ) : null}
              </View>
            ))}
          </View>
        </Section>,
      );
    }
  }

  if (kind === "snapshot") {
    const snapshot = superBrowserSnapshot(parsed);
    const fields: Array<[string, string]> = [];
    if (snapshot.nodeCount !== undefined) fields.push(["Nodes", String(snapshot.nodeCount)]);
    if (snapshot.refCount !== undefined) fields.push(["Refs", String(snapshot.refCount)]);
    if (snapshot.truncated) fields.push(["Truncated", "yes"]);
    if (fields.length > 0) {
      sections.push(
        <Section key="snapshot-meta" title="Snapshot" styles={styles}>
          <PaseoFields fields={fields} palette={palette} styles={styles} />
        </Section>,
      );
    }
    if (snapshot.text) {
      sections.push(
        <PaseoCodeBlock
          key="snapshot-text"
          code={snapshot.text}
          language="text"
          label="Accessibility tree"
          theme={theme}
          styles={styles}
        />,
      );
    }
  }

  if (kind === "logs") {
    const logs = superBrowserLogs(parsed);
    if (logs.entries.length > 0) {
      const shown = logs.entries.slice(-LOG_ENTRIES_SHOWN);
      const hidden = logs.entries.length - shown.length;
      sections.push(
        <Section key="logs" title="Log entries" styles={styles}>
          <View style={styles.paseoRows}>
            {hidden > 0 ? (
              <Text style={styles.paseoHeroSubtitle}>… {hidden} earlier entries</Text>
            ) : null}
            {shown.map((entry) => {
              const line = logLine(entry);
              if (!line) return null;
              return (
                <Text
                  selectable
                  key={entry.id !== undefined ? `log-${entry.id}` : `log-${line}`}
                  style={[
                    styles.paseoValue,
                    superBrowserLogIsError(entry) ? { color: palette.statusColors.failed } : null,
                  ]}
                >
                  {line}
                </Text>
              );
            })}
          </View>
        </Section>,
      );
    }
    const meta: Array<[string, string]> = [];
    if (logs.latestId !== undefined) meta.push(["Latest ID", String(logs.latestId)]);
    if (logs.dropped) meta.push(["Dropped", String(logs.dropped)]);
    if (logs.captureError) meta.push(["Capture error", logs.captureError]);
    if (meta.length > 0) {
      sections.push(
        <Section key="logs-meta" title={t("ui.result")} styles={styles}>
          <PaseoFields fields={meta} palette={palette} styles={styles} />
        </Section>,
      );
    }
    if (logs.entries.length === 0 && meta.length === 0) {
      sections.push(
        <Text key="logs-empty" style={styles.empty}>
          No log entries.
        </Text>,
      );
    }
  }

  if (kind === "performance") {
    const performance = superBrowserPerformance(parsed);
    if (performance.fields.length > 0) {
      sections.push(
        <Section key="perf" title="Timings" styles={styles}>
          <PaseoFields fields={performance.fields} palette={palette} styles={styles} />
        </Section>,
      );
    }
    if (performance.slowest.length > 0) {
      sections.push(
        <Section key="perf-slow" title="Slowest resources" styles={styles}>
          <View style={styles.paseoRows}>
            {performance.slowest.map((entry) => (
              <Text selectable key={`${entry.url}-${entry.durationMs}`} style={styles.paseoValue}>
                {[
                  entry.durationMs !== undefined ? `${Math.round(entry.durationMs)} ms` : undefined,
                  entry.url,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            ))}
          </View>
        </Section>,
      );
    }
  }

  if (kind === "screenshot" || kind === "har_stop" || kind === "trace_stop") {
    const file = superBrowserFile(parsed);
    const fields: Array<[string, string]> = [];
    if (file.path) fields.push(["File", file.path]);
    if (file.bytes !== undefined) fields.push(["Size", formatBytes(file.bytes)]);
    if (file.width !== undefined && file.height !== undefined) {
      fields.push(["Dimensions", `${file.width}×${file.height}`]);
    }
    if (file.scope) fields.push(["Scope", file.scope]);
    if (file.count !== undefined) fields.push(["Requests", String(file.count)]);
    if (file.truncated) fields.push(["Truncated", "yes"]);
    if (fields.length > 0) {
      sections.push(
        <Section key="file" title={t("ui.result")} styles={styles}>
          <PaseoFields fields={fields} palette={palette} styles={styles} />
        </Section>,
      );
    }
  }

  if (kind === "storage") {
    const storage = superBrowserStorage(parsed);
    const fields: Array<[string, string]> = [];
    if (storage.url) fields.push(["URL", storage.url]);
    if (storage.cookies)
      fields.push(["Cookies", `${storage.cookies.total ?? storage.cookies.names.length} entries`]);
    if (storage.localStorage) {
      fields.push([
        "Local storage",
        `${storage.localStorage.total ?? storage.localStorage.names.length} entries`,
      ]);
    }
    if (storage.sessionStorage) {
      fields.push([
        "Session storage",
        `${storage.sessionStorage.total ?? storage.sessionStorage.names.length} entries`,
      ]);
    }
    const nameLines: Array<[string, string[]]> = [];
    if (storage.cookies && storage.cookies.names.length > 0)
      nameLines.push(["Cookies", storage.cookies.names]);
    if (storage.localStorage && storage.localStorage.names.length > 0) {
      nameLines.push(["Local storage", storage.localStorage.names]);
    }
    if (storage.sessionStorage && storage.sessionStorage.names.length > 0) {
      nameLines.push(["Session storage", storage.sessionStorage.names]);
    }
    const errors = [
      storage.cookies?.error,
      storage.localStorage?.error,
      storage.sessionStorage?.error,
    ].filter((value): value is string => Boolean(value));
    if (fields.length > 0 || nameLines.length > 0 || errors.length > 0) {
      sections.push(
        <Section key="storage" title="Storage" styles={styles}>
          <PaseoFields fields={fields} palette={palette} styles={styles} />
          {nameLines.map(([label, names]) => (
            <Text key={label} selectable style={styles.paseoHeroSubtitle}>
              {label}: {names.join(", ")}
            </Text>
          ))}
          {errors.map((message) => (
            <Text key={message} selectable style={styles.paseoValue}>
              {message}
            </Text>
          ))}
          <Text style={styles.paseoHeroSubtitle}>
            Entry values are hidden — they can hold tokens.
          </Text>
        </Section>,
      );
    }
  }

  if (kind === "evaluate") {
    const expression = stringField(inputRecord, "expression");
    if (expression) {
      sections.push(
        <PaseoCodeBlock
          key="eval-input"
          code={expression}
          language="javascript"
          label={t("ui.input")}
          theme={theme}
          styles={styles}
        />,
      );
    }
    const evaluated = superBrowserEvaluate(parsed);
    if (evaluated.ok !== undefined) {
      sections.push(
        <View key="eval-status" style={styles.paseoRows}>
          <StatusPill
            value={evaluated.ok ? "Success" : "Failed"}
            palette={palette}
            styles={styles}
          />
          {evaluated.type ? (
            <PaseoFields fields={[["Type", evaluated.type]]} palette={palette} styles={styles} />
          ) : null}
        </View>,
      );
    }
    if (evaluated.text) {
      sections.push(
        <PaseoCodeBlock
          key="eval-output"
          code={evaluated.text}
          language="text"
          label={t("ui.result")}
          theme={theme}
          styles={styles}
        />,
      );
    }
  }

  if (kind === "wait_for") {
    const wait = superBrowserWait(parsed);
    if (wait.matched !== undefined || wait.waitedMs !== undefined) {
      sections.push(
        <View key="wait" style={styles.paseoRows}>
          {wait.matched !== undefined ? (
            <StatusPill
              value={wait.matched ? "Success" : "Failed"}
              palette={palette}
              styles={styles}
            />
          ) : null}
          {wait.waitedMs !== undefined ? (
            <PaseoFields
              fields={[["Waited", `${Math.round(wait.waitedMs)} ms`]]}
              palette={palette}
              styles={styles}
            />
          ) : null}
        </View>,
      );
    }
    if (wait.unmet.length > 0) {
      sections.push(
        <Section key="wait-unmet" title="Still unmet" styles={styles}>
          <View style={styles.paseoRows}>
            {wait.unmet.map((condition) => (
              <Text selectable key={condition} style={styles.paseoValue}>
                {condition}
              </Text>
            ))}
          </View>
        </Section>,
      );
    }
  }

  if (kind === "dialog") {
    const dialog = superBrowserDialog(parsed);
    const action = stringField(inputRecord, "action");
    if (dialog) {
      const fields: Array<[string, string]> = [];
      if (dialog.type) fields.push(["Type", dialog.type]);
      if (dialog.message) fields.push(["Message", dialog.message]);
      if (dialog.defaultPrompt) fields.push(["Default prompt text", dialog.defaultPrompt]);
      if (dialog.url) fields.push(["URL", dialog.url]);
      sections.push(
        <Section key="dialog" title="Dialog" styles={styles}>
          <PaseoFields fields={fields} palette={palette} styles={styles} />
        </Section>,
      );
    } else if (action === "status") {
      sections.push(
        <Text key="dialog-none" style={styles.empty}>
          No dialog open.
        </Text>,
      );
    }
    const promptText = stringField(inputRecord, "promptText");
    if (promptText) {
      sections.push(
        <PaseoFields
          key="dialog-answer"
          fields={[["Prompt answer", `${promptText.length} chars`]]}
          palette={palette}
          styles={styles}
        />,
      );
    }
  }

  if (kind === "select_ref") {
    const selected = superBrowserSelected(parsed);
    if (selected.length > 0) {
      sections.push(
        <PaseoFields
          key="selected"
          fields={[["Selected", selected.map((value) => `"${value}"`).join(", ")]]}
          palette={palette}
          styles={styles}
        />,
      );
    }
  }

  const rendered = sections.filter(Boolean);
  if (rendered.length === 0) {
    if (fallbackText) {
      return (
        <PaseoCodeBlock
          code={fallbackText}
          language="text"
          label={t("ui.result")}
          theme={theme}
          styles={styles}
        />
      );
    }
    if (running) return <Text style={styles.empty}>{t("ui.waitingForOutput")}</Text>;
    const fields = scalarFields(parsed.result);
    if (fields.length > 0) {
      return (
        <Section title={t("ui.result")} styles={styles}>
          <PaseoFields fields={fields} palette={palette} styles={styles} />
        </Section>
      );
    }
    return <Text style={styles.empty}>{t("ui.noTextReturned")}</Text>;
  }

  return (
    <View style={styles.paseoStack}>
      {rendered}
      {fallbackText && kind !== "snapshot" && kind !== "evaluate" ? (
        <PaseoCodeBlock
          code={fallbackText}
          language="text"
          label={t("ui.result")}
          theme={theme}
          styles={styles}
        />
      ) : null}
    </View>
  );
}
