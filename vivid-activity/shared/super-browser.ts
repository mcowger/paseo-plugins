/**
 * Super Browser MCP tools (`super_browser_*`, exposed by the super-browser plugin's MCP adapter):
 * which tool a timeline row is, its header label/icon/summary, and how its result is read back.
 * The MCP adapter returns most results as one JSON text part (`{ result, state }` wrappers,
 * a bare browser state, or the inspect payload alone), capture adds an image part, and snapshot a
 * second text part holding the accessibility tree. Parsing stays defensive: providers differ in
 * how much of that envelope survives into `detail.output`.
 */
export type SuperBrowserToolKind =
  | "status"
  | "capture"
  | "tabs"
  | "tab_open"
  | "tab_select"
  | "tab_close"
  | "acquire_control"
  | "release_control"
  | "control"
  | "navigate"
  | "input"
  | "viewport"
  | "snapshot"
  | "logs"
  | "har_start"
  | "har_stop"
  | "trace_start"
  | "trace_stop"
  | "record"
  | "click_ref"
  | "fill_ref"
  | "hover_ref"
  | "select_ref"
  | "press_key"
  | "scroll"
  | "wait_for"
  | "dialog"
  | "screenshot"
  | "performance"
  | "storage"
  | "evaluate";

type JsonRecord = Record<string, unknown>;

const LABELS: Readonly<Record<SuperBrowserToolKind, string>> = {
  status: "Browser Status",
  capture: "Browser Capture",
  tabs: "Browser Tabs",
  tab_open: "Open Tab",
  tab_select: "Select Tab",
  tab_close: "Close Tab",
  acquire_control: "Acquire Control",
  release_control: "Release Control",
  control: "Browser Control",
  navigate: "Navigate",
  input: "Browser Input",
  viewport: "Viewport",
  snapshot: "Page Snapshot",
  logs: "Page Logs",
  har_start: "Start HAR",
  har_stop: "Stop HAR",
  trace_start: "Start Trace",
  trace_stop: "Stop Trace",
  record: "Record",
  click_ref: "Click",
  fill_ref: "Fill",
  hover_ref: "Hover",
  select_ref: "Select",
  press_key: "Press Key",
  scroll: "Scroll",
  wait_for: "Wait",
  dialog: "Dialog",
  screenshot: "Screenshot",
  performance: "Performance",
  storage: "Storage",
  evaluate: "Evaluate",
};

const ICONS: Readonly<Record<SuperBrowserToolKind, string>> = {
  status: "Activity",
  capture: "Camera",
  tabs: "Layers",
  tab_open: "Plus",
  tab_select: "Check",
  tab_close: "X",
  acquire_control: "Lock",
  release_control: "LockOpen",
  control: "Lock",
  navigate: "Compass",
  input: "MousePointer2",
  viewport: "Monitor",
  snapshot: "ListTree",
  logs: "ScrollText",
  har_start: "CircleDot",
  har_stop: "FileJson",
  trace_start: "CircleDot",
  trace_stop: "FileJson",
  record: "CircleDot",
  click_ref: "MousePointerClick",
  fill_ref: "Pencil",
  hover_ref: "Hand",
  select_ref: "ListChecks",
  press_key: "Keyboard",
  scroll: "ArrowUpDown",
  wait_for: "Hourglass",
  dialog: "TriangleAlert",
  screenshot: "Image",
  performance: "Gauge",
  storage: "Cookie",
  evaluate: "CodeXml",
};

/** Read-only inspection reads as search (web look); anything that drives the page reads as agent. */
const READ_KINDS: ReadonlySet<SuperBrowserToolKind> = new Set([
  "status",
  "capture",
  "tabs",
  "snapshot",
  "logs",
  "screenshot",
  "performance",
  "storage",
  "dialog",
  "wait_for",
]);

export function superBrowserToolLabel(kind: SuperBrowserToolKind): string {
  return LABELS[kind];
}

export function superBrowserToolIcon(kind: SuperBrowserToolKind): string {
  return ICONS[kind];
}

export function superBrowserToolCategory(kind: SuperBrowserToolKind): "search" | "agent" {
  return READ_KINDS.has(kind) ? "search" : "agent";
}

const KINDS: readonly SuperBrowserToolKind[] = [
  "status",
  "capture",
  "tabs",
  "tab_open",
  "tab_select",
  "tab_close",
  "acquire_control",
  "release_control",
  "control",
  "navigate",
  "input",
  "viewport",
  "snapshot",
  "logs",
  "har_start",
  "har_stop",
  "trace_start",
  "trace_stop",
  "record",
  "click_ref",
  "fill_ref",
  "hover_ref",
  "select_ref",
  "press_key",
  "scroll",
  "wait_for",
  "dialog",
  "screenshot",
  "performance",
  "storage",
  "evaluate",
];

/**
 * The leaf after `super_browser_`, tolerant of provider spellings: `super_browser_navigate`,
 * `mcp_super-browser_super_browser_navigate`, `mcp__super-browser__super_browser_navigate`, or a
 * Code Mode path like `super_browser.navigate`. Merged tools resolve their mode/action from the
 * call input when it is known.
 */
export function superBrowserToolKind(
  name: string,
  input?: unknown,
): SuperBrowserToolKind | null {
  const normalized = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const marker = "super_browser_";
  // The server name contains the marker too (`mcp_super-browser_<tool>`), so try each occurrence.
  for (
    let at = normalized.indexOf(marker);
    at >= 0;
    at = normalized.indexOf(marker, at + marker.length)
  ) {
    const leaf = normalized.slice(at + marker.length);
    if (leaf === "capture") return captureKind(input);
    if (leaf === "tabs") return tabsKind(input);
    if (leaf === "control") return controlKind(input);
    if (leaf === "record") return recordKind(input);
    if ((KINDS as readonly string[]).includes(leaf)) return leaf as SuperBrowserToolKind;
  }
  return null;
}

function captureKind(input: unknown): SuperBrowserToolKind {
  const mode = fieldString(asRecord(input), "mode");
  if (mode === "state") return "status";
  if (mode === "file") return "screenshot";
  return "capture";
}

function tabsKind(input: unknown): SuperBrowserToolKind {
  const action = fieldString(asRecord(input), "action");
  if (action === "open") return "tab_open";
  if (action === "select") return "tab_select";
  if (action === "close") return "tab_close";
  return "tabs";
}

function controlKind(input: unknown): SuperBrowserToolKind {
  const action = fieldString(asRecord(input), "action");
  if (action === "acquire") return "acquire_control";
  if (action === "release") return "release_control";
  return "control";
}

function recordKind(input: unknown): SuperBrowserToolKind {
  const record = asRecord(input);
  const kind = fieldString(record, "kind");
  const action = fieldString(record, "action");
  if (!kind && !action) return "record";
  if (kind === "trace") return action === "stop" ? "trace_stop" : "trace_start";
  return action === "stop" ? "har_stop" : "har_start";
}

function asRecord(value: unknown): JsonRecord | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function fieldString(record: JsonRecord | null, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = stringValue(record?.[key]);
    if (value) return value;
  }
  return undefined;
}

function fieldNumber(record: JsonRecord | null, ...keys: string[]): number | undefined {
  for (const key of keys) {
    const value = record?.[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return undefined;
}

function compactText(value: string, maxLength = 180): string | undefined {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (!normalized) return undefined;
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength - 1)}…` : normalized;
}

/** One-line header summary from the tool input alone. Typed/selected text is summarized, never quoted. */
export function superBrowserToolSummary(
  kind: SuperBrowserToolKind,
  input: unknown,
): string | undefined {
  const record = asRecord(input);
  switch (kind) {
    case "navigate": {
      const nested = asRecord(record?.action);
      const url = fieldString(nested, "url") ?? fieldString(record, "url");
      if (url) return compactText(url, 160);
      const verb =
        fieldString(nested, "kind") ??
        (typeof record?.action === "string" ? record.action : undefined);
      return verb ? verb[0].toUpperCase() + verb.slice(1) : undefined;
    }
    case "capture":
      return fieldString(record, "quality");
    case "tab_select":
      return fieldString(record, "tabId");
    case "viewport": {
      const width = fieldNumber(record, "width");
      const height = fieldNumber(record, "height");
      return width !== undefined && height !== undefined ? `${width}×${height}` : undefined;
    }
    case "snapshot": {
      const parts: string[] = [];
      const ref = fieldString(record, "ref");
      if (ref) parts.push(ref);
      if (record?.interactiveOnly === true) parts.push("interactive only");
      const maxChars = fieldNumber(record, "maxChars");
      if (maxChars !== undefined) parts.push(`≤ ${maxChars} chars`);
      return parts.length > 0 ? parts.join(" · ") : undefined;
    }
    case "logs": {
      const parts: string[] = [];
      const logKind = fieldString(record, "kind");
      if (logKind && logKind !== "all") parts.push(logKind);
      const urlContains = fieldString(record, "urlContains");
      if (urlContains) parts.push(compactText(urlContains, 80) ?? urlContains);
      const requestId = fieldString(record, "requestId");
      if (requestId) parts.push(requestId);
      return parts.length > 0 ? parts.join(" · ") : undefined;
    }
    case "click_ref":
    case "hover_ref":
      return fieldString(record, "ref");
    case "fill_ref": {
      const ref = fieldString(record, "ref");
      const text = stringValue(record?.text);
      const parts: string[] = [];
      if (ref) parts.push(ref);
      if (text) parts.push(`${text.length} chars`);
      if (record?.submit === true) parts.push("Enter ↵");
      return parts.length > 0 ? parts.join(" · ") : undefined;
    }
    case "select_ref": {
      const ref = fieldString(record, "ref");
      const values = Array.isArray(record?.values)
        ? record.values.flatMap((value) => (typeof value === "string" ? [value] : []))
        : [];
      const shown = values.slice(0, 3).join(", ");
      const more = values.length > 3 ? ` +${values.length - 3}` : "";
      return (
        [ref, shown ? `"${shown}"${more}` : undefined].filter(Boolean).join(" · ") || undefined
      );
    }
    case "press_key":
      return fieldString(record, "key");
    case "scroll": {
      const ref = fieldString(record, "ref");
      const deltaY = fieldNumber(record, "deltaY");
      const deltaX = fieldNumber(record, "deltaX");
      const movement =
        deltaY !== undefined || deltaX !== undefined
          ? `Δ ${deltaX ?? 0}, ${deltaY ?? 0}`
          : undefined;
      return [ref, movement].filter(Boolean).join(" · ") || undefined;
    }
    case "input":
      return superBrowserInputSummary(record);
    case "wait_for": {
      const parts: string[] = [];
      const text = fieldString(record, "text");
      if (text) parts.push(`text “${compactText(text, 60) ?? text}”`);
      const textGone = fieldString(record, "textGone");
      if (textGone) parts.push(`text gone “${compactText(textGone, 60) ?? textGone}”`);
      const urlContains = fieldString(record, "urlContains");
      if (urlContains) parts.push(`url “${compactText(urlContains, 60) ?? urlContains}”`);
      if (record?.networkIdle === true) parts.push("network idle");
      return parts.length > 0 ? parts.join(" · ") : undefined;
    }
    case "dialog": {
      const action = fieldString(record, "action");
      return action ? action[0].toUpperCase() + action.slice(1) : undefined;
    }
    case "screenshot": {
      const ref = fieldString(record, "ref");
      if (ref) return ref;
      if (record?.fullPage === true) return "full page";
      return fieldString(record, "name");
    }
    case "har_stop":
    case "trace_stop":
      return fieldString(record, "name");
    case "control":
    case "record": {
      const kind = fieldString(record, "kind");
      const action = fieldString(record, "action");
      return [kind, action].filter(Boolean).join(" · ") || undefined;
    }
    case "storage":
      return fieldString(record, "area");
    case "evaluate": {
      const expression = stringValue(record?.expression);
      if (!expression) return undefined;
      return compactText(expression.split("\n").find((line) => line.trim()) ?? expression, 140);
    }
    default:
      return undefined;
  }
}

function superBrowserInputSummary(record: JsonRecord | null): string | undefined {
  const event = asRecord(record?.event);
  const kind = fieldString(event, "kind");
  if (!kind) return undefined;
  switch (kind) {
    case "click":
    case "move": {
      const point = asRecord(event?.point);
      const x = fieldNumber(point, "x");
      const y = fieldNumber(point, "y");
      return x !== undefined && y !== undefined
        ? `${kind} ${Math.round(x)}, ${Math.round(y)}`
        : kind;
    }
    case "drag":
      return "drag";
    case "scroll": {
      const deltaY = fieldNumber(event, "deltaY");
      const deltaX = fieldNumber(event, "deltaX");
      return deltaY !== undefined || deltaX !== undefined
        ? `scroll Δ ${deltaX ?? 0}, ${deltaY ?? 0}`
        : "scroll";
    }
    case "type": {
      const text = stringValue(event?.text);
      return text ? `type ${text.length} chars` : "type";
    }
    case "key": {
      const key = fieldString(event, "key");
      return key ? `key ${key}` : "key";
    }
    default:
      return kind;
  }
}

export interface SuperBrowserOutput {
  /** The browser state embedded in the result, when present (tokens and user agent excluded by readers). */
  state: JsonRecord | null;
  /** The operation payload: `result` unwrapped, else the parsed top-level value. */
  result: unknown;
  /** Plain (non-JSON) text parts, in order — snapshot trees, evaluate output, error prose. */
  texts: string[];
  hasImage: boolean;
}

function isBrowserState(record: JsonRecord): boolean {
  return (
    typeof record.url === "string" &&
    (asRecord(record.viewport) !== null ||
      typeof record.sessionId === "string" ||
      typeof record.title === "string")
  );
}

function findState(value: unknown, depth: number): JsonRecord | null {
  if (depth < 0) return null;
  const record = asRecord(value);
  if (!record) return null;
  if (isBrowserState(record)) return record;
  return findState(record.state, depth - 1) ?? findState(record.result, depth - 1);
}

function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Unwraps an MCP tool result into state / payload / text parts. Handles the shapes providers hand
 * vivid: the MCP envelope (`content[]`, `structuredContent`), a bare JSON string, an already-parsed
 * object, and Pi-style `{ text }` parts. Image parts are flagged, never kept as base64.
 */
export function parseSuperBrowserOutput(output: unknown): SuperBrowserOutput {
  const texts: string[] = [];
  let hasImage = false;
  let result: unknown = null;
  let hasResult = false;
  let state: JsonRecord | null = null;

  const visit = (value: unknown, depth: number): void => {
    if (depth < 0) return;
    if (typeof value === "string") {
      const parsed = tryParseJson(value);
      if (parsed === undefined) {
        if (value.trim()) texts.push(value);
        return;
      }
      visit(parsed, depth - 1);
      return;
    }
    const record = asRecord(value);
    if (!record) {
      if (Array.isArray(value))
        value.forEach((part) => {
          visit(part, depth - 1);
        });
      return;
    }
    if (record.type === "image") {
      hasImage = true;
      return;
    }
    if (record.structuredContent !== undefined) {
      visit(record.structuredContent, depth - 1);
      return;
    }
    if (Array.isArray(record.content)) {
      record.content.forEach((part) => {
        visit(part, depth - 1);
      });
      return;
    }
    if (record.type === "text" && typeof record.text === "string") {
      // An MCP text part is transport, never the payload itself: unwrap its JSON or keep the prose.
      const parsedText = tryParseJson(record.text);
      if (parsedText === undefined) {
        if (record.text.trim()) texts.push(record.text);
      } else {
        visit(parsedText, depth - 1);
      }
      return;
    }
    if (!hasResult && record.result !== undefined) {
      result = record.result;
      hasResult = true;
    }
    state ??= findState(record, 2);
    if (!hasResult) {
      result = record;
      hasResult = true;
    }
  };

  visit(output, 4);
  state ??= findState(result, 2);
  if (hasResult && asRecord(result) && "state" in (result as JsonRecord) && state) {
    // `{ state, result }` envelope: the payload is the inner result, not the envelope.
    const inner = (result as JsonRecord).result;
    if (inner !== undefined) result = inner;
  }
  return { state, result, texts, hasImage };
}

/** Fields worth a row under "Page": identity of the page, not session tokens or the UA string. */
export function superBrowserStateFields(state: JsonRecord | null): Array<[string, string]> {
  if (!state) return [];
  const rows: Array<[string, string]> = [];
  const title = fieldString(state, "title");
  if (title) rows.push(["Title", title]);
  const url = fieldString(state, "url");
  if (url) rows.push(["URL", url]);
  const viewport = asRecord(state.viewport);
  const width = fieldNumber(viewport, "width");
  const height = fieldNumber(viewport, "height");
  if (width !== undefined && height !== undefined) rows.push(["Viewport", `${width}×${height}`]);
  const controller = fieldString(state, "controller");
  if (controller && controller !== "none") {
    const label = fieldString(state, "controllerLabel");
    rows.push(["Control", label ? `${controller} · ${label}` : controller]);
  }
  const viewers = fieldNumber(state, "viewerCount");
  if (viewers !== undefined && viewers > 0) rows.push(["Viewers", String(viewers)]);
  const notice = fieldString(state, "notice");
  if (notice) rows.push(["Notice", notice]);
  const error = fieldString(state, "error");
  if (error) rows.push(["Browser error", error]);
  return rows;
}

export interface SuperBrowserTabView {
  id: string;
  title?: string;
  url?: string;
  viewerCount?: number;
  controllerLabel?: string;
  selected: boolean;
}

export function superBrowserTabs(parsed: SuperBrowserOutput): SuperBrowserTabView[] {
  const result = asRecord(parsed.result);
  const tabs = Array.isArray(result?.tabs) ? result.tabs : [];
  const selectedId =
    fieldString(result, "selectedTabId", "tabId") ?? fieldString(parsed.state, "tabId");
  return tabs.flatMap((tab) => {
    const record = asRecord(tab);
    const id = fieldString(record, "id", "tabId");
    if (!id) return [];
    return [
      {
        id,
        title: fieldString(record, "title"),
        url: fieldString(record, "url"),
        viewerCount: fieldNumber(record, "viewerCount"),
        controllerLabel: fieldString(record, "controllerLabel"),
        selected: id === selectedId,
      },
    ];
  });
}

export interface SuperBrowserLogView {
  id?: number;
  kind?: string;
  level?: string;
  text?: string;
  url?: string;
  method?: string;
  status?: number;
  durationMs?: number;
  failed?: string;
  pending?: boolean;
  fromCache?: boolean;
}

export function superBrowserLogs(parsed: SuperBrowserOutput): {
  entries: SuperBrowserLogView[];
  latestId?: number;
  dropped?: number;
  captureError?: string;
} {
  const result = asRecord(parsed.result);
  const entries = Array.isArray(result?.entries) ? result.entries : [];
  return {
    entries: entries.flatMap((entry) => {
      const record = asRecord(entry);
      if (!record) return [];
      return [
        {
          id: fieldNumber(record, "id"),
          kind: fieldString(record, "kind"),
          level: fieldString(record, "level"),
          text: fieldString(record, "text"),
          url: fieldString(record, "url"),
          method: fieldString(record, "method"),
          status: fieldNumber(record, "status"),
          durationMs: fieldNumber(record, "durationMs"),
          failed: fieldString(record, "failed"),
          pending: record.pending === true,
          fromCache: record.fromCache === true,
        },
      ];
    }),
    latestId: fieldNumber(result, "latestId"),
    dropped: fieldNumber(result, "dropped"),
    captureError: fieldString(result, "captureError"),
  };
}

/** True when an entry is a failure worth flagging (mirrors the super-browser errors filter). */
export function superBrowserLogIsError(entry: SuperBrowserLogView): boolean {
  if (entry.kind === "exception") return true;
  if (entry.kind === "network") return Boolean(entry.failed) || (entry.status ?? 0) >= 400;
  return entry.level === "error" || entry.level === "assert";
}

export interface SuperBrowserSnapshotView {
  text?: string;
  nodeCount?: number;
  refCount?: number;
  truncated?: boolean;
}

export function superBrowserSnapshot(parsed: SuperBrowserOutput): SuperBrowserSnapshotView {
  const result = asRecord(parsed.result);
  const text =
    fieldString(result, "text") ?? parsed.texts.find((part) => !part.trim().startsWith("{"));
  return {
    text,
    nodeCount: fieldNumber(result, "nodeCount"),
    refCount: fieldNumber(result, "refCount"),
    truncated: result?.truncated === true,
  };
}

export interface SuperBrowserFileView {
  path?: string;
  bytes?: number;
  width?: number;
  height?: number;
  scope?: string;
  count?: number;
  truncated?: boolean;
}

/** Screenshot / HAR / trace file results: path plus the size/count facts worth a row. */
export function superBrowserFile(parsed: SuperBrowserOutput): SuperBrowserFileView {
  const result = asRecord(parsed.result);
  return {
    path: fieldString(result, "path", "file", "filePath"),
    bytes: fieldNumber(result, "bytes", "size", "sizeBytes"),
    width: fieldNumber(result, "width"),
    height: fieldNumber(result, "height"),
    scope: fieldString(result, "scope"),
    count: fieldNumber(result, "requests", "entries", "entryCount", "requestCount"),
    truncated: result?.truncated === true,
  };
}

export interface SuperBrowserDialogView {
  type?: string;
  message?: string;
  defaultPrompt?: string;
  url?: string;
}

/** `null` (or an explicit `dialog: null`) means no dialog is open. */
export function superBrowserDialog(parsed: SuperBrowserOutput): SuperBrowserDialogView | null {
  const result = asRecord(parsed.result);
  const dialog = asRecord(result?.dialog ?? parsed.result);
  if (!dialog) return null;
  const view: SuperBrowserDialogView = {
    type: fieldString(dialog, "type"),
    message: fieldString(dialog, "message"),
    defaultPrompt: fieldString(dialog, "defaultPrompt"),
    url: fieldString(dialog, "url"),
  };
  return view.type || view.message ? view : null;
}

export interface SuperBrowserWaitView {
  matched?: boolean;
  waitedMs?: number;
  unmet: string[];
}

export function superBrowserWait(parsed: SuperBrowserOutput): SuperBrowserWaitView {
  const result = asRecord(parsed.result);
  const unmet = Array.isArray(result?.unmet)
    ? result.unmet.flatMap((value) => (typeof value === "string" ? [value] : []))
    : [];
  return {
    matched: result?.matched === true ? true : result?.matched === false ? false : undefined,
    waitedMs: fieldNumber(result, "waitedMs"),
    unmet,
  };
}

export interface SuperBrowserPerformanceView {
  fields: Array<[string, string]>;
  slowest: Array<{ url?: string; durationMs?: number; status?: number }>;
}

export function superBrowserPerformance(parsed: SuperBrowserOutput): SuperBrowserPerformanceView {
  const result = asRecord(parsed.result);
  const vitals = asRecord(result?.vitals) ?? result;
  const navigation = asRecord(vitals?.navigation);
  const paint = asRecord(vitals?.paintMs);
  const lcp = asRecord(vitals?.largestContentfulPaint);
  const resources = asRecord(vitals?.resources);
  const fields: Array<[string, string]> = [];
  const millis = (value: number | undefined) =>
    value === undefined ? undefined : `${Math.round(value)} ms`;
  const ttfb = millis(fieldNumber(navigation, "ttfbMs"));
  if (ttfb) fields.push(["TTFB", ttfb]);
  const domContentLoaded = millis(fieldNumber(navigation, "domContentLoadedMs"));
  if (domContentLoaded) fields.push(["DOM loaded", domContentLoaded]);
  const load = millis(fieldNumber(navigation, "loadMs"));
  if (load) fields.push(["Load", load]);
  const firstPaint = millis(fieldNumber(paint, "first-paint"));
  if (firstPaint) fields.push(["First paint", firstPaint]);
  const fcp = millis(fieldNumber(paint, "first-contentful-paint"));
  if (fcp) fields.push(["First contentful paint", fcp]);
  const lcpMs = millis(fieldNumber(lcp, "startMs"));
  if (lcpMs) fields.push(["Largest contentful paint", lcpMs]);
  const cls = fieldNumber(vitals, "cumulativeLayoutShift");
  if (cls !== undefined) fields.push(["Layout shift (CLS)", String(Math.round(cls * 1000) / 1000)]);
  const resourceCount = fieldNumber(resources, "count");
  if (resourceCount !== undefined) fields.push(["Resources", String(resourceCount)]);
  const slowest = Array.isArray(resources?.slowest) ? resources.slowest : [];
  return {
    fields,
    slowest: slowest.flatMap((entry) => {
      const record = asRecord(entry);
      if (!record) return [];
      return [
        {
          url: fieldString(record, "url"),
          durationMs: fieldNumber(record, "durationMs"),
          status: fieldNumber(record, "status"),
        },
      ];
    }),
  };
}

export interface SuperBrowserStorageAreaView {
  total?: number;
  /** Entry names only — values are never carried into the timeline (they hold tokens). */
  names: string[];
  error?: string;
}

export interface SuperBrowserStorageView {
  url?: string;
  cookies?: SuperBrowserStorageAreaView;
  localStorage?: SuperBrowserStorageAreaView;
  sessionStorage?: SuperBrowserStorageAreaView;
}

const STORAGE_NAMES_SHOWN = 12;

function storageArea(value: unknown): SuperBrowserStorageAreaView | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  const entries = record.entries;
  let names: string[] = [];
  if (Array.isArray(entries)) {
    names = entries.flatMap((entry) => {
      if (typeof entry === "string") return [entry];
      const item = asRecord(entry);
      const name = fieldString(item, "name", "key");
      return name ? [name] : [];
    });
  } else {
    // Web storage entries arrive as a key → value map; only the keys survive here.
    names = Object.keys(asRecord(entries) ?? {});
  }
  return {
    total: fieldNumber(record, "total") ?? entriesCount(entries),
    names: names.slice(0, STORAGE_NAMES_SHOWN),
    error: fieldString(record, "error"),
  };
}

function entriesCount(entries: unknown): number | undefined {
  if (Array.isArray(entries)) return entries.length;
  const record = asRecord(entries);
  return record ? Object.keys(record).length : undefined;
}

export function superBrowserStorage(parsed: SuperBrowserOutput): SuperBrowserStorageView {
  const result = asRecord(parsed.result);
  return {
    url: fieldString(result, "url"),
    cookies: storageArea(result?.cookies),
    localStorage: storageArea(result?.localStorage),
    sessionStorage: storageArea(result?.sessionStorage),
  };
}

export interface SuperBrowserEvaluateView {
  ok?: boolean;
  type?: string;
  text?: string;
  truncated?: boolean;
}

export function superBrowserEvaluate(parsed: SuperBrowserOutput): SuperBrowserEvaluateView {
  const result = asRecord(parsed.result);
  return {
    ok: result?.ok === true ? true : result?.ok === false ? false : undefined,
    type: fieldString(result, "type"),
    text: fieldString(result, "text") ?? parsed.texts.join("\n\n") ?? undefined,
    truncated: result?.truncated === true,
  };
}

/** Selected values echoed by a select-ref result. */
export function superBrowserSelected(parsed: SuperBrowserOutput): string[] {
  const result = asRecord(parsed.result);
  const selected = result?.selected;
  return Array.isArray(selected)
    ? selected.flatMap((value) => (typeof value === "string" ? [value] : []))
    : [];
}
