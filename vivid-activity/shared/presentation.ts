import { joinList } from "./i18n";
import { t } from "./text";
import type { JsonValue, ToolCallDetail, ToolCallTimelineItem } from "@getpaseo/protocol/agent-types";
import { getPaseoToolLeafName } from "@getpaseo/protocol/tool-name-normalization";
import type { ExpansionTarget, PaletteMode } from "./settings";
import { shouldAttemptImageLoad } from "./read-image";
import { piSubagentOperation, piSubagentPresentation } from "./pi-subagents";
import { ompBashWait } from "./omp-bash-wait";
import {
  extractCodeModeCode,
  isCodeModeTool,
  parseCodeModeCalls,
  parseCodeModeCatalog,
} from "./codemode";
import { exaToolIcon, exaToolKind, exaToolLabel, exaToolSummary } from "./exa";
import { splitAtLine, trimSpacesBeforeLineBreaks, trimTrailingSlashes } from "./text-scan";
import {
  githubToolIcon,
  githubToolKind,
  githubToolLabel,
  githubToolSummary,
} from "./github";
import {
  superBrowserToolCategory,
  superBrowserToolIcon,
  superBrowserToolKind,
  superBrowserToolLabel,
  superBrowserToolSummary,
} from "./super-browser";

export const TOOL_CATEGORIES = [
  "shell",
  "file",
  "search",
  "agent",
  "plan",
  "communication",
  "unknown",
] as const;
export type ToolCategory = (typeof TOOL_CATEGORIES)[number];
type ActivityCategory = ToolCategory | "reasoning";

export interface DiffStats {
  additions: number;
  deletions: number;
}

export interface DiffLine {
  kind: "add" | "remove" | "context" | "meta";
  text: string;
}

export interface ToolCallPresentation {
  category: ToolCategory;
  icon: string;
  /** Stable provider label token, localized by vivid-model.zh() when rendered. */
  label: string;
  summary?: string;
  filePath?: string;
  fileIcon?: string;
  language?: string;
  diffStats?: DiffStats;
}

export interface SubAgentActionPresentation {
  icon: string;
  label: string;
  summaryIcon?: string;
}

export interface SubAgentAction {
  index: number;
  toolName: string;
  summary?: string;
}

export interface ActivityThemeColors {
  surface0: string;
  surface1: string;
  surface2: string;
  border: string;
  foreground: string;
  foregroundMuted: string;
  accent: string;
  accentForeground: string;
  statusSuccess: string;
  statusWarning: string;
  statusDanger: string;
}

export interface ActivityPalette {
  mode: PaletteMode;
  categoryColors: Record<ActivityCategory, string>;
  categoryBackgrounds: Record<ActivityCategory, string>;
  statusColors: {
    running: string;
    completed: string;
    failed: string;
    canceled: string;
  };
  statusBackgrounds: {
    running: string;
    completed: string;
    failed: string;
    canceled: string;
  };
  borderWidth: number;
}

const EXTENSION_LANGUAGE: Record<string, string> = {
  c: "c",
  cc: "cpp",
  cpp: "cpp",
  cs: "csharp",
  css: "css",
  go: "go",
  h: "c",
  hpp: "cpp",
  html: "html",
  htm: "html",
  java: "java",
  js: "javascript",
  json: "json",
  jsonc: "json",
  jsx: "javascript",
  less: "css",
  md: "markdown",
  mdx: "markdown",
  mjs: "javascript",
  mts: "typescript",
  py: "python",
  pyw: "python",
  rs: "rust",
  sass: "css",
  scss: "css",
  sh: "bash",
  sql: "sql",
  ts: "typescript",
  tsx: "typescript",
  vue: "html",
  wasm: "wasm",
  xml: "xml",
  yaml: "yaml",
  yml: "yaml",
  zsh: "bash",
};

const FILE_ICON_BY_EXTENSION: Record<string, string> = {
  c: "FileCode2",
  cc: "FileCode2",
  cpp: "FileCode2",
  cs: "FileCode2",
  css: "FileType",
  go: "FileCode2",
  h: "FileCode2",
  hpp: "FileCode2",
  html: "FileCode2",
  java: "FileCode2",
  js: "FileCode2",
  json: "FileJson",
  jsonc: "FileJson",
  jsx: "FileCode2",
  less: "FileType",
  md: "FileText",
  mdx: "FileText",
  mjs: "FileCode2",
  mts: "FileCode2",
  py: "FileCode2",
  pyw: "FileCode2",
  rs: "FileCode2",
  sass: "FileType",
  scss: "FileType",
  sh: "FileTerminal",
  sql: "FileCode2",
  ts: "FileCode2",
  tsx: "FileCode2",
  vue: "FileCode2",
  wasm: "FileCog",
  xml: "FileCode2",
  yaml: "FileCog",
  yml: "FileCog",
  zsh: "FileTerminal",
};

const FILE_ICON_BY_NAME: Record<string, string> = {
  ".env": "FileKey2",
  ".gitignore": "FileCog",
  dockerfile: "FileCog",
  "package-lock.json": "FileJson",
  "package.json": "FileJson",
  "pnpm-lock.yaml": "FileCog",
  "yarn.lock": "FileKey2",
};

const TOOL_ICON_NAMES: Record<string, string> = {
  bot: "Bot",
  brain: "Brain",
  eye: "Eye",
  mic_vocal: "MicVocal",
  pencil: "Pencil",
  paseo: "Sparkles",
  search: "Search",
  sparkles: "Sparkles",
  square_terminal: "SquareTerminal",
  wrench: "Wrench",
};

export function compactText(value: string, maxLength = 180): string | undefined {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (!normalized) return undefined;
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength - 1)}…` : normalized;
}

/** Card header summaries render on one line; roughly what fits before truncation. */
const HEADER_SUMMARY_FIT = 60;

function normalizeSpace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/**
 * Returns `value` unless the card header summary already shows it whole.
 * Expanded bodies use this so they only repeat header text when the one-line
 * header truncates it (long or multi-line values).
 */
export function notInHeader<T extends string | number | boolean>(value: T | undefined, headerSummary: string | undefined): T | undefined {
  if (value === undefined || value === null || !headerSummary) return value ?? undefined;
  const text = normalizeSpace(String(value));
  if (!text) return value;
  const shown = normalizeSpace(headerSummary);
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (!new RegExp(`(^|[^\\w])${escaped}($|[^\\w])`, "i").test(shown)) return value;
  const multiline = typeof value === "string" && value.trim().includes("\n");
  return multiline || shown.length > HEADER_SUMMARY_FIT ? value : undefined;
}

/**
 * Drops a leading line the card header already shows (header summaries are
 * often the first line of a tool's text result) and returns what's left.
 */
export function textAfterHeader(text: string | undefined, headerSummary: string | undefined): string | undefined {
  const trimmed = text?.trim();
  if (!trimmed) return undefined;
  if (!headerSummary) return trimmed;
  const lines = trimmed.split("\n");
  const firstIndex = lines.findIndex((line) => line.trim());
  const first = lines[firstIndex] ?? "";
  const shown = normalizeSpace(headerSummary);
  if (normalizeSpace(first) !== shown || shown.length > HEADER_SUMMARY_FIT) return trimmed;
  const rest = lines.slice(firstIndex + 1).join("\n").trim();
  return rest || undefined;
}

function fileName(filePath: string): string {
  return filePath.split(/[\\/]/).at(-1)?.toLowerCase() ?? filePath.toLowerCase();
}

export function extensionFromPath(filePath: string | undefined): string | null {
  if (!filePath) return null;
  const name = fileName(filePath);
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return null;
  return name.slice(dot + 1);
}

export function languageForFilePath(filePath: string | undefined): string | undefined {
  const extension = extensionFromPath(filePath);
  return extension ? EXTENSION_LANGUAGE[extension] : undefined;
}

export function fileIconForPath(filePath: string | undefined): string {
  if (!filePath) return "File";
  if (/[/\\]$/.test(filePath.trim())) return "Folder";
  const name = fileName(filePath);
  const byName = FILE_ICON_BY_NAME[name];
  if (byName) return byName;
  const extension = extensionFromPath(filePath);
  return (extension && FILE_ICON_BY_EXTENSION[extension]) || "File";
}

/**
 * Strip a workspace root prefix for compact header display. Returns the path
 * unchanged when it is already relative, outside the root, or no root applies.
 */
export function relativeToRoot(filePath: string, root: string | undefined): string {
  if (!filePath || !root) return filePath;
  // 本地补丁（codex-vivid-F1）：线性去掉结尾斜杠（shared/text-scan.ts），`/\/+$/` 遇到一长串斜杠会平方级回溯。
  const normalizedRoot = trimTrailingSlashes(root);
  if (!normalizedRoot) return filePath;
  if (normalizedRoot === "/") return filePath.startsWith("/") ? filePath.slice(1) || filePath : filePath;
  if (filePath === normalizedRoot) return filePath.split("/").pop() ?? filePath;
  if (filePath.startsWith(`${normalizedRoot}/`)) return filePath.slice(normalizedRoot.length + 1);
  return filePath;
}

export interface FileDisplay {
  dir?: string;
  base: string;
}

/** Split a display path into a muted directory and a bold filename. */
export function splitFileDisplay(path: string): FileDisplay {
  const slash = path.lastIndexOf("/");
  if (slash < 0) return { base: path };
  const dir = path.slice(0, slash);
  const base = path.slice(slash + 1) || path;
  return dir ? { dir, base } : { base };
}

/**
 * Front-truncate a directory to its last segments so long paths keep their
 * tail (`…/last/two`). Absolute dirs keep their leading slash when intact.
 */
export function truncateDirFront(dir: string, maxSegments = 2): string {
  const absolute = dir.startsWith("/");
  const segments = dir.split("/").filter((segment) => segment.length > 0);
  if (segments.length <= maxSegments) return `${absolute ? "/" : ""}${segments.join("/")}`;
  return `…/${segments.slice(-maxSegments).join("/")}`;
}

function iconNameFromProtocol(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return TOOL_ICON_NAMES[value] ?? value;
}

function prettyToolName(name: string): string {
  const normalized = name.trim().replace(/[._-]+/g, " ");
  if (!normalized) return "Tool";
  return normalized
    .split(/\s+/)
    .map((part) => `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}`)
    .join(" ");
}

const PASEO_TOOL_LABELS: Readonly<Record<string, string>> = {
  speak: "Speak",
  create_workspace: "Create Workspace",
  list_workspaces: "List Workspaces",
  archive_workspace: "Archive Workspace",
  create_agent: "Create Agent",
  send_agent_prompt: "Send Agent Prompt",
  get_agent_status: "Get Agent Status",
  list_agents: "List Agents",
  cancel_agent: "Cancel Agent Run",
  archive_agent: "Archive Agent",
  kill_agent: "Kill Agent",
  update_agent: "Update Agent",
  rename_workspace: "Rename Workspace",
  list_workspace_scripts: "List Workspace Scripts",
  start_workspace_script: "Start Workspace Script",
  stop_workspace_script: "Stop Workspace Script",
  list_terminals: "List Terminals",
  create_terminal: "Create Terminal",
  kill_terminal: "Kill Terminal",
  capture_terminal: "Capture Terminal",
  send_terminal_keys: "Send Terminal Keys",
  create_schedule: "Create Schedule",
  create_heartbeat: "Create Heartbeat",
  delete_heartbeat: "Delete Heartbeat",
  list_schedules: "List Schedules",
  inspect_schedule: "Inspect Schedule",
  pause_schedule: "Pause Schedule",
  resume_schedule: "Resume Schedule",
  delete_schedule: "Delete Schedule",
  update_schedule: "Update Schedule",
  schedule_logs: "Schedule Logs",
  run_schedule_once: "Run Schedule Once",
  list_providers: "List Providers",
  list_models: "List Models",
  list_profiles: "List Agent Profiles",
  inspect_provider: "Inspect Provider",
  get_agent_activity: "Get Agent Activity",
  set_agent_mode: "Set Agent Session Mode",
  list_pending_permissions: "List Pending Permissions",
  respond_to_permission: "Respond to Permission",
  browser_list_tabs: "List Browser Tabs",
  browser_new_tab: "Create Browser Tab",
  browser_snapshot: "Snapshot Browser Page",
  browser_click: "Click Browser Element",
  browser_fill: "Fill Browser Element",
  browser_wait: "Wait for Browser Condition",
  browser_type: "Type into Browser",
  browser_keypress: "Press Browser Key",
  browser_navigate: "Navigate Browser",
  browser_back: "Browser Back",
  browser_forward: "Browser Forward",
  browser_reload: "Browser Reload",
  browser_screenshot: "Capture Browser Screenshot",
  browser_upload: "Upload Files in Browser",
  browser_hover: "Hover Browser Element",
  browser_select: "Select Browser Option",
  browser_drag: "Drag Browser Element",
  browser_logs: "Read Browser Logs",
  browser_evaluate: "Evaluate Browser JavaScript",
  browser_scroll: "Scroll Browser",
  browser_resize: "Resize Browser Viewport",
  browser_close_tab: "Close Browser Tab",
};

export const PASEO_TOOL_ICONS: Readonly<Record<string, string>> = {
  speak: "MicVocal",
  create_workspace: "FolderPlus",
  list_workspaces: "Folders",
  archive_workspace: "Archive",
  create_agent: "Bot",
  send_agent_prompt: "Send",
  get_agent_status: "Activity",
  list_agents: "Users",
  cancel_agent: "CircleStop",
  archive_agent: "Archive",
  kill_agent: "CircleX",
  update_agent: "Settings2",
  rename_workspace: "Pencil",
  list_workspace_scripts: "ListTree",
  start_workspace_script: "Play",
  stop_workspace_script: "Square",
  list_terminals: "SquareTerminal",
  create_terminal: "SquareTerminal",
  kill_terminal: "CircleX",
  capture_terminal: "ScrollText",
  send_terminal_keys: "Keyboard",
  create_schedule: "CalendarClock",
  create_heartbeat: "HeartPulse",
  delete_heartbeat: "Trash2",
  list_schedules: "CalendarDays",
  inspect_schedule: "CalendarSearch",
  pause_schedule: "Pause",
  resume_schedule: "Play",
  delete_schedule: "Trash2",
  update_schedule: "CalendarCog",
  schedule_logs: "ScrollText",
  run_schedule_once: "CalendarCheck",
  list_providers: "Network",
  list_models: "Cpu",
  list_profiles: "ContactRound",
  inspect_provider: "ScanSearch",
  get_agent_activity: "Activity",
  set_agent_mode: "SlidersHorizontal",
  list_pending_permissions: "ShieldAlert",
  respond_to_permission: "ShieldCheck",
  browser_list_tabs: "PanelsTopLeft",
  browser_new_tab: "Globe2",
  browser_snapshot: "Scan",
  browser_click: "MousePointer2",
  browser_fill: "TextCursorInput",
  browser_wait: "Timer",
  browser_type: "Keyboard",
  browser_keypress: "KeyRound",
  browser_navigate: "Navigation",
  browser_back: "ArrowLeft",
  browser_forward: "ArrowRight",
  browser_reload: "RefreshCw",
  browser_screenshot: "Camera",
  browser_upload: "Upload",
  browser_hover: "Hand",
  browser_select: "ListFilter",
  browser_drag: "Move",
  browser_logs: "ScrollText",
  browser_evaluate: "Braces",
  browser_scroll: "Scroll",
  browser_resize: "Maximize2",
  browser_close_tab: "X",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringField(value: unknown, key: string): string | undefined {
  if (!isRecord(value)) return undefined;
  const field = value[key];
  return typeof field === "string" && field.trim() ? field : undefined;
}

/**
 * Which expansion setting governs a tool call row. Most tools key off their
 * body renderer (detail type); tools with dedicated settings such as Advisor,
 * ask and speak key off the tool name instead.
 */
export function expansionTargetForToolCall(toolName: string, detailType: string): ExpansionTarget {
  if (toolName.trim().toLowerCase() === "advisor") return "advisor";
  if (isAskTool(toolName)) return "ask";
  if (paseoToolLeafName(toolName) === "speak") return "speak";
  if (isTodoTool(toolName)) return "todo";
  // 0.11.0:Paseo 内置浏览器工具独立目标（与 lookFor 同判据的名称侧）。
  if (/browser/i.test(toolName.trim().toLowerCase())) return "browser";
  if (piSubagentOperation(toolName)) return "sub_agent";
  if (isOpencodeSubagentTool(toolName)) return "sub_agent";
  switch (detailType) {
    case "read":
    case "edit":
    case "write":
    case "shell":
    case "search":
    case "fetch":
    case "worktree_setup":
    case "sub_agent":
    case "plain_text":
    case "plan":
      return detailType;
    default:
      return "unknown";
  }
}

/**
 * Ask-the-user tools by name. 0.6.0 (opus-F54): upstream knew only `ask` (OMP); Claude's AskUserQuestion, Codex's
 * request_user_input (and its async form), Pi's ask_user / ask_user_question and OpenCode's question are 「提问」 too.
 */
const ASK_TOOLS: ReadonlySet<string> = new Set(["ask", "askuserquestion", "ask_user_question", "ask_user", "request_user_input", "request_user_input_async", "question"]);

/** Whether a tool name refers to an ask-the-user tool, in any namespace. */
export function isAskTool(toolName: string): boolean {
  const normalized = toolName
    .trim()
    .toLowerCase()
    .replace(/^(?:functions|tools)\./, "")
    .replace(/^mcp__.*?__/, "")
    .replace(/^mcp_/, "");
  return ASK_TOOLS.has(normalized);
}

export interface AskQuestion {
  header?: string;
  question: string;
  options: string[];
  multiSelect: boolean;
}
export interface AskContent {
  questions: AskQuestion[];
  /** What was answered; `question` is null when the answer does not say which question it is for. */
  answers: Array<{ question: string | null; answer: string }>;
}

function askQuestionOf(value: unknown): AskQuestion | null {
  if (!isRecord(value)) return null;
  const question = stringField(value, "question");
  if (!question) return null;
  const options = Array.isArray(value.options)
    ? value.options.map((option) => (typeof option === "string" ? option : stringField(option, "label") ?? "")).filter(Boolean)
    : [];
  const header = stringField(value, "header");
  return { ...(header ? { header } : {}), question, options, multiSelect: value.multiSelect === true };
}

/**
 * 0.6.0: what an ask tool asked and what was answered. Claude's AskUserQuestion has `input.questions` and answers in its
 * result (`"问题"="回答"`); Codex's request_user_input is plain text (`标题: 问题`, `Options: …`, then `Answers:` lines).
 */
export function askContent(detail: ToolCallDetail): AskContent {
  if (detail.type === "unknown") {
    const input = decodeToolInput(detail.input);
    const questions = Array.isArray(input?.questions) ? input.questions.map(askQuestionOf).filter((entry): entry is AskQuestion => entry !== null) : [];
    const output = unwrapProviderOutput(detail.output);
    const answers: AskContent["answers"] = [];
    if (typeof output === "string") {
      for (const match of output.slice(0, MAX_FORMAT_CHARS).matchAll(/"([^"\n]{1,500})"="([^"\n]{0,2000})"/g)) answers.push({ question: match[1]!, answer: match[2]! });
    }
    return { questions, answers };
  }
  if (detail.type === "plain_text" && detail.text) {
    // 本地补丁（codex-vivid-F1）：按单独一行的 `Answers:` 线性切开（shared/text-scan.ts），原正则遇到一长串空行会平方级回溯。
    const [asked = "", answered = ""] = splitAtLine(detail.text.slice(0, MAX_FORMAT_CHARS), "Answers:");
    const questions: AskQuestion[] = [];
    for (const block of asked.split(/\n\s*\n/)) {
      const [first = "", ...rest] = block.split("\n").map((line) => line.trim()).filter(Boolean);
      if (!first) continue;
      // 本地补丁（codex-vivid-F1）：冒号后的文字以非空白开头（或只剩最后一个空白字符），`\s*(.+)$` 遇到行里的 \r 会平方级回溯；结果不变。
      const split = /^([^:：]{1,80})[:：]\s*(\S.*|[^\S\n\r\u2028\u2029])$/.exec(first);
      const options = rest.find((line) => /^Options:/i.test(line))?.replace(/^Options:\s*/i, "").split(/,\s*/).filter(Boolean) ?? [];
      questions.push({ ...(split ? { header: split[1]! } : {}), question: split ? split[2]! : first, options, multiSelect: false });
    }
    const answers = answered
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const pair = /^([^:]{1,80}):\s*(\S.*|)$/.exec(line);
        return pair ? { question: pair[1]!, answer: pair[2]! } : { question: null, answer: line };
      });
    return { questions, answers };
  }
  return { questions: [], answers: [] };
}

export function paseoToolLeafName(toolName: string): string | null {
  const namespacedLeafName = getPaseoToolLeafName(toolName);
  if (namespacedLeafName && PASEO_TOOL_LABELS[namespacedLeafName]) {
    return namespacedLeafName;
  }
  const normalized = toolName.trim().toLowerCase();
  if (normalized === "speak") return "speak";
  const directMatch = normalized.match(/^(?:mcp_)?paseo_(.+)$/);
  const directLeafName = directMatch?.[1];
  if (directLeafName && PASEO_TOOL_LABELS[directLeafName]) return directLeafName;
  // OMP bridges Paseo's MCP tools as "<server> / <tool>", e.g. "paseo / speak".
  const bridgedMatch = normalized.match(/^paseo(?:_[^/\s]+)?\s*\/\s*(.+)$/);
  const bridgedLeafName = bridgedMatch?.[1];
  return bridgedLeafName && PASEO_TOOL_LABELS[bridgedLeafName] ? bridgedLeafName : null;
}

export function paseoToolLabel(toolName: string): string | null {
  const leafName = paseoToolLeafName(toolName);
  if (!leafName) return null;
  return PASEO_TOOL_LABELS[leafName] ?? prettyToolName(leafName);
}

export function paseoToolIcon(toolName: string): string | null {
  const leafName = paseoToolLeafName(toolName);
  if (!leafName) return null;
  return PASEO_TOOL_ICONS[leafName] ?? "Sparkles";
}

export function paseoToolCategory(toolName: string): ToolCategory | null {
  const leafName = paseoToolLeafName(toolName);
  if (!leafName) return null;
  if (leafName.startsWith("browser_")) return "search";
  if (leafName.includes("terminal") || leafName.includes("workspace_script")) return "shell";
  if (leafName.includes("schedule") || leafName.includes("heartbeat")) return "plan";
  if (leafName.includes("provider") || leafName.includes("profile")) return "agent";
  if (leafName.includes("agent") || leafName.includes("permission")) return "agent";
  if (leafName === "speak") return "communication";
  if (leafName.includes("workspace")) return "file";
  return "unknown";
}

export function paseoToolSummary(toolName: string, input: unknown): string | undefined {
  const leafName = paseoToolLeafName(toolName);
  if (!leafName) return undefined;
  const title = stringField(input, "title");
  const provider = stringField(input, "provider");
  const agentId = stringField(input, "agentId");
  const workspaceId = stringField(input, "workspaceId");
  const browserId = stringField(input, "browserId");
  const url = stringField(input, "url");
  const prompt = stringField(input, "prompt") ?? stringField(input, "initialPrompt");
  if (leafName === "create_agent" && title && provider) return t("sharedPresentation.agentProvider", { title, provider });
  if (leafName === "create_agent" && title) return title;
  if (leafName === "send_agent_prompt" && agentId) return agentId;
  if (leafName.endsWith("_agent") && agentId) return agentId;
  if (leafName.includes("workspace") && workspaceId) return workspaceId;
  if (leafName.startsWith("browser_") && url) return url;
  if (leafName.startsWith("browser_") && browserId) return browserId;
  if ((leafName === "create_schedule" || leafName === "create_heartbeat") && prompt) {
    return compactText(prompt);
  }
  if (leafName === "list_models" && provider) return provider;
  if (leafName === "speak") {
    const text = stringField(input, "text") ?? (typeof input === "string" ? input : undefined);
    return text ? compactText(text) : undefined;
  }
  return undefined;
}

export function normalizePiToolName(toolName: string): string {
  return toolName
    .trim()
    .toLowerCase()
    .replace(/^(?:functions|tools)\./, "")
    .replace(/^mcp__.*?__/, "")
    .replace(/^mcp_/, "");
}

export function isSubagentSupervisorTool(toolName: string): boolean {
  return normalizePiToolName(toolName) === "subagent_supervisor";
}

export function isBgWaitTool(toolName: string): boolean {
  return normalizePiToolName(toolName) === "bg_wait";
}
export function isOmpWaitTool(toolName: string): boolean {
  return normalizePiToolName(toolName) === "wait";
}
export function isOmpTaskTool(toolName: string, input: unknown): boolean {
  return /^(?:(?:functions|tools)\.)?task$/i.test(toolName.trim()) && Array.isArray(decodeToolInput(input)?.tasks);
}

export function isTodoTool(toolName: string): boolean {
  return normalizePiToolName(toolName) === "todo";
}

export function isSkillTool(toolName: string): boolean {
  return normalizePiToolName(toolName) === "skill";
}

/**
 * Whether a tool name refers to the opencode subagent delegation tool.
 * OpenCode v1 calls it `task` (input `subagent_type`/`description`); v2
 * renamed it to `subagent` (input `agent`/`description`/`prompt`). Paseo's
 * server translator only maps `task` to `sub_agent` detail, so `subagent`
 * arrives here as `unknown` — handle both names identically in the plugin.
 */
export function isOpencodeSubagentTool(toolName: string): boolean {
  const normalized = normalizePiToolName(toolName);
  return normalized === "subagent" || normalized === "task";
}

export interface OpencodeSubagentInput {
  agent?: string;
  description?: string;
  prompt?: string;
  model?: string;
  sessionID?: string;
  background?: boolean;
}

export interface OpencodeSubagentOutput {
  sessionID?: string;
  status?: string;
  description?: string;
  text?: string;
  isBackgroundNotice?: boolean;
}

/** Parse the opencode `subagent`/`task` tool input (`agent`/`description`/`prompt`). */
export function parseOpencodeSubagentInput(input: unknown): OpencodeSubagentInput {
  const record = decodeToolInput(input) ?? {};
  const agent =
    stringField(record, "agent") ??
    stringField(record, "subagent_type") ??
    stringField(record, "subAgentType") ??
    stringField(record, "subagent") ??
    stringField(record, "type");
  const description = stringField(record, "description");
  const prompt =
    stringField(record, "prompt") ?? stringField(record, "task") ?? stringField(record, "text");
  const model = stringField(record, "model");
  const sessionID =
    stringField(record, "sessionID") ??
    stringField(record, "sessionId") ??
    stringField(record, "task_id") ??
    stringField(record, "taskId");
  const background = typeof record.background === "boolean" ? record.background : undefined;
  return {
    ...(agent ? { agent } : {}),
    ...(description ? { description } : {}),
    ...(prompt ? { prompt } : {}),
    ...(model ? { model } : {}),
    ...(sessionID ? { sessionID } : {}),
    ...(background !== undefined ? { background } : {}),
  };
}

function opencodeSubagentTextFromValue(value: unknown, depth = 0): string | undefined {
  if (depth > 4) return undefined;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : undefined;
  }
  if (Array.isArray(value)) {
    const parts = value.flatMap((entry) => {
      if (typeof entry === "string" && entry.trim()) return [entry.trim()];
      if (isRecord(entry) && entry.type === "text" && typeof entry.text === "string" && entry.text.trim()) {
        return [entry.text.trim()];
      }
      const nested = opencodeSubagentTextFromValue(entry, depth + 1);
      return nested ? [nested] : [];
    });
    return parts.length > 0 ? parts.join("\n") : undefined;
  }
  if (!isRecord(value)) return undefined;
  for (const key of ["output", "text", "result", "content", "response", "body", "message"]) {
    const nested = opencodeSubagentTextFromValue(value[key], depth + 1);
    if (nested) return nested;
  }
  return undefined;
}

function parseSubagentEnvelopeTag(text: string): OpencodeSubagentOutput | undefined {
  // 本地补丁（codex-vivid-F1）：`<subagent\s+([^>]*?)>` 的空白和懒惰匹配都吃空格，没有 `>` 时每个切分点都重扫到结尾（平方级）。
  // 先找第一个 `<subagent` 加空白，再找其后第一个 `>`：它后面没有 `>`，后面的 `<subagent` 也不会有，结果不变。
  const open = /<subagent\s+/i.exec(text);
  const attrsStart = open ? open.index + open[0].length : -1;
  const close = open ? text.indexOf(">", attrsStart) : -1;
  if (close < 0 || close === attrsStart) return undefined;
  const attrs = text.slice(attrsStart, close);
  const attr = (name: string): string | undefined => {
    const match = attrs.match(new RegExp(`${name}\\s*=\\s*["']([^"']+)["']`, "i"));
    return match?.[1]?.trim() || undefined;
  };
  const sessionID = attr("sessionID") ?? attr("sessionId") ?? attr("session_id");
  const status = attr("state") ?? attr("status");
  const description = attr("description");
  const afterOpen = text.slice(close + 1);
  const closeIndex = afterOpen.search(/<\/subagent\s*>/i);
  const body = (closeIndex >= 0 ? afterOpen.slice(0, closeIndex) : afterOpen).trim();
  return {
    ...(sessionID ? { sessionID } : {}),
    ...(status ? { status } : {}),
    ...(description ? { description } : {}),
    ...(body ? { text: body } : {}),
  };
}

/**
 * 本地补丁（codex-vivid-F1）：`working in the background (sessionID: …)` 里的会话 ID（去掉首尾空白），没有时 undefined。原来的
 * `\s*([^)]+)\)` 两段都吃空格，后面没有 `)` 时平方级回溯；现在逐个找这句话，取到其后第一个 `)` 为止，括号里至少一个字符，
 * 与原正则抓到的相同。
 */
function backgroundSessionOf(text: string): string | undefined {
  const lead = /working in the background\s*\(sessionID:/gi;
  for (let match = lead.exec(text); match; match = lead.exec(text)) {
    const close = text.indexOf(")", lead.lastIndex);
    if (close < 0) return undefined;
    if (close > lead.lastIndex) return text.slice(lead.lastIndex, close).trim();
  }
  return undefined;
}

/** Parse the opencode `subagent` tool output (envelope tag, object, or plain text). */
export function parseOpencodeSubagentOutput(output: unknown): OpencodeSubagentOutput | undefined {
  if (typeof output === "string") {
    const trimmed = output.trim();
    if (!trimmed) return undefined;
    const envelope = parseSubagentEnvelopeTag(trimmed);
    if (envelope && (envelope.sessionID || envelope.status || envelope.text)) return envelope;
    const backgroundSession = backgroundSessionOf(trimmed);
    if (backgroundSession !== undefined) {
      return {
        sessionID: backgroundSession,
        status: "running",
        text: trimmed,
        isBackgroundNotice: true,
      };
    }
    const sessionMatch = trimmed.match(/\bsessionID:\s*(ses_[A-Za-z0-9]+)/i);
    return {
      ...(sessionMatch?.[1] ? { sessionID: sessionMatch[1] } : {}),
      text: trimmed,
    };
  }
  if (!isRecord(output)) return undefined;
  const sessionID =
    stringField(output, "sessionID") ??
    stringField(output, "sessionId") ??
    stringField(output, "session_id") ??
    stringField(output, "task_id") ??
    stringField(output, "taskId");
  const status = stringField(output, "status") ?? stringField(output, "state");
  const description = stringField(output, "description");
  const text = opencodeSubagentTextFromValue(output);
  if (!sessionID && !status && !description && !text) return undefined;
  const backgroundNotice = text ? /working in the background/i.test(text) : false;
  return {
    ...(sessionID ? { sessionID } : {}),
    ...(status ? { status } : {}),
    ...(description ? { description } : {}),
    ...(text ? { text } : {}),
    ...(backgroundNotice ? { isBackgroundNotice: true as const } : {}),
  };
}

/** One-line header summary for the opencode subagent tool (description first). */
export function opencodeSubagentSummary(input: unknown, output: unknown): string | undefined {
  const parsed = parseOpencodeSubagentInput(input);
  if (parsed.description) return compactText(parsed.description);
  const outputParsed = parseOpencodeSubagentOutput(output);
  if (outputParsed?.description) return compactText(outputParsed.description);
  if (parsed.agent) return compactText(parsed.agent);
  if (parsed.prompt) return compactText(parsed.prompt.split("\n")[0] ?? "", 120);
  return undefined;
}

function skillNameFromRecord(record: Record<string, unknown>): string | undefined {
  for (const key of ["name", "id", "skill", "skillName", "skillId"]) {
    const field = record[key];
    if (typeof field === "string" && field.trim()) return field.trim();
  }
  return undefined;
}

function skillNameFromOutput(output: unknown): string | undefined {
  if (typeof output !== "string") return undefined;
  const match = output.match(/<skill_content\s+name=["']([^"']+)["']/i);
  return match?.[1]?.trim() || undefined;
}

/** Extract the loaded skill name from tool input. Handles `{ name }` and `{ id }` shapes. */
export function parseSkillName(input: unknown): string | undefined {
  const record = decodeToolInput(input);
  if (!record) return undefined;
  return skillNameFromRecord(record);
}

/** Resolve the skill name from either a plain_text label or an unknown input envelope. */
export function skillNameForDetail(detail: ToolCallDetail): string | undefined {
  if (detail.type === "plain_text") {
    const label = detail.label?.trim();
    if (label) return label;
    return undefined;
  }
  if (detail.type === "unknown") {
    return (
      parseSkillName(detail.input) ??
      skillNameFromOutput(detail.output) ??
      (isRecord(detail.output) && typeof detail.output.output === "string"
        ? skillNameFromOutput(detail.output.output)
        : undefined)
    );
  }
  return undefined;
}

export type SubagentSupervisorAction = "reply" | "pending" | "list" | "status" | string;

export interface SubagentSupervisorInput {
  action: SubagentSupervisorAction;
  replyTo?: string;
  message?: string;
  to?: string;
}

export interface BgWaitInput {
  id?: string;
  all?: boolean;
  nonBlocking?: boolean;
  timeoutMs?: number;
  stopOnAttention?: boolean;
}

export interface PiToolTextEnvelope {
  text: string;
  details?: Record<string, unknown>;
}

function decodeToolInput(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === "string") {
    const parsed = parseJsonString(value);
    return isRecord(parsed) ? parsed : undefined;
  }
  return isRecord(value) ? value : undefined;
}

export function parseSubagentSupervisorInput(input: unknown): SubagentSupervisorInput {
  const record = decodeToolInput(input) ?? {};
  const action = typeof record.action === "string" && record.action.trim() ? record.action.trim().toLowerCase() : "";
  const replyTo = typeof record.replyTo === "string" && record.replyTo.trim() ? record.replyTo : undefined;
  const message = typeof record.message === "string" && record.message.trim() ? record.message : undefined;
  const to = typeof record.to === "string" && record.to.trim() ? record.to : undefined;
  return { action, ...(replyTo ? { replyTo } : {}), ...(message ? { message } : {}), ...(to ? { to } : {}) };
}

export function parseBgWaitInput(input: unknown): BgWaitInput {
  const record = decodeToolInput(input) ?? {};
  const id = typeof record.id === "string" && record.id.trim() ? record.id : undefined;
  const all = typeof record.all === "boolean" ? record.all : undefined;
  const nonBlocking = typeof record.nonBlocking === "boolean" ? record.nonBlocking : undefined;
  const timeoutMs = typeof record.timeoutMs === "number" && Number.isFinite(record.timeoutMs) && record.timeoutMs > 0 ? record.timeoutMs : undefined;
  const stopOnAttention = typeof record.stopOnAttention === "boolean" ? record.stopOnAttention : undefined;
  return { ...(id ? { id } : {}), ...(all !== undefined ? { all } : {}), ...(nonBlocking !== undefined ? { nonBlocking } : {}), ...(timeoutMs !== undefined ? { timeoutMs } : {}), ...(stopOnAttention !== undefined ? { stopOnAttention } : {}) };
}

/** Extract the first text block and details record from a pi tool result envelope. */
export function extractPiToolText(output: unknown): PiToolTextEnvelope | undefined {
  if (typeof output === "string") {
    return output.trim() ? { text: output } : undefined;
  }
  if (!isRecord(output)) return undefined;
  const content = output.content;
  if (typeof content === "string" && content.trim()) {
    return { text: content, ...(isRecord(output.details) ? { details: output.details } : {}) };
  }
  if (Array.isArray(content)) {
    const texts = content.flatMap((item) => isRecord(item) && item.type === "text" && typeof item.text === "string" && item.text.trim() ? [item.text] : []);
    if (texts.length > 0) {
      return { text: texts.join("\n"), ...(isRecord(output.details) ? { details: output.details } : {}) };
    }
  }
  if (isRecord(output.details)) return { text: "", details: output.details };
  return undefined;
}

export function shortRunId(value: string | undefined, length = 8): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.length > length ? trimmed.slice(0, length) : trimmed;
}

export function formatWaitTimeout(timeoutMs: number | undefined): string | undefined {
  if (timeoutMs === undefined) return undefined;
  const seconds = Math.round(timeoutMs / 1000);
  // 本地补丁：中文时长。
  if (seconds < 60) return t("timing.seconds", { count: seconds });
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  if (minutes < 60) return remainder === 0 ? t("timing.minutes", { count: minutes }) : t("timing.minutesSeconds", { minutes, seconds: remainder });
  const hours = Math.floor(minutes / 60);
  const minuteRemainder = minutes % 60;
  return minuteRemainder === 0 ? t("timing.hours", { count: hours }) : t("timing.hoursMinutes", { hours, minutes: minuteRemainder });
}

export function subagentSupervisorLabel(input: unknown): string {
  const parsed = parseSubagentSupervisorInput(input);
  switch (parsed.action) {
    case "reply":
      return "Supervisor Reply";
    case "pending":
      return "Supervisor Queue";
    case "list":
      return "Supervisor Requests";
    case "status":
      return "Supervisor Status";
    default:
      return "Subagent Supervisor";
  }
}

export function subagentSupervisorSummary(input: unknown, output: unknown): string | undefined {
  const parsed = parseSubagentSupervisorInput(input);
  if (parsed.action === "reply") {
    const envelope = extractPiToolText(output);
    const details = envelope?.details;
    const agent = typeof details?.agent === "string" && details.agent.trim() ? details.agent : undefined;
    const messageSummary = parsed.message ? compactText(parsed.message, 120) : undefined;
    const replyTarget = shortRunId(parsed.replyTo ?? (typeof details?.replyTo === "string" ? details.replyTo : undefined));
    const parts = [agent, messageSummary ?? (replyTarget ? t("sharedPresentation.replyTarget", { target: replyTarget }) : undefined)].filter(Boolean);
    return parts.length > 0 ? parts.join(t("sharedPresentation.inlineSeparator")) : replyTarget ? t("sharedPresentation.replyTarget", { target: replyTarget }) : undefined;
  }
  if (parsed.action === "pending" || parsed.action === "list" || parsed.action === "status") {
    const envelope = extractPiToolText(output);
    if (envelope?.text) return compactText(envelope.text.split("\n")[0] ?? "", 120);
    return parsed.to ? t("sharedPresentation.replyTarget", { target: parsed.to }) : undefined;
  }
  return parsed.message ? compactText(parsed.message, 120) : undefined;
}

export interface BgWaitCompletionSummary {
  runId: string;
  agent?: string;
  success?: boolean;
}

export interface BgWaitOutputSummary {
  text: string;
  headline?: string;
  body?: string;
  waitReason?: string;
  timedOut?: boolean;
  activeRunIds: string[];
  activeProviderItems: Array<{ provider: string; id: string }>;
  completions: BgWaitCompletionSummary[];
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0) : [];
}

export function parseBgWaitOutput(output: unknown): BgWaitOutputSummary | undefined {
  const envelope = extractPiToolText(output);
  if (!envelope) return undefined;
  const details = envelope.details ?? {};
  const wait = isRecord(details.wait) ? details.wait : undefined;
  const waitReason = typeof wait?.reason === "string" ? wait.reason : undefined;
  const timedOut = typeof wait?.timedOut === "boolean" ? wait.timedOut : undefined;
  const activeRunIds = wait ? stringList(wait.activeRunIds) : [];
  const activeProviderItems = Array.isArray(wait?.activeProviderItems)
    ? (wait.activeProviderItems as unknown[]).flatMap((item) => isRecord(item) && typeof item.provider === "string" && typeof item.id === "string" ? [{ provider: item.provider, id: item.id }] : [])
    : [];
  const rawCompletions = Array.isArray(details.completions) ? (details.completions as unknown[]) : [];
  const completions: BgWaitCompletionSummary[] = rawCompletions.flatMap((completion) => {
    if (!isRecord(completion) || typeof completion.runId !== "string") return [];
    const runId = completion.runId;
    const results = Array.isArray(completion.results) ? (completion.results as unknown[]) : [];
    if (results.length === 0) return [{ runId }];
    return results.map((result) => {
      if (!isRecord(result)) return { runId };
      const agent = typeof result.agent === "string" ? result.agent : undefined;
      const success = typeof result.success === "boolean" ? result.success : undefined;
      return { runId, ...(agent ? { agent } : {}), ...(success !== undefined ? { success } : {}) };
    });
  });
  const lines = envelope.text.split("\n");
  const headline = lines[0]?.trim() ? lines[0].trim() : undefined;
  const body = lines.length > 1 && lines.slice(1).join("\n").trim() ? lines.slice(1).join("\n").trim() : undefined;
  return { text: envelope.text, ...(headline ? { headline } : {}), ...(body ? { body } : {}), ...(waitReason ? { waitReason } : {}), ...(timedOut !== undefined ? { timedOut } : {}), activeRunIds, activeProviderItems, completions };
}

export function bgWaitLabel(input: unknown): string {
  const parsed = parseBgWaitInput(input);
  if (parsed.nonBlocking === true) return "Wait Subscription";
  if (parsed.all === true) return "Wait for All";
  if (parsed.id) return "Wait for Run";
  return "Bg Wait";
}

export function bgWaitSummary(input: unknown, output: unknown): string | undefined {
  const parsed = parseBgWaitInput(input);
  const summary = parseBgWaitOutput(output);
  const target = parsed.id ? shortRunId(parsed.id) : parsed.all === true ? t("sharedWait.allRuns") : t("sharedWait.nextRun");
  const timeout = formatWaitTimeout(parsed.timeoutMs);
  const header = [target, timeout ? t("sharedWait.timeout", { duration: timeout }) : undefined].filter(Boolean).join(t("sharedPresentation.inlineSeparator"));
  if (summary && summary.completions.length > 0) {
    const first = summary.completions[0];
    const completionLabel = first?.agent ?? shortRunId(first?.runId) ?? t("sharedWait.run");
    return t(summary.completions.length > 1 ? "sharedWait.completedMany" : "sharedWait.completed", {
      label: completionLabel, count: summary.completions.length, header: header ? t("sharedWait.headerSuffix", { header }) : "",
    });
  }
  if (summary?.waitReason === "window_elapsed") {
    return header ? t("sharedWait.timedOutWithHeader", { header }) : t("sharedWait.timedOut");
  }
  if (summary?.waitReason === "supervisor_request") {
    return header ? t("sharedWait.requestWithHeader", { header }) : t("sharedWait.request");
  }
  if (summary?.headline) {
    const waiting = summary.headline.match(/waiting\s+([\d.]+)s/i)?.[1];
    if (waiting && header) return t("sharedWait.waitedWithHeader", { header, seconds: waiting });
    if (waiting) return t("sharedWait.waited", { seconds: waiting });
  }
  return header || undefined;
}
export interface OmpWaitJob {
  id: string;
  status?: string;
  label?: string;
  durationMs?: number;
  model?: string;
}

export interface OmpWaitOutputSummary {
  text: string;
  op: string;
  jobs: OmpWaitJob[];
}

/** Parse the OMP `wait` tool result envelope (`details: { op: "wait", jobs: [...] }`). */
export function parseOmpWaitOutput(output: unknown): OmpWaitOutputSummary | undefined {
  const envelope = extractPiToolText(output);
  if (!envelope || !envelope.details) return undefined;
  const details = envelope.details;
  if (details.op !== "wait") return undefined;
  const rawJobs = Array.isArray(details.jobs) ? details.jobs : [];
  const jobs: OmpWaitJob[] = rawJobs.flatMap((job) => {
    if (!isRecord(job) || typeof job.id !== "string" || job.id.trim().length === 0) return [];
    const label = typeof job.label === "string" && job.label.trim() ? job.label.trim() : undefined;
    const status =
      typeof job.status === "string" && job.status.trim() ? job.status.trim().toLowerCase() : undefined;
    const durationMs =
      typeof job.durationMs === "number" && Number.isFinite(job.durationMs) && job.durationMs >= 0
        ? job.durationMs
        : undefined;
    const model =
      typeof job.resolvedModel === "string" && job.resolvedModel.trim()
        ? job.resolvedModel.trim()
        : typeof job.resolvedModelIdentity === "string" && job.resolvedModelIdentity.trim()
          ? job.resolvedModelIdentity.trim()
          : undefined;
    return [
      {
        id: job.id,
        ...(status ? { status } : {}),
        ...(label ? { label } : {}),
        ...(durationMs !== undefined ? { durationMs } : {}),
        ...(model ? { model } : {}),
      },
    ];
  });
  return { text: envelope.text, op: "wait", jobs };
}

export function ompWaitLabel(output: unknown): string {
  const summary = parseOmpWaitOutput(output);
  if (summary && summary.jobs.length === 1) return "Wait for Agent";
  if (summary && summary.jobs.length > 1) return `Wait for ${summary.jobs.length} Agents`;
  return "Wait";
}

export function ompWaitSummary(input: unknown, output: unknown): string | undefined {
  const summary = parseOmpWaitOutput(output);
  if (!summary || summary.jobs.length === 0) {
    const envelope = extractPiToolText(output);
    return envelope?.text ? compactText(envelope.text, 120) : undefined;
  }
  const running = summary.jobs.filter((job) => job.status === "running").length;
  const done = summary.jobs.filter((job) => job.status === "completed" || job.status === "done").length;
  const failed = summary.jobs.filter((job) => job.status === "failed" || job.status === "error").length;
  const state = [
    running > 0 ? t("sharedWait.running", { count: running }) : undefined,
    done > 0 ? t("sharedWait.done", { count: done }) : undefined,
    failed > 0 ? t("sharedWait.failed", { count: failed }) : undefined,
  ].filter(Boolean);
  // Pending/unknown statuses fall back to a plain count so the header never goes blank.
  if (state.length === 0) state.push(t("sharedWait.waiting", { count: summary.jobs.length }));
  const durations = summary.jobs.flatMap((job) => (job.durationMs !== undefined ? [job.durationMs] : []));
  if (durations.length > 0) state.push(formatWaitTimeout(Math.max(...durations)) ?? "");
  const names = summary.jobs.map((job) => job.label ?? job.id);
  const shown = names.length > 3 ? t("sharedWait.namesAndOthers", { names: joinList(names.slice(0, 3)), count: names.length }) : joinList(names.slice(0, 3));
  return [...state, shown].filter(Boolean).join(t("sharedPresentation.inlineSeparator"));
}

export type TodoToolStatus = "pending" | "in_progress" | "completed";

export interface TodoToolInput {
  action: string;
  id?: number;
  status?: TodoToolStatus;
  subject?: string;
  description?: string;
  activeForm?: string;
  blockedBy?: number[];
  addBlockedBy?: number[];
  removeBlockedBy?: number[];
  owner?: string;
}

export interface TodoToolTask {
  id: number;
  subject: string;
  status: TodoToolStatus;
  description?: string;
  activeForm?: string;
  blockedBy: number[];
}

export interface TodoToolOutputSummary {
  text: string;
  action?: string;
  tasks: TodoToolTask[];
  task?: TodoToolTask;
  params?: TodoToolInput;
  nextId?: number;
}

function numberField(value: unknown, key: string): number | undefined {
  if (!isRecord(value)) return undefined;
  const field = value[key];
  return typeof field === "number" && Number.isFinite(field) ? field : undefined;
}

function numberListField(value: unknown, key: string): number[] | undefined {
  if (!isRecord(value)) return undefined;
  const field = value[key];
  if (!Array.isArray(field)) return undefined;
  const numbers = field.filter((entry): entry is number => typeof entry === "number" && Number.isFinite(entry));
  return numbers.length > 0 ? numbers : undefined;
}

function todoStatus(value: unknown): TodoToolStatus | undefined {
  return value === "pending" || value === "in_progress" || value === "completed" ? value : undefined;
}

/** Parse the arguments of the pi task-list tool (`action`/`id`/`status`/`activeForm`). */
export function parseTodoToolInput(input: unknown): TodoToolInput {
  const record = decodeToolInput(input) ?? {};
  const action = stringField(record, "action")?.trim().toLowerCase() ?? "";
  const id = numberField(record, "id");
  const status = todoStatus(record.status);
  const subject = stringField(record, "subject");
  const description = stringField(record, "description");
  const activeForm = stringField(record, "activeForm");
  const blockedBy = numberListField(record, "blockedBy");
  const addBlockedBy = numberListField(record, "addBlockedBy");
  const removeBlockedBy = numberListField(record, "removeBlockedBy");
  const owner = stringField(record, "owner");
  return {
    action,
    ...(id !== undefined ? { id } : {}),
    ...(status ? { status } : {}),
    ...(subject ? { subject } : {}),
    ...(description ? { description } : {}),
    ...(activeForm ? { activeForm } : {}),
    ...(blockedBy ? { blockedBy } : {}),
    ...(addBlockedBy ? { addBlockedBy } : {}),
    ...(removeBlockedBy ? { removeBlockedBy } : {}),
    ...(owner ? { owner } : {}),
  };
}

function parseTodoToolTask(value: unknown): TodoToolTask | undefined {
  if (!isRecord(value)) return undefined;
  const id = numberField(value, "id");
  if (id === undefined) return undefined;
  const subject = stringField(value, "subject") ?? stringField(value, "text") ?? stringField(value, "title");
  if (!subject) return undefined;
  const description = stringField(value, "description");
  const activeForm = stringField(value, "activeForm");
  return {
    id,
    subject,
    status: todoStatus(value.status) ?? "pending",
    ...(description ? { description } : {}),
    ...(activeForm ? { activeForm } : {}),
    blockedBy: numberListField(value, "blockedBy") ?? [],
  };
}

/**
 * Parse the pi task-list tool result envelope. Mutations carry the full task
 * list under `details.tasks`; single-task actions may also expose `details.task`.
 */
export function parseTodoToolOutput(output: unknown): TodoToolOutputSummary | undefined {
  const envelope = extractPiToolText(output);
  if (!envelope || !envelope.details) return undefined;
  const details = envelope.details;
  const tasks = Array.isArray(details.tasks)
    ? details.tasks.flatMap((entry) => {
        const task = parseTodoToolTask(entry);
        return task ? [task] : [];
      })
    : [];
  const task = parseTodoToolTask(details.task);
  if (tasks.length === 0 && !task && !envelope.text) return undefined;
  const action = stringField(details, "action");
  const paramsRecord = isRecord(details.params) ? details.params : undefined;
  const nextId = numberField(details, "nextId");
  return {
    text: envelope.text,
    ...(action ? { action } : {}),
    tasks,
    ...(task ? { task } : {}),
    ...(paramsRecord ? { params: parseTodoToolInput(paramsRecord) } : {}),
    ...(nextId !== undefined ? { nextId } : {}),
  };
}

/** A single-line header summary: the tool's own text when short, else done counts. */
export function todoToolSummary(output: unknown): string | undefined {
  const summary = parseTodoToolOutput(output);
  if (!summary) return undefined;
  const firstLine = summary.text.split("\n").find((line) => line.trim())?.trim();
  const headline = summary.text.includes("\n") ? undefined : compactText(firstLine ?? "", 90);
  if (headline) return headline;
  if (summary.tasks.length === 0) return undefined;
  const done = summary.tasks.filter((entry) => entry.status === "completed").length;
  return t("sharedPresentation.tasksCompleted", { done, total: summary.tasks.length });
}

/** Task row label shared by the todo list and task tool card: `#id title` for numeric ids. */
export function todoTaskLabel(id: string | number, title: string): string {
  return /^\d+$/.test(String(id)) ? `#${id} ${title}` : title;
}

export interface TodoToolDetailModel {
  /** Tool text not already shown in the header summary (multi-line results only). */
  resultText?: string;
  /** The task the call touched, or the full list when no single task is in focus. */
  tasks: TodoToolTask[];
}

/**
 * Body model for the task-list tool card. The header already carries the
 * one-line result and the adjacent todo timeline item carries the full list,
 * so the body only shows what the header can't: the touched task's details.
 */
export function todoToolDetailModel(input: unknown, output: unknown): TodoToolDetailModel {
  const summary = parseTodoToolOutput(output);
  if (!summary) return { tasks: [] };
  const text = summary.text.trim();
  const resultText = text.includes("\n") ? text : undefined;
  const focusId = summary.task?.id ?? parseTodoToolInput(input).id;
  const focus =
    focusId !== undefined ? summary.tasks.find((task) => task.id === focusId) ?? summary.task : summary.task;
  return {
    ...(resultText ? { resultText } : {}),
    // Completed tasks are only relevant when just checked off (the focus task).
    tasks: focus ? [focus] : summary.tasks.filter((task) => task.status !== "completed"),
  };
}

/**
 * 0.4.1: when the text is not JSON as a whole, look for JSON after a prefix only in text up to this long and only from
 * the first few `{`/`[`. Retrying from every bracket of a long text is quadratic: 100 000 nested brackets kept the parser
 * busy for minutes. Results with a prefix (`result_count=1\n\n{...}`) start at one of the first brackets.
 */
const MAX_EMBEDDED_JSON_CHARS = 100_000;
const MAX_EMBEDDED_JSON_STARTS = 8;

function parseEmbeddedJson(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    if (value.length > MAX_EMBEDDED_JSON_CHARS) return undefined;
    let starts = 0;
    for (const match of value.matchAll(/\{|\[/g)) {
      const offset = match.index;
      if (offset === undefined) continue;
      if (++starts > MAX_EMBEDDED_JSON_STARTS) break;
      try {
        return JSON.parse(value.slice(offset)) as unknown;
      } catch {
        continue;
      }
    }
    return undefined;
  }
}

export function unwrapPaseoToolOutput(value: unknown): unknown {
  const record = isRecord(value) ? value : null;
  if (!record) return value;
  if (record.structuredContent !== undefined) return unwrapPaseoToolOutput(record.structuredContent);
  if (Array.isArray(record.content)) {
    const content = record.content.find((item) => isRecord(item) && item.type === "text");
    if (isRecord(content)) {
      const parsed = typeof content.text === "string" ? parseEmbeddedJson(content.text) : undefined;
      return parsed === undefined ? content.text : unwrapPaseoToolOutput(parsed);
    }
  }
  return value;
}

export function paseoToolResult(value: unknown): unknown {
  const unwrapped = unwrapPaseoToolOutput(value);
  const record = isRecord(unwrapped) ? unwrapped : null;
  return record?.ok === true && record.result !== undefined ? record.result : unwrapped;
}

export interface PiShellResult {
  output?: string;
  exitCode?: number | null;
  truncated?: boolean;
  fullOutputPath?: string;
}

export type ShellToolDetail = Extract<ToolCallDetail, { type: "shell" }> & {
  truncated?: boolean;
  fullOutputPath?: string;
};

function numberOrNull(value: unknown): number | null | undefined {
  if (value === null) return null;
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function textFromContent(record: Record<string, unknown> | undefined): string | undefined {
  if (!record || !Array.isArray(record.content)) return undefined;
  const parts = record.content.flatMap((part) =>
    isRecord(part) && part.type === "text" && typeof part.text === "string" ? [part.text] : [],
  );
  return parts.length > 0 ? parts.join("\n") : undefined;
}

/**
 * Recognize the Pi 0.99+ bash/shell structured result:
 *   { output, exit_code, truncated, full_output_path }
 * It arrives either directly or nested under an MCP-style `structuredContent`
 * envelope (`{ content, structuredContent }`). Returns `undefined` for values
 * that do not carry a shell result so ordinary output strings pass through.
 */
export function parsePiShellResult(value: unknown, depth = 0): PiShellResult | undefined {
  if (depth > 4) return undefined;
  let record: Record<string, unknown> | undefined;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed.startsWith("{") || trimmed.length > MAX_FORMAT_CHARS) return undefined;
    const parsed = parseEmbeddedJson(trimmed);
    record = isRecord(parsed) ? parsed : undefined;
  } else if (isRecord(value)) {
    record = value;
  }
  if (!record) return undefined;

  const structured = isRecord(record.structuredContent) ? record.structuredContent : undefined;
  if (structured) {
    const nested = parsePiShellResult(structured, depth + 1);
    if (nested) return nested;
  }

  const inner = structured ?? record;
  const exitCode = numberOrNull(inner.exit_code) ?? numberOrNull(inner.exitCode);
  const truncated = typeof inner.truncated === "boolean" ? inner.truncated : undefined;
  const fullOutputPath =
    stringField(inner, "full_output_path") ?? stringField(inner, "fullOutputPath");
  const hasShellShape =
    exitCode !== undefined ||
    truncated !== undefined ||
    fullOutputPath !== undefined ||
    "exit_code" in inner ||
    "exitCode" in inner;
  if (!hasShellShape) return undefined;

  const output = stringField(inner, "output") ?? textFromContent(inner) ?? textFromContent(record);
  return {
    ...(output !== undefined ? { output } : {}),
    ...(exitCode !== undefined ? { exitCode } : {}),
    ...(truncated !== undefined ? { truncated } : {}),
    ...(fullOutputPath !== undefined ? { fullOutputPath } : {}),
  };
}

function shellDetailFromResult(detail: Extract<ToolCallDetail, { type: "shell" }>): ShellToolDetail {
  const parsed = parsePiShellResult(detail.output);
  if (!parsed) return detail;
  const keepExitCode =
    detail.exitCode !== undefined && detail.exitCode !== null
      ? { exitCode: detail.exitCode }
      : parsed.exitCode !== undefined
        ? { exitCode: parsed.exitCode }
        : {};
  return {
    ...detail,
    ...(parsed.output !== undefined ? { output: parsed.output } : {}),
    ...keepExitCode,
    ...(parsed.truncated !== undefined ? { truncated: parsed.truncated } : {}),
    ...(parsed.fullOutputPath !== undefined ? { fullOutputPath: parsed.fullOutputPath } : {}),
  };
}

/**
 * Recover Pi reads rejected for null pagination and unwrap structured shell
 * results so unknown tool calls can use their dedicated renderers.
 */
/**
 * 本地补丁：Paseo 0.11 的 Claude provider 把 MCP／未知工具的结果包成 `{ output: <值> }`。
 * 拆开这一层，Paseo、GitHub、Exa 等专用视图才认得 Claude Code 的结果（其他 provider 没有这层包装）。
 */
export function unwrapProviderOutput(value: unknown): unknown {
  return isRecord(value) && Object.keys(value).length === 1 && "output" in value ? value.output : value;
}

export function normalizeToolCallDetail(detail: ToolCallDetail, name?: string): ToolCallDetail {
  if (detail.type === "shell") return shellDetailFromResult(detail);
  if (detail.type !== "unknown") return detail;
  const providerOutput = unwrapProviderOutput(detail.output);
  if (providerOutput !== detail.output) detail = { ...detail, output: providerOutput };
  const input = decodeToolInput(detail.input);
  if (name && normalizePiToolName(name) === "read") {
    const filePath = stringField(input, "path");
    if (!filePath || !input) return detail;
    const { offset, limit } = input;
    if (offset != null && (typeof offset !== "number" || !Number.isFinite(offset))) return detail;
    if (limit != null && (typeof limit !== "number" || !Number.isFinite(limit))) return detail;
    const content = extractPiToolText(detail.output)?.text;
    return {
      type: "read",
      filePath,
      ...(content !== undefined ? { content } : {}),
      ...(typeof offset === "number" ? { offset } : {}),
      ...(typeof limit === "number" ? { limit } : {}),
    };
  }
  const result = parsePiShellResult(detail.output);
  const command =
    stringField(input, "command") ??
    stringField(input, "cmd") ??
    stringField(input, "script") ??
    (result && name ? prettyToolName(name) : undefined);
  if (!command) return detail;
  // Prefer the full structured output, falling back to the model-facing content
  // text for envelopes whose structured result was not persisted (history).
  const output = result?.output ?? extractPiToolText(detail.output)?.text;
  if (!result && output === undefined) return detail;
  return {
    type: "shell",
    command,
    ...(output !== undefined ? { output } : {}),
    ...(result?.exitCode !== undefined ? { exitCode: result.exitCode } : {}),
    ...(result?.truncated !== undefined ? { truncated: result.truncated } : {}),
    ...(result?.fullOutputPath !== undefined ? { fullOutputPath: result.fullOutputPath } : {}),
  };
}

export const PREVIEW_LINES = 20;
export const PREVIEW_CHARS = 4_000;
export const MAX_FORMAT_CHARS = 100_000;
export const MAX_DIFF_CHARS = 100_000;

export interface TextPreview {
  text: string;
  truncated: boolean;
  totalLines: number;
  totalChars: number;
}

export function previewText(
  text: string,
  maxLines = PREVIEW_LINES,
  maxChars = PREVIEW_CHARS,
): TextPreview {
  const lines = text.split("\n");
  const totalLines = lines.length;
  const totalChars = text.length;

  if (totalLines <= maxLines && totalChars <= maxChars) {
    return { text, truncated: false, totalLines, totalChars };
  }

  const candidate = text.slice(0, maxChars + 1);
  const candidateLines = candidate.split("\n");
  let preview = candidateLines.slice(0, maxLines).join("\n").slice(0, maxChars);

  // Guard against splitting a UTF-16 surrogate pair
  const last = preview.charCodeAt(preview.length - 1);
  const next = text.charCodeAt(preview.length);
  if (
    preview.length < text.length &&
    last >= 0xd800 &&
    last <= 0xdbff &&
    next >= 0xdc00 &&
    next <= 0xdfff
  ) {
    preview = preview.slice(0, -1);
  }

  return {
    text: preview,
    truncated: preview.length < text.length,
    totalLines,
    totalChars,
  };
}

/**
 * 0.11.0:「思考行实时跟随」的尾窗：取文本的最后 n 行（不足 n 行返回原文）。与 previewText（头部预览）相对；
 * 消费方 client/activity-details.tsx ReasoningText。渲染量恒定 ≤ n 行。
 */
export function tailLinesOf(text: string, n: number): string {
  const lines = text.split("\n");
  if (lines.length <= n) return text;
  return lines.slice(-n).join("\n");
}

/*
 * 0.5.0：终端输出里的 ANSI 转义序列。命令输出、日志、终端截取常带颜色、光标移动、窗口标题和超链接（OSC 8），
 * 原样显示就是 `[0m`、`[2K`、`]8;;https://…` 这类乱码，手机上尤其难看。思路借鉴 Tidy Timeline（github.com/jegork/paseo-tidy-timeline，
 * MIT）`shared/detect.ts` 的 stripAnsi，这里是自己的实现：一遍线性扫描、没有正则回溯，另外处理被截断的半个序列和单字节（C1）写法。
 * - CSI：`ESC [`（或 U+009B）+ 参数字节 0x30–0x3F + 中间字节 0x20–0x2F + 结束字节 0x40–0x7E：颜色、光标、清行清屏；
 * - OSC：`ESC ]`（或 U+009D）… 以 BEL 或 ST（`ESC \`、U+009C）结尾：窗口标题、超链接；DCS／SOS／PM／APC 同样以 ST 结尾；
 * - 其余 ESC 序列：`ESC ( B` 这类带中间字节的，`ESC 7`、`ESC =`、`ESC c` 这类两个字符的。
 * 不完整的序列只丢掉序列本身：CSI 被截在文本末尾就丢到末尾；中途出现非法字节，丢掉引导符和已读的参数，这个字节照常保留；
 * 没有结尾的 OSC 等字符串序列丢到行尾（换行保留）或下一个 ESC 为止，一个坏序列不会吞掉后面几行。
 * 原文不改：调用方另留一份，「复制原文」用它。
 */
const ESC = 0x1b;
const BEL = 0x07;
const C1_CSI = 0x9b;
const C1_ST = 0x9c;

/** Characters that open an escape sequence: ESC and the C1 forms of CSI, OSC, DCS, SOS, PM and APC. */
function opensEscape(code: number): boolean {
  return code === ESC || code === C1_CSI || code === 0x9d || code === 0x90 || code === 0x98 || code === 0x9e || code === 0x9f;
}

function firstEscape(text: string): number {
  for (let index = 0; index < text.length; index++) if (opensEscape(text.charCodeAt(index))) return index;
  return -1;
}

/** Whether the text holds anything that starts a terminal escape sequence. */
export function hasAnsi(text: string): boolean {
  return firstEscape(text) >= 0;
}

/**
 * Where the escape sequence that starts at `at` ends (exclusive). Negative when it is a complete colour sequence
 * `ESC [ <digits and ;> m`, the only kind the "ansi" highlighter (client/highlight.ts) reads: then its end is `-end`.
 */
function escapeEnd(text: string, at: number): number {
  const length = text.length;
  const code = text.charCodeAt(at);
  let index = at + 1;
  let csi = code === C1_CSI;
  if (code === ESC) {
    if (index >= length) return length;
    const next = text.charCodeAt(index);
    if (next === 0x5b) {
      csi = true;
      index += 1;
    } else if (next === 0x5d || next === 0x50 || next === 0x58 || next === 0x5e || next === 0x5f) {
      index += 1; // ] P X ^ _: a string sequence, read below.
    } else if (next >= 0x20 && next <= 0x2f) {
      // ESC + intermediate bytes + one final byte, e.g. ESC ( B.
      index += 1;
      while (index < length && text.charCodeAt(index) >= 0x20 && text.charCodeAt(index) <= 0x2f) index += 1;
      if (index < length && text.charCodeAt(index) >= 0x30 && text.charCodeAt(index) <= 0x7e) index += 1;
      return index;
    } else if (next >= 0x30 && next <= 0x7e) {
      return index + 1; // Two characters, e.g. ESC 7, ESC =, ESC c.
    } else {
      return index; // A lone ESC: drop it, keep what follows.
    }
  }
  if (csi) {
    let colour = code === ESC;
    while (index < length) {
      const byte = text.charCodeAt(index);
      if (byte < 0x30 || byte > 0x3f) break;
      if (byte !== 0x3b && (byte < 0x30 || byte > 0x39)) colour = false;
      index += 1;
    }
    while (index < length) {
      const byte = text.charCodeAt(index);
      if (byte < 0x20 || byte > 0x2f) break;
      colour = false;
      index += 1;
    }
    if (index >= length) return length; // Cut off at the end of the text.
    const final = text.charCodeAt(index);
    if (final >= 0x40 && final <= 0x7e) return colour && final === 0x6d ? -(index + 1) : index + 1;
    return index; // Broken sequence: the byte that broke it is ordinary text.
  }
  // OSC, DCS, SOS, PM, APC: up to BEL or ST.
  while (index < length) {
    const byte = text.charCodeAt(index);
    if (byte === BEL || byte === C1_ST) return index + 1;
    if (byte === ESC) return index + 1 < length && text.charCodeAt(index + 1) === 0x5c ? index + 2 : index;
    if (byte === 0x0a || byte === 0x0d) return index;
    index += 1;
  }
  return length;
}

/**
 * One pass over `text`: drops every escape sequence, or with `keepColour` keeps complete colour sequences. Stops once
 * `limit` visible characters (UTF-16 units of the text without sequences) are out, leaving later sequences out too.
 */
function scanAnsi(text: string, keepColour: boolean, limit: number): string {
  const first = firstEscape(text);
  if (first < 0) return text.length <= limit ? text : text.slice(0, limit);
  const parts: string[] = [];
  let shown = 0;
  let start = 0;
  let index = first;
  while (index < text.length) {
    if (!opensEscape(text.charCodeAt(index))) {
      index += 1;
      continue;
    }
    if (index > start) {
      const run = index - start;
      if (shown + run >= limit) {
        parts.push(text.slice(start, start + (limit - shown)));
        return parts.join("");
      }
      parts.push(text.slice(start, index));
      shown += run;
    }
    const end = escapeEnd(text, index);
    if (end < 0) {
      if (keepColour) parts.push(text.slice(index, -end));
      index = -end;
    } else {
      index = end;
    }
    start = index;
  }
  if (start < text.length) parts.push(text.slice(start, start + Math.max(0, limit - shown)));
  return parts.join("");
}

/** The text without terminal escape sequences (CSI, OSC and the rest). Text without any comes back as the same string. */
export function stripAnsi(text: string): string {
  return scanAnsi(text, false, Infinity);
}

/**
 * The first `visible` characters of `stripAnsi(raw)` with the colour sequences before them kept: what the "ansi"
 * highlighter colours. Only reads as far into `raw` as it needs.
 */
export function ansiColourPrefix(raw: string, visible: number): string {
  return scanAnsi(raw, true, Math.max(0, visible));
}

/**
 * 0.11.0: `stripAnsi(raw)` from visible character `from` on, `visible` characters of it, with the complete colour
 * sequences before the window replayed (without their text, from the last full reset on) and those inside it kept:
 * what the "ansi" highlighter colours for a tail window. Only reads as far into `raw` as it needs.
 */
export function ansiColourWindow(raw: string, from: number, visible: number): string {
  const end = from + Math.max(0, visible);
  const before: string[] = [];
  const parts: string[] = [];
  let shown = 0;
  let index = 0;
  while (index < raw.length && shown < end) {
    if (opensEscape(raw.charCodeAt(index))) {
      const stop = escapeEnd(raw, index);
      if (stop < 0) {
        const sequence = raw.slice(index, -stop);
        if (shown >= from) parts.push(sequence);
        else {
          // A full reset first (ESC [ m, ESC [ 0 m, ESC [ 0 ; … m) makes every earlier colour irrelevant;
          // a bare reset leaves nothing to replay.
          let digit = 2;
          while (sequence.charCodeAt(digit) === 0x30) digit += 1;
          const after = sequence.charCodeAt(digit);
          if (after === 0x3b || after === 0x6d) before.length = 0;
          if (after !== 0x6d) before.push(sequence);
        }
        index = -stop;
      } else index = stop;
      continue;
    }
    let runEnd = index + 1;
    while (runEnd < raw.length && !opensEscape(raw.charCodeAt(runEnd))) runEnd += 1;
    const low = Math.max(from, shown);
    const high = Math.min(end, shown + runEnd - index);
    if (high > low) parts.push(raw.slice(index + low - shown, index + high - shown));
    shown += runEnd - index;
    index = runEnd;
  }
  return before.join("") + parts.join("");
}

/**
 * 0.11.0: the last `maxLines` lines of `text`, at most `maxChars` characters of them (cut at the start, never inside a
 * UTF-16 surrogate pair): the tail window, the counterpart of previewText's head preview.
 */
export function tailPreviewText(text: string, maxLines = PREVIEW_LINES, maxChars = PREVIEW_CHARS): string {
  let tail = tailLinesOf(text, maxLines);
  if (tail.length > maxChars) {
    tail = tail.slice(tail.length - maxChars);
    const first = tail.charCodeAt(0);
    if (first >= 0xdc00 && first <= 0xdfff) tail = tail.slice(1);
  }
  return tail;
}

export interface OutputView {
  /** Preview of the cleaned text (its counts are of the cleaned text too). */
  preview: TextPreview;
  /** What the box shows: the head preview, the tail window, or all of the cleaned text. */
  shown: string;
  /** What goes to the highlighter: `shown`, or for "ansi" the same characters with their colour sequences. */
  highlight: string;
  /** 0.11.0: lines of the whole text before `shown` (non-zero only for a tail window), for line numbers. */
  start: number;
}

/**
 * 0.5.0：输出框显示什么。预览和「展开全部」都从整份原文清理后的文本里取（不是把截断的预览再清理一遍），
 * 计数也按清理后的文本；`colours` 时把颜色序列留给 ansi 高亮，显示出来的字符不变。`clean` 是 `stripAnsi(raw)`。
 * 0.11.0：`tail`（跟随最新输出、行在运行中）时截断的输出显示尾窗——同样从整份清理后的文本里取最后
 * PREVIEW_LINES 行（至多 PREVIEW_CHARS 字符），高亮也是这一段；「展开全部」照旧显示全文。
 */
export function outputView(raw: string, clean: string, showAll: boolean, colours: boolean, trimFinalNewline = true, tail = false): OutputView {
  const full = trimFinalNewline ? clean.replace(/\r?\n$/, "") : clean;
  const preview = previewText(full);
  if (tail && !showAll && preview.truncated) {
    const shown = tailPreviewText(full);
    const from = full.length - shown.length;
    const start = preview.totalLines - shown.split("\n").length;
    const highlight = colours && clean !== raw ? ansiColourWindow(raw, from, shown.length) : shown;
    return { preview, shown, highlight, start };
  }
  const shown = showAll ? full : preview.text;
  const highlight = colours && clean !== raw ? ansiColourPrefix(raw, shown.length) : shown;
  return { preview, shown, highlight, start: 0 };
}

function looksLikeJson(source: string): boolean {
  return /^\s*[[{"]/.test(source.slice(0, 256));
}

export interface JsonFormat {
  text: string | null;
  limited: boolean;
}

/** Change whitespace only. Preserve large numbers, key order, duplicate keys and escapes. */
export function formatJson(source: string): JsonFormat {
  if (source.length > MAX_FORMAT_CHARS || !source.trim()) {
    return { text: null, limited: source.length > MAX_FORMAT_CHARS && looksLikeJson(source) };
  }
  try {
    JSON.parse(source);
  } catch {
    return { text: null, limited: false };
  }
  const tokens = source.match(/"(?:\\[\s\S]|[^"\\])*"|[{}[\],:]|[^\s{}[\],:]+/g) ?? [];
  let depth = 0;
  const out: string[] = [];
  let length = 0;
  const push = (value: string) => {
    out.push(value);
    length += value.length;
  };
  const line = () => push("\n" + "  ".repeat(Math.min(depth, 40)));
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token === "{" || token === "[") {
      push(token);
      depth += 1;
      if (tokens[index + 1] !== "}" && tokens[index + 1] !== "]") line();
    } else if (token === "}" || token === "]") {
      depth -= 1;
      if (tokens[index - 1] !== "{" && tokens[index - 1] !== "[") line();
      push(token);
    } else if (token === ",") {
      push(token);
      line();
    } else if (token === ":") {
      push(": ");
    } else {
      push(token);
    }
    if (length > MAX_FORMAT_CHARS) return { text: null, limited: true };
  }
  return { text: out.join(""), limited: false };
}

export function prettyJson(source: string): string | null {
  return formatJson(source).text;
}

export function extractCodeInput(
  toolName: string,
  value: unknown,
): { code: string; language: string } | undefined {
  let decoded = value;
  if (typeof value === "string" && value.length <= 1_000_000) {
    try {
      decoded = JSON.parse(value);
    } catch {
      // may be literal JS
    }
  }
  const record =
    decoded !== null && typeof decoded === "object" && !Array.isArray(decoded)
      ? (decoded as Record<string, unknown>)
      : undefined;
  const name = toolName
    .trim()
    .toLowerCase()
    .replace(/^(?:functions|tools)\./, "")
    .replace(/^mcp__.*?__/, "")
    .replace(/^mcp_/, "");

  const codeTool = ["exec", "mcpscript", "mcp_script", "run_script"].includes(name);
  if (codeTool) {
    const code =
      record?.code ??
      (typeof decoded === "string" && !decoded.slice(0, 256).trimStart().startsWith("{")
        ? decoded
        : undefined);
    if (typeof code === "string") {
      return { code, language: "javascript" };
    }
  }

  if (name === "evaluate_browser" || name === "browser_evaluate") {
    const code = record?.expression ?? record?.code;
    if (typeof code === "string") {
      return { code, language: "javascript" };
    }
  }

  return undefined;
}

export type ApplyPatchOperation = "add" | "delete" | "update";

export interface ApplyPatchEdit {
  filePath: string;
  operation: ApplyPatchOperation;
  unifiedDiff: string;
  oldString?: string;
  newString?: string;
}

function parseJsonString(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

function applyPatchInput(value: unknown): string | undefined {
  if (typeof value === "string") {
    const parsed = parseJsonString(value);
    return parsed === value ? value : applyPatchInput(parsed);
  }
  if (!isRecord(value)) return undefined;
  if (value.input !== undefined) {
    const nestedInput = applyPatchInput(value.input);
    if (nestedInput) return nestedInput;
  }
  for (const key of ["input", "patch", "patchText"]) {
    if (typeof value[key] === "string") return value[key];
  }
  return undefined;
}

function applyPatchToolName(name: string): boolean {
  const normalized = name
    .trim()
    .toLowerCase()
    .replace(/^(?:functions|tools)\./, "")
    .replace(/^mcp__.*?__/, "")
    .replace(/^mcp_/, "");
  // OpenCode names its apply-patch tool "patch"; Codex and other harnesses use
  // "apply_patch"/"apply-patch". Any tool that does not carry a recognizable
  // patch payload falls back to the generic renderer downstream.
  return normalized === "apply_patch" || normalized === "apply-patch" || normalized === "patch";
}

function patchInputEdits(input: string): ApplyPatchEdit[] {
  const lines = input.replace(/\r\n?/g, "\n").split("\n");
  const edits: ApplyPatchEdit[] = [];
  let index = 0;
  while (index < lines.length) {
    const header = lines[index]?.match(/^\*\*\* (Add|Delete|Update) File: (.+)$/);
    if (!header?.[1] || !header[2]) {
      index++;
      continue;
    }

    const operation = header[1].toLowerCase() as ApplyPatchOperation;
    const filePath = header[2];
    index++;
    const diffLines: string[] = [];
    let moveTo: string | undefined;
    while (index < lines.length && !lines[index]?.match(/^\*\*\* (?:Add|Delete|Update) File: /)) {
      const line = lines[index] ?? "";
      const move = line.match(/^\*\*\* Move to: (.+)$/);
      if (move?.[1]) {
        // OpenCode renames via `*** Update File: <from>` followed by `*** Move to: <to>`.
        // Render the change against the destination, matching the structured metadata.
        moveTo = move[1].trim();
      } else if (operation === "add" && line.startsWith("+")) {
        diffLines.push(`+${line.slice(1)}`);
      } else if (operation === "update") {
        if (line.startsWith("@@")) diffLines.push(line);
        else if (line.startsWith("+") || line.startsWith("-") || line.startsWith(" ")) diffLines.push(line);
      }
      index++;
    }
    edits.push({ filePath: moveTo ?? filePath, operation, unifiedDiff: diffLines.join("\n") });
  }
  return edits;
}

/**
 * Whether a unified-diff line is a `---`/`+++` file header. Once a hunk has
 * started, such a line is content (a removed `-- x` renders as `--- x`), so
 * only lines before the first `@@` count. Diffs with no hunk header at all
 * keep treating them as headers.
 */
function isDiffFileHeader(line: string, index: number, firstHunk: number): boolean {
  return (line.startsWith("---") || line.startsWith("+++")) && (firstHunk === -1 || index < firstHunk);
}

/**
 * Reduce a unified diff (or a single `diff --git` section) to the lines worth
 * rendering: hunk headers plus addition, deletion, and context lines, with
 * file headers removed.
 */
function unifiedDiffBody(diff: string): string {
  const lines = diff.replace(/\r\n?/g, "\n").split("\n");
  const firstHunk = lines.findIndex((line) => line.startsWith("@@"));
  return lines
    .filter((line, index) => !isDiffFileHeader(line, index, firstHunk))
    .filter((line) => line.startsWith("@@") || line.startsWith("+") || line.startsWith("-") || line.startsWith(" "))
    .join("\n");
}

function unifiedDiffEdits(unifiedDiff: string, firstFilePath?: string): ApplyPatchEdit[] {
  const sections = unifiedDiff
    .replace(/\r\n?/g, "\n")
    .split(/(?=^diff --git )/m)
    .filter((section) => section.trim());
  const edits: ApplyPatchEdit[] = [];
  for (const [index, section] of sections.entries()) {
    const plusHeader = section.match(/^\+\+\+ (?:b\/)?(.+)$/m)?.[1];
    const minusHeader = section.match(/^--- (?:a\/)?(.+)$/m)?.[1];
    const operation: ApplyPatchOperation = plusHeader === "/dev/null" ? "delete" : minusHeader === "/dev/null" ? "add" : "update";
    const filePath = index === 0 && firstFilePath ? firstFilePath : operation === "delete" ? minusHeader : plusHeader ?? minusHeader;
    if (!filePath || filePath === "/dev/null") continue;
    edits.push({ filePath, operation, unifiedDiff: unifiedDiffBody(section) });
  }
  return edits;
}

function normalizePatchOperation(value: unknown): ApplyPatchOperation | undefined {
  switch (value) {
    case "add":
    case "added":
    case "create":
    case "created":
      return "add";
    case "delete":
    case "deleted":
    case "remove":
    case "removed":
      return "delete";
    case "update":
    case "updated":
    case "modify":
    case "modified":
      return "update";
    default:
      return undefined;
  }
}

/**
 * OpenCode's built-in `patch` tool reports one structured entry per affected
 * file in `metadata.files` (`{ file, patch, additions, deletions, status }`).
 * Prefer it over re-parsing `patchText`: it carries an accurate per-file
 * unified diff and is not affected by raw-text truncation.
 */
function patchMetadataEdits(value: unknown): ApplyPatchEdit[] {
  if (!isRecord(value)) return [];
  for (const candidate of [value, value.metadata, value.details, value.result]) {
    if (!isRecord(candidate) || !Array.isArray(candidate.files)) continue;
    const edits = candidate.files.flatMap((file): ApplyPatchEdit[] => {
      if (!isRecord(file)) return [];
      const filePath =
        typeof file.file === "string"
          ? file.file
          : typeof file.relativePath === "string"
            ? file.relativePath
            : typeof file.filePath === "string"
              ? file.filePath
              : undefined;
      const operation = normalizePatchOperation(file.status) ?? normalizePatchOperation(file.type);
      if (!filePath || !operation) return [];
      const diff = typeof file.patch === "string" ? file.patch : typeof file.diff === "string" ? file.diff : undefined;
      if (diff === undefined) return [];
      return [{ filePath, operation, unifiedDiff: unifiedDiffBody(diff) }];
    });
    if (edits.length > 0) return edits;
  }
  return [];
}

function previewDiffToUnifiedDiff(diff: string): string {
  return diff
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((line, index, lines) => !(index === lines.length - 1 && line === ""))
    .map((line) => {
      const match = line.match(/^([+\- ])\s*\d+\s(.*)$/);
      return match?.[1] && match[2] !== undefined ? `${match[1]}${match[2]}` : line;
    })
    .join("\n");
}

function patchPreviewEdits(value: unknown): ApplyPatchEdit[] {
  if (!isRecord(value)) return [];
  const nested = [value, value.details, value.result].find((candidate) => {
    if (!isRecord(candidate)) return false;
    return isRecord(candidate.preview) || (isRecord(candidate.details) && isRecord(candidate.details.preview));
  });
  if (!isRecord(nested)) return [];
  const details = isRecord(nested.details) ? nested.details : nested;
  const preview = isRecord(details.preview) ? details.preview : undefined;
  const files = preview && Array.isArray(preview.files) ? preview.files : undefined;
  if (!files) return [];

  return files.flatMap((file): ApplyPatchEdit[] => {
    if (!isRecord(file) || typeof file.filePath !== "string") return [];
    const operation = file.operation;
    if (operation !== "add" && operation !== "delete" && operation !== "update") return [];
    return [{
      filePath: file.filePath,
      operation,
      unifiedDiff: typeof file.diff === "string" ? previewDiffToUnifiedDiff(file.diff) : "",
    }];
  });
}

export function extractApplyPatchEdits(
  input: unknown,
  output: unknown,
  metadata?: unknown,
): ApplyPatchEdit[] {
  const metadataEdits = patchMetadataEdits(metadata);
  if (metadataEdits.length > 0) return metadataEdits;
  const outputEdits = patchPreviewEdits(output);
  if (outputEdits.length > 0) return outputEdits;
  if (isRecord(input) && input.type === "edit" && typeof input.unifiedDiff === "string") {
    return unifiedDiffEdits(input.unifiedDiff, typeof input.filePath === "string" ? input.filePath : undefined);
  }
  const inputText = applyPatchInput(input);
  if (inputText) {
    const parsed = patchInputEdits(inputText);
    if (parsed.length > 0) return parsed;
    if (inputText.includes("diff --git ")) return unifiedDiffEdits(inputText);
  }
  if (typeof output === "string" && output.includes("diff --git ")) return unifiedDiffEdits(output);
  return [];
}

export function isApplyPatchTool(toolName: string): boolean {
  return applyPatchToolName(toolName);
}

const MAX_OMP_EDIT_FILES = 64;

export function isOmpEditTool(toolName: string): boolean {
  return normalizePiToolName(toolName) === "edit";
}

function ompEditPath(raw: string): string | undefined {
  const value = raw.trim();
  if (!value) return undefined;
  if (value.startsWith('"')) {
    const parsed = parseJsonString(value);
    return typeof parsed === "string" && parsed ? parsed : undefined;
  }
  // OMP rejects `@@:open path all`; `@@:repn` is the way to replace every match.
  return /(?:^|\s)all$/i.test(value) ? undefined : value;
}

function ompEditFromRecord(entry: Record<string, unknown>): ApplyPatchEdit | undefined {
  const filePathValue = entry.path ?? entry.filePath ?? entry.file;
  if (typeof filePathValue !== "string" || !filePathValue.trim()) return undefined;
  const operation =
    normalizePatchOperation(entry.op) ??
    normalizePatchOperation(entry.operation) ??
    normalizePatchOperation(entry.type) ??
    normalizePatchOperation(entry.kind) ??
    "update";
  const unifiedDiff =
    typeof entry.diff === "string"
      ? entry.diff
      : typeof entry.unifiedDiff === "string"
        ? entry.unifiedDiff
        : "";
  const oldString =
    typeof entry.oldText === "string"
      ? entry.oldText
      : typeof entry.oldString === "string"
        ? entry.oldString
        : undefined;
  const newString =
    typeof entry.newText === "string"
      ? entry.newText
      : typeof entry.newString === "string"
        ? entry.newString
        : undefined;
  return {
    filePath: filePathValue.trim(),
    operation,
    unifiedDiff,
    ...(oldString !== undefined ? { oldString } : {}),
    ...(newString !== undefined ? { newString } : {}),
  };
}

function ompResultEditEdits(output: unknown): ApplyPatchEdit[] {
  let decoded = unwrapProviderOutput(output);
  if (typeof decoded === "string" && decoded.trimStart().startsWith("{") && decoded.length <= 1_000_000) {
    const parsed = parseJsonString(decoded);
    if (isRecord(parsed)) decoded = parsed;
  }
  const candidates: Record<string, unknown>[] = [];
  const addCandidate = (value: unknown) => {
    if (isRecord(value) && !candidates.includes(value)) candidates.push(value);
  };
  addCandidate(decoded);
  if (isRecord(decoded)) {
    addCandidate(decoded.details);
    addCandidate(decoded.result);
    if (isRecord(decoded.details)) {
      addCandidate(decoded.details.result);
    }
  }
  for (const candidate of candidates) {
    if (Array.isArray(candidate.perFileResults)) {
      const edits = candidate.perFileResults.flatMap((entry) => {
        if (!isRecord(entry)) return [];
        const edit = ompEditFromRecord(entry);
        return edit ? [edit] : [];
      });
      if (edits.length > 0) return edits.length > MAX_OMP_EDIT_FILES ? [] : edits;
    }
    const single = ompEditFromRecord(candidate);
    if (single) return [single];
  }
  return [];
}

function ompInputEditEdits(input: unknown): ApplyPatchEdit[] {
  const text = applyPatchInput(input);
  if (!text || !text.includes("@@:open")) return [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (lines.at(-1) === "") lines.pop();

  const edits: ApplyPatchEdit[] = [];
  const escapedHeader = /^\\+@@:/;
  const escapedEndPatch = /^\\+\*{3}[ \t][ \t\r\f]*end[ \t\r\f]+patch[ \t\r\f]*$/i;
  const endPatch = /^\*{3}[ \t][ \t\r\f]*end[ \t\r\f]+patch[ \t\r\f]*$/i;
  let current: { filePath: string; hunks: string[] } | undefined;
  let find: string[] | undefined;
  let action: "replace" | "insert" | undefined;
  let body: string[] | undefined;

  const flushHunk = () => {
    if (current && action) {
      const oldLines = action === "replace" ? (find ?? []) : [];
      const newLines = body ?? [];
      if (oldLines.length > 0 || newLines.length > 0) {
        current.hunks.push("@@");
        for (const line of oldLines) current.hunks.push(`-${line}`);
        for (const line of newLines) current.hunks.push(`+${line}`);
      }
    }
    find = undefined;
    action = undefined;
    body = undefined;
  };

  const flushFile = () => {
    flushHunk();
    if (!current) return;
    edits.push({ filePath: current.filePath, operation: "update", unifiedDiff: current.hunks.join("\n") });
    current = undefined;
  };

  for (const line of lines) {
    if (line === "@@:open" || line.startsWith("@@:open ")) {
      flushFile();
      const filePath = line.startsWith("@@:open ") ? ompEditPath(line.slice(8)) : undefined;
      current = filePath ? { filePath, hunks: [] } : undefined;
      continue;
    }
    if (line === "@@:find") {
      flushHunk();
      find = [];
      continue;
    }
    if (line === "@@:rep" || line === "@@:repn" || line === "@@:before" || line === "@@:after") {
      if (action) flushHunk();
      action = line === "@@:rep" || line === "@@:repn" ? "replace" : "insert";
      body = [];
      continue;
    }
    if (line.startsWith("@@:")) {
      flushHunk();
      continue;
    }
    if (endPatch.test(line)) continue;
    const content = escapedHeader.test(line) || escapedEndPatch.test(line) ? line.slice(1) : line;
    if (action) body?.push(content);
    else if (find) find.push(content);
  }
  flushFile();
  return edits.length > MAX_OMP_EDIT_FILES ? [] : edits;
}

/**
 * Files changed by OMP's batch `edit` tool (input `@@:open path` sections). Paseo's OMP mapper recognizes a single-file
 * result from its top-level `path`, but leaves multi-file results as an unknown tool call: the result then carries one
 * entry per file under `details.perFileResults`, while the input lists the files and their find/rep hunks.
 */
export function extractOmpEditEdits(input: unknown, output: unknown): ApplyPatchEdit[] {
  const fromResult = ompResultEditEdits(output);
  if (fromResult.length > 0) return fromResult;
  return ompInputEditEdits(input);
}

export function diffStatsFromUnifiedDiff(unifiedDiff: string): DiffStats {
  let additions = 0;
  let deletions = 0;
  const lines = unifiedDiff.replace(/\r/g, "").split("\n");
  const firstHunk = lines.findIndex((line) => line.startsWith("@@"));
  for (const [index, line] of lines.entries()) {
    if (line.startsWith("@@") || isDiffFileHeader(line, index, firstHunk)) continue;
    if (line.startsWith("+")) additions += 1;
    else if (line.startsWith("-")) deletions += 1;
  }
  return { additions, deletions };
}

function splitDiffLines(text: string): { lines: string[]; hasTrailingNewline: boolean } {
  const normalized = text.replace(/\r/g, "");
  if (!normalized) return { lines: [], hasTrailingNewline: false };
  const hasTrailingNewline = normalized.endsWith("\n");
  const rawLines = normalized.split("\n");
  if (hasTrailingNewline) rawLines.pop();
  return { lines: rawLines, hasTrailingNewline };
}

/** Above either bound the line diff falls back to "every old line removed, every new line added" (too coarse to count). */
const LINE_DIFF_MAX_CELLS = 500_000;
const LINE_DIFF_MAX_LINES = 2500;

function computeLineDiff(oldText: string, newText: string): DiffLine[] {
  if (oldText.length + newText.length > MAX_DIFF_CHARS) {
    return [
      ...(oldText ? [{ kind: "remove" as const, text: t("sharedPresentation.oldContents", { count: oldText.length.toLocaleString() }) }] : []),
      ...(newText ? [{ kind: "add" as const, text: t("sharedPresentation.newContents", { count: newText.length.toLocaleString() }) }] : []),
    ];
  }

  const { lines: oldLines, hasTrailingNewline: oldHasNewline } = splitDiffLines(oldText);
  const { lines: newLines, hasTrailingNewline: newHasNewline } = splitDiffLines(newText);
  const m = oldLines.length;
  const n = newLines.length;

  if (m === 0 && n === 0) return [];
  if (m === 0) return newLines.map((text) => ({ kind: "add", text }));
  if (n === 0) return oldLines.map((text) => ({ kind: "remove", text }));

  // Trim common prefix
  let start = 0;
  while (start < m && start < n && oldLines[start] === newLines[start]) {
    start++;
  }

  // Trim common suffix
  let oldEnd = m - 1;
  let newEnd = n - 1;
  while (oldEnd >= start && newEnd >= start && oldLines[oldEnd] === newLines[newEnd]) {
    oldEnd--;
    newEnd--;
  }

  // If all lines matched but newline termination changed, mark the last line as updated
  if (start >= m && start >= n && oldHasNewline !== newHasNewline) {
    const lastLine = oldLines[m - 1] ?? "";
    const prefix = oldLines.slice(0, m - 1).map((text) => ({ kind: "context" as const, text }));
    return [...prefix, { kind: "remove", text: lastLine }, { kind: "add", text: lastLine }];
  }

  const prefix: DiffLine[] = oldLines.slice(0, start).map((text) => ({ kind: "context", text }));
  const suffix: DiffLine[] = oldLines.slice(oldEnd + 1).map((text) => ({ kind: "context", text }));

  const trimmedOld = oldLines.slice(start, oldEnd + 1);
  const trimmedNew = newLines.slice(start, newEnd + 1);

  const tM = trimmedOld.length;
  const tN = trimmedNew.length;

  if (tM === 0 && tN === 0) return prefix.concat(suffix);

  // If the trimmed region is oversized, fall back to coarse replacement to protect memory
  if (tM * tN > LINE_DIFF_MAX_CELLS || tM + tN > LINE_DIFF_MAX_LINES) {
    const fallback: DiffLine[] = [
      ...trimmedOld.map((text) => ({ kind: "remove" as const, text })),
      ...trimmedNew.map((text) => ({ kind: "add" as const, text })),
    ];
    return prefix.concat(fallback, suffix);
  }

  const dp: number[][] = Array.from({ length: tM + 1 }, () =>
    Array.from({ length: tN + 1 }, () => 0),
  );
  for (let i = 0; i < tM; i++) {
    for (let j = 0; j < tN; j++) {
      if (trimmedOld[i] === trimmedNew[j]) {
        dp[i + 1][j + 1] = dp[i][j] + 1;
      } else {
        dp[i + 1][j + 1] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const middle: DiffLine[] = [];
  let i = tM;
  let j = tN;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && trimmedOld[i - 1] === trimmedNew[j - 1]) {
      middle.push({ kind: "context", text: trimmedOld[i - 1] });
      i--;
      j--;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      middle.push({ kind: "add", text: trimmedNew[j - 1] });
      j--;
    } else if (i > 0) {
      middle.push({ kind: "remove", text: trimmedOld[i - 1] });
      i--;
    }
  }

  return prefix.concat(middle.reverse(), suffix);
}

function countLines(value: string): number {
  if (!value) return 0;
  const lines = value.replace(/\r/g, "").split("\n");
  return lines.at(-1) === "" ? lines.length - 1 : lines.length;
}

export function diffStatsFromStrings(oldString: string, newString: string): DiffStats {
  if (oldString.length + newString.length > MAX_DIFF_CHARS) {
    return { additions: countLines(newString), deletions: countLines(oldString) };
  }
  let additions = 0;
  let deletions = 0;
  for (const line of computeLineDiff(oldString, newString)) {
    if (line.kind === "add") additions += 1;
    else if (line.kind === "remove") deletions += 1;
  }
  return { additions, deletions };
}

const DIFF_CONTEXT_LINES = 3;

function focusDiffChanges(lines: DiffLine[], contextLines = DIFF_CONTEXT_LINES): DiffLine[] {
  const changedIndexes = lines.flatMap((line, index) =>
    line.kind === "add" || line.kind === "remove" ? [index] : [],
  );
  if (changedIndexes.length === 0) return lines;

  const ranges: Array<{ start: number; end: number }> = [];
  for (const changedIndex of changedIndexes) {
    const range = {
      start: Math.max(0, changedIndex - contextLines),
      end: Math.min(lines.length, changedIndex + contextLines + 1),
    };
    const previous = ranges[ranges.length - 1];
    if (previous && range.start <= previous.end) {
      previous.end = Math.max(previous.end, range.end);
    } else {
      ranges.push(range);
    }
  }

  const focused: DiffLine[] = [];
  for (const [index, range] of ranges.entries()) {
    if (index > 0) focused.push({ kind: "meta", text: "…" });
    if (range.start > 0 && index === 0) focused.push({ kind: "meta", text: "…" });
    focused.push(...lines.slice(range.start, range.end));
    if (range.end < lines.length && index === ranges.length - 1) {
      focused.push({ kind: "meta", text: "…" });
    }
  }
  return focused;
}

/**
 * The unified diff text when it carries content. Blank diffs (empty or
 * whitespace-only) count as absent so valid old/new strings are used instead.
 * An empty unifiedDiff must never shadow real string content into +0/-0.
 */
export function effectiveUnifiedDiff(detail: Extract<ToolCallDetail, { type: "edit" }>): string | undefined {
  const diff = detail.unifiedDiff;
  if (diff === undefined || diff.trim() === "") return undefined;
  return diff;
}

/**
 * Drop everything before the first hunk header. opencode patches start with
 * `Index:` / `=====` / `---` / `+++` preamble lines that would otherwise render
 * as context; `\ No newline at end of file` markers are dropped too.
 */
function opencodePatchBody(patch: string): string | undefined {
  const lines = patch.replace(/\r\n?/g, "\n").split("\n");
  const firstHunk = lines.findIndex((line) => line.startsWith("@@"));
  if (firstHunk === -1) return undefined;
  const body = lines.slice(firstHunk).filter((line) => !line.startsWith("\\"));
  if (body.at(-1) === "") body.pop();
  return body.join("\n");
}

function nonBlankString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

/**
 * The unified patch for an opencode edit, read from tool-call `metadata`.
 * opencode v2 (2.0.x) reports `metadata.files[{file, patch, additions,
 * deletions}]`; older shapes used `metadata.filediff.patch` and `metadata.diff`.
 */
function opencodeMetadataPatch(metadata: unknown, filePath: string): string | undefined {
  if (!isRecord(metadata)) return undefined;
  if (Array.isArray(metadata.files)) {
    const files = metadata.files.filter(isRecord);
    const match = files.find((file) => file.file === filePath) ?? (files.length === 1 ? files[0] : undefined);
    const patch = nonBlankString(match?.patch);
    if (patch) return patch;
  }
  if (isRecord(metadata.filediff)) {
    const patch = nonBlankString(metadata.filediff.patch);
    if (patch) return patch;
  }
  return nonBlankString(metadata.diff);
}

/**
 * Fill `detail.unifiedDiff` from opencode tool-call metadata when the daemon
 * did not put a diff on the detail (Paseo's v2 translator only reads
 * `metadata.filediff`/`diff`, and opencode 2.0.x emits `metadata.files[]`).
 * A diff already on the detail always wins; anything else is returned as-is so
 * the old/new string fallback and the payload-less handling below still apply.
 */
export function withMetadataEditDiff<T extends { detail: ToolCallDetail; metadata?: unknown }>(item: T): T {
  const detail = item.detail;
  if (detail.type !== "edit" || effectiveUnifiedDiff(detail) !== undefined) return item;
  const patch = opencodeMetadataPatch(item.metadata, detail.filePath);
  const unifiedDiff = patch ? opencodePatchBody(patch) : undefined;
  if (!unifiedDiff) return item;
  return { ...item, detail: { ...detail, unifiedDiff } };
}

/**
 * Whether an edit detail carries any diff payload. Completed opencode edits
 * can still arrive with only a filePath (no diff on the detail, no usable
 * metadata); presentation must omit stats and diff claims for those instead of
 * reporting misleading +0/-0 counts.
 */
export function hasEditDiffContent(detail: Extract<ToolCallDetail, { type: "edit" }>): boolean {
  return (
    effectiveUnifiedDiff(detail) !== undefined ||
    detail.oldString !== undefined ||
    detail.newString !== undefined
  );
}

/** Comparable diff size for budget checks; blank diffs fall back to old/new. */
export function editDiffContentSize(detail: Extract<ToolCallDetail, { type: "edit" }>): number {
  const unifiedDiff = effectiveUnifiedDiff(detail);
  if (unifiedDiff !== undefined) return unifiedDiff.length;
  return (detail.oldString?.length ?? 0) + (detail.newString?.length ?? 0);
}

/**
 * 0.8.0: whether Paseo cut this diff short (`truncateDiffText`: the first 12,000 characters, then a line
 * `...[truncated N chars]`). Only the tail is looked at.
 */
export function isHostTruncatedDiff(text: string): boolean {
  return /\n\.\.\.\[truncated \d{1,12} chars\]\s*$/.test(text.slice(-80));
}

/** 0.8.0: whether `computeLineDiff` would fall back to counting every changed-region line as removed and added. */
export function isCoarseLineDiff(oldText: string, newText: string): boolean {
  if (oldText.length + newText.length > MAX_DIFF_CHARS) return true;
  const before = splitDiffLines(oldText).lines;
  const after = splitDiffLines(newText).lines;
  if (before.length === 0 || after.length === 0) return false;
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let oldEnd = before.length - 1;
  let newEnd = after.length - 1;
  while (oldEnd >= start && newEnd >= start && before[oldEnd] === after[newEnd]) {
    oldEnd--;
    newEnd--;
  }
  const removedSpan = Math.max(0, oldEnd - start + 1);
  const addedSpan = Math.max(0, newEnd - start + 1);
  return removedSpan * addedSpan > LINE_DIFF_MAX_CELLS || removedSpan + addedSpan > LINE_DIFF_MAX_LINES;
}

/**
 * 0.8.0: an edit's lines added and removed when they are known exactly; null when its diff was cut short (by Paseo or
 * the size cap) or is too big to compare line by line. Rows and fold summaries show no count then, rather than a wrong one.
 */
export function exactDiffStatsForDetail(detail: Extract<ToolCallDetail, { type: "edit" }>): DiffStats | null {
  const unifiedDiff = effectiveUnifiedDiff(detail);
  if (unifiedDiff !== undefined) {
    return unifiedDiff.length > MAX_DIFF_CHARS || isHostTruncatedDiff(unifiedDiff) ? null : diffStatsFromUnifiedDiff(unifiedDiff);
  }
  if (!hasEditDiffContent(detail)) return null;
  const oldString = detail.oldString ?? "";
  const newString = detail.newString ?? "";
  return isCoarseLineDiff(oldString, newString) ? null : diffStatsFromStrings(oldString, newString);
}

export function diffStatsForDetail(detail: Extract<ToolCallDetail, { type: "edit" }>): DiffStats {
  const unifiedDiff = effectiveUnifiedDiff(detail);
  if (unifiedDiff !== undefined) return diffStatsFromUnifiedDiff(unifiedDiff);
  return diffStatsFromStrings(detail.oldString ?? "", detail.newString ?? "");
}

export function diffLinesForDetail(detail: Extract<ToolCallDetail, { type: "edit" }>): DiffLine[] {
  const unifiedDiff = effectiveUnifiedDiff(detail);
  const size = unifiedDiff?.length ?? ((detail.oldString?.length ?? 0) + (detail.newString?.length ?? 0));
  if (size > MAX_DIFF_CHARS) {
    return [
      ...(detail.oldString ? [{ kind: "remove" as const, text: t("sharedPresentation.oldContents", { count: detail.oldString.length.toLocaleString() }) }] : []),
      ...(detail.newString ? [{ kind: "add" as const, text: t("sharedPresentation.newContents", { count: detail.newString.length.toLocaleString() }) }] : []),
    ];
  }

  if (unifiedDiff !== undefined) {
    const rawLines = unifiedDiff.replace(/\r/g, "").split("\n");
    const firstHunk = rawLines.findIndex((line) => line.startsWith("@@"));
    const lines: DiffLine[] = [];
    for (const [index, line] of rawLines.entries()) {
      if (index === rawLines.length - 1 && line === "") continue;
      if (isDiffFileHeader(line, index, firstHunk)) {
        // The file path is already in the row title; hide headers that precede
        // a hunk. Without any hunk header, keep them as meta rows.
        if (firstHunk === -1) lines.push({ kind: "meta", text: line });
      } else if (line.startsWith("@@")) lines.push({ kind: "meta", text: line });
      else if (line.startsWith("+")) lines.push({ kind: "add", text: line.slice(1) });
      else if (line.startsWith("-")) lines.push({ kind: "remove", text: line.slice(1) });
      else if (line.startsWith(" ")) lines.push({ kind: "context", text: line.slice(1) });
      else lines.push({ kind: "context", text: line });
    }
    return focusDiffChanges(lines);
  }

  return focusDiffChanges(computeLineDiff(detail.oldString ?? "", detail.newString ?? ""));
}

function shellSummary(detail: Extract<ToolCallDetail, { type: "shell" }>): string | undefined {
  return compactText(detail.command);
}

/**
 * Remove a leading `cd <cwd> &&` (or `;`) hop from a shell command title.
 * Agents often prefix commands with `cd <session-cwd> && ...`; the directory
 * hop adds noise to one-line titles, so drop it when it targets `cwd`.
 * Returns the input unchanged when there is nothing to strip.
 */
export function stripLeadingCwdCd(command: string, cwd?: string | null): string {
  if (!cwd || !command) {
    return command;
  }
  const match = command.match(/^\s*cd\s+(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|(\S+))\s*(?:&&|;)\s*([\s\S]*)$/);
  if (!match) {
    return command;
  }
  const rawTarget = match[1] ?? match[2] ?? match[3] ?? "";
  // 本地补丁（codex-vivid-F1）：线性去掉结尾斜杠（shared/text-scan.ts）。
  const normalizedTarget = trimTrailingSlashes(rawTarget.replace(/\\/g, "/"));
  const normalizedCwd = trimTrailingSlashes(cwd.replace(/\\/g, "/"));
  if (!normalizedTarget || normalizedTarget !== normalizedCwd) {
    return command;
  }
  const rest = (match[4] ?? "").trim();
  return rest ? rest : command;
}

function detailFilePath(detail: ToolCallDetail): string | undefined {
  if (detail.type === "read" || detail.type === "edit" || detail.type === "write") {
    return detail.filePath || undefined;
  }
  return undefined;
}

/**
 * Whether a `read` tool call targeted a directory rather than a file.
 * The opencode `read` tool returns directory listings with content prefixed
 * by "Read directory ..."; a trailing slash on the path is also a signal.
 */
export function isDirectoryRead(filePath: string | undefined, content: string | undefined): boolean {
  if (filePath && /[/\\]$/.test(filePath.trim())) return true;
  if (content) {
    const normalized = content.trimStart().toLowerCase();
    if (normalized.startsWith("read directory")) return true;
  }
  return false;
}

function firstCodeLine(code: string): string | undefined {
  const line = code.split("\n").find((entry) => entry.trim());
  return line ? compactText(line.trim(), 120) : undefined;
}

/** Header for Opencode v2 Code Mode `execute`: discovery vs inner tool calls. */
export function resolveCodeModePresentation(input: unknown, output: unknown): ToolCallPresentation {
  const code = extractCodeModeCode(input);
  const parsed = code ? parseCodeModeCalls(code) : { calls: [] };
  const catalog = parseCodeModeCatalog(output);
  const searchQuery = parsed.searchQuery;

  if ((searchQuery || parsed.calls.length === 0) && catalog) {
    return {
      category: "search",
      icon: "Search",
      label: "Search Tools",
      summary: searchQuery ? compactText(searchQuery, 120) : t("sharedPresentation.toolsCount", { count: catalog.items.length }),
    };
  }

  if (parsed.calls.length === 1) {
    const call = parsed.calls[0];
    if (!call) {
      return { category: "agent", icon: "SquareTerminal", label: "Code Mode" };
    }
    const exaKind = exaToolKind(call.path);
    if (exaKind) {
      return {
        category: exaKind === "agent" ? "agent" : "search",
        icon: exaToolIcon(exaKind),
        label: exaToolLabel(exaKind),
        summary: call.query ? compactText(call.query, 120) : exaToolSummary(exaKind, { query: call.query }),
      };
    }
    const githubKind = githubToolKind(call.path);
    if (githubKind) {
      return {
        category: "search",
        icon: githubToolIcon(githubKind),
        label: githubToolLabel(githubKind),
        summary: call.query ? compactText(call.query, 120) : undefined,
      };
    }
    const browserKind = superBrowserToolKind(call.path);
    if (browserKind) {
      return {
        category: superBrowserToolCategory(browserKind),
        icon: superBrowserToolIcon(browserKind),
        label: superBrowserToolLabel(browserKind),
        summary: call.query ? compactText(call.query, 120) : undefined,
      };
    }
    return {
      category: "agent",
      icon: "SquareTerminal",
      label: prettyToolName(call.tool),
      summary: call.query ? compactText(call.query, 120) : compactText(call.path, 120),
    };
  }

  if (parsed.calls.length > 1) {
    const shown = parsed.calls
      .slice(0, 2)
      .map((call) => call.tool)
      .join(t("sharedPresentation.callSeparator"));
    return {
      category: "agent",
      icon: "SquareTerminal",
      label: "Code Mode",
      summary: compactText(t(parsed.calls.length > 2 ? "sharedPresentation.callsAndOthers" : "sharedPresentation.calls", { count: parsed.calls.length, names: shown }), 180),
    };
  }

  if (searchQuery) {
    return {
      category: "search",
      icon: "Search",
      label: "Search Tools",
      summary: compactText(searchQuery, 120),
    };
  }
  return {
    category: "agent",
    icon: "SquareTerminal",
    label: "Code Mode",
    summary: code ? firstCodeLine(code) : undefined,
  };
}

export function resolveToolCallPresentation(
  item: Pick<ToolCallTimelineItem, "name" | "detail">,
): ToolCallPresentation {
  const name = item.name.trim().toLowerCase();
  const detail = normalizeToolCallDetail(item.detail, item.name);
  if (piSubagentOperation(item.name) && (detail.type === "unknown" || detail.type === "sub_agent")) {
    return piSubagentPresentation(
      item.name,
      detail.type === "unknown" ? detail.input : undefined,
      detail.type === "unknown" ? detail.output : detail.log,
      detail.type === "sub_agent" ? detail.description : undefined,
      detail.type === "sub_agent" ? detail.subAgentType : undefined,
    );
  }
  if (isSkillTool(item.name)) {
    const skillName = skillNameForDetail(detail);
    return {
      category: "agent",
      icon: "Sparkles",
      label: "Skill",
      ...(skillName ? { summary: skillName } : {}),
    };
  }
  // 0.6.0 (opus-F54): every ask-the-user tool is 「提问」 (amber, question mark), whatever detail its provider gives it:
  // Claude's AskUserQuestion is unknown, Codex's request_user_input plain text. The summary is the first question.
  if (isAskTool(item.name) && (detail.type === "unknown" || detail.type === "plain_text")) {
    const first = askContent(detail).questions[0]?.question ?? (detail.type === "plain_text" && detail.text ? detail.text : undefined);
    const summary = first ? compactText(first) : undefined;
    return { category: "communication", icon: "MessageCircleQuestionMark", label: "Ask Question", ...(summary ? { summary } : {}) };
  }
  const filePath = detailFilePath(detail);
  const commonFileFields = filePath
    ? {
        filePath,
        fileIcon: fileIconForPath(filePath),
        language: languageForFilePath(filePath),
      }
    : {};

  switch (detail.type) {
    case "shell":
      return {
        category: "shell",
        icon: "SquareTerminal",
        label: "Shell",
        summary: shellSummary(detail),
      };
    case "worktree_setup":
      return {
        category: "shell",
        icon: "GitBranch",
        label: "Worktree Setup",
        summary: compactText(detail.branchName || detail.worktreePath),
      };
    case "read": {
      if (isDirectoryRead(detail.filePath, detail.content)) {
        return {
          category: "file",
          icon: "Folder",
          label: "List",
          summary: compactText(detail.filePath),
          ...(filePath ? { filePath, fileIcon: "Folder" } : {}),
        };
      }
      return {
        category: "file",
        icon: commonFileFields.fileIcon ?? "Eye",
        label: "Read",
        summary: compactText(detail.filePath),
        ...commonFileFields,
      };
    }
    case "edit": {
      // 0.8.0: only exact counts (a diff Paseo cut short or one too big to compare shows none).
      const diffStats = exactDiffStatsForDetail(detail);
      return {
        category: "file",
        icon: commonFileFields.fileIcon ?? "Pencil",
        label: "Edit",
        summary: compactText(detail.filePath),
        ...(diffStats ? { diffStats } : {}),
        ...commonFileFields,
      };
    }
    case "write":
      return {
        category: "file",
        icon: commonFileFields.fileIcon ?? "Pencil",
        label: "Write",
        summary: compactText(detail.filePath),
        ...commonFileFields,
      };
    case "search":
      return {
        category: "search",
        icon: "Search",
        label: "Search",
        summary: compactText(detail.query),
      };
    case "fetch":
      return {
        category: "search",
        icon: "Globe",
        label: "Fetch URL",
        summary: compactText(detail.url),
      };
    case "sub_agent":
      return {
        category: "agent",
        icon: "Bot",
        label: "Agent Task",
        summary: detail.description
          ? compactText(detail.description)
          : compactText(detail.subAgentType ?? ""),
      };
    case "plain_text":
      {
        const bash = ompBashWait(item.name, detail);
        if (bash) return { category: "shell", icon: "SquareTerminal", label: "Command", summary: compactText(bash.command) };
      }
      if (isOmpWaitTool(item.name)) {
        const match = detail.label?.match(/^task (running|completed|failed|aborted|canceled):([\s\S]*)$/i);
        if (match) return { category: "agent", icon: "Bot", label: `Task ${match[1][0].toUpperCase()}${match[1].slice(1).toLowerCase()}:${match[2]}` };
      }
      {
        const browserKind = superBrowserToolKind(item.name);
        if (browserKind) {
          return {
            category: superBrowserToolCategory(browserKind),
            icon: superBrowserToolIcon(browserKind),
            label: superBrowserToolLabel(browserKind),
          };
        }
      }
      return {
        category: "communication",
        icon: iconNameFromProtocol(detail.icon) ?? "Wrench",
        label: detail.label || prettyToolName(item.name),
        // 0.5.0: plain-text results can be terminal output; the one-line summary shows them without escape sequences.
        summary: detail.text ? compactText(stripAnsi(detail.text)) : undefined,
      };
    case "plan":
      return {
        category: "plan",
        icon: "ListChecks",
        label: "Plan",
      };
    case "unknown": {
      if (isCodeModeTool(item.name)) {
        return resolveCodeModePresentation(detail.input, detail.output);
      }
      if (name === "thinking") {
        return { category: "plan", icon: "Brain", label: "Thinking" };
      }
      if (name === "ls") {
        return { category: "file", icon: "List", label: "List" };
      }
      if (isOmpTaskTool(item.name, detail.input)) {
        return { category: "agent", icon: "Bot", label: "Agent Task" };
      }
      if (isOpencodeSubagentTool(item.name)) {
        return {
          category: "agent",
          icon: "Bot",
          label: "Agent Task",
          summary: opencodeSubagentSummary(detail.input, detail.output),
        };
      }
      if (isAskTool(item.name)) {
        return { category: "communication", icon: "MessageCircleQuestionMark", label: "Ask Question" };
      }
      if (paseoToolLeafName(item.name) === "speak") {
        const summary = paseoToolSummary(item.name, detail.input);
        return {
          category: "communication",
          icon: "MicVocal",
          label: "Speak",
          ...(summary ? { summary } : {}),
        };
      }
      if (isSubagentSupervisorTool(item.name)) {
        return {
          category: "agent",
          icon: "Reply",
          label: subagentSupervisorLabel(detail.input),
          summary: subagentSupervisorSummary(detail.input, detail.output),
        };
      }
      if (isBgWaitTool(item.name)) {
        return {
          category: "agent",
          icon: "Hourglass",
          label: bgWaitLabel(detail.input),
          summary: bgWaitSummary(detail.input, detail.output),
        };
      }
      if (isOmpWaitTool(item.name)) {
        return {
          category: "agent",
          icon: "Hourglass",
          label: ompWaitLabel(detail.output),
          summary: ompWaitSummary(detail.input, detail.output),
        };
      }
      if (isTodoTool(item.name)) {
        return {
          category: "plan",
          icon: "ListChecks",
          label: "Tasks",
          summary: todoToolSummary(detail.output),
        };
      }
      const browserKind = superBrowserToolKind(item.name, detail.input);
      if (browserKind) {
        return {
          category: superBrowserToolCategory(browserKind),
          icon: superBrowserToolIcon(browserKind),
          label: superBrowserToolLabel(browserKind),
          summary: superBrowserToolSummary(browserKind, detail.input),
        };
      }
      const githubKind = githubToolKind(item.name);
      if (githubKind) {
        return {
          category: githubKind === "pull-request" || githubKind === "actions-run" ? "agent" : "search",
          icon: githubToolIcon(githubKind),
          label: githubToolLabel(githubKind),
          summary: githubToolSummary(githubKind, detail.input),
        };
      }
      const exaKind = exaToolKind(item.name);
      if (exaKind) {
        return {
          category: exaKind === "agent" ? "agent" : "search",
          icon: exaToolIcon(exaKind),
          label: exaToolLabel(exaKind),
          summary: exaToolSummary(exaKind, detail.input),
        };
      }
      const paseoLabel = paseoToolLabel(item.name);
      if (paseoLabel) {
        return {
          category: paseoToolCategory(item.name) ?? "unknown",
          icon: paseoToolIcon(item.name) ?? "Sparkles",
          label: `Paseo ${paseoLabel}`,
          summary: paseoToolSummary(item.name, detail.input),
        };
      }
      return {
        category: "unknown",
        icon: "Wrench",
        label: prettyToolName(item.name),
      };
    }
  }
}

export function resolveSubAgentActionPresentation(
  toolName: string,
  summary?: string,
): SubAgentActionPresentation {
  if (piSubagentOperation(toolName)) {
    const { icon, label } = piSubagentPresentation(toolName, undefined, undefined);
    return { icon, label };
  }
  const normalized = toolName.trim().toLowerCase().replace(/[\s.-]+/g, "_");
  if (normalized === "ls") {
    return { icon: "List", label: "List" };
  }
  if (normalized === "read" || normalized.includes("read_file") || normalized.includes("readfile")) {
    if (summary && /[/\\]$/.test(summary.trim())) {
      return { icon: "Folder", label: "List", summaryIcon: "Folder" };
    }
    return { icon: "FileText", label: "Read", summaryIcon: fileIconForPath(summary) };
  }
  if (
    normalized === "glob" ||
    normalized === "find" ||
    normalized.includes("find_file") ||
    normalized.includes("list_file")
  ) {
    return { icon: "Search", label: "Find" };
  }
  if (normalized === "grep" || normalized === "search" || normalized.includes("search")) {
    return { icon: "Search", label: "Search" };
  }
  if (
    normalized === "bash" ||
    normalized === "sh" ||
    normalized === "run" ||
    normalized.includes("shell") ||
    normalized.includes("command")
  ) {
    return { icon: "SquareTerminal", label: "Shell" };
  }
  if (normalized === "edit" || normalized.includes("edit_file") || normalized.includes("patch")) {
    return { icon: "Pencil", label: "Edit", summaryIcon: fileIconForPath(summary) };
  }
  if (normalized === "write" || normalized.includes("write_file") || normalized.includes("writefile")) {
    return { icon: "Pencil", label: "Write", summaryIcon: fileIconForPath(summary) };
  }
  if (normalized === "task" || normalized.includes("sub_agent") || normalized.includes("subagent")) {
    if (normalized === "subagent_supervisor") {
      return { icon: "Reply", label: "Supervisor Reply" };
    }
    return { icon: "Bot", label: "Agent Task" };
  }
  if (normalized === "bg_wait" || normalized.includes("bg_wait")) {
    return { icon: "Hourglass", label: "Wait for Background Work" };
  }
  if (normalized === "wait") {
    return { icon: "Hourglass", label: "Wait" };
  }
  if (normalized === "todo") {
    return { icon: "ListChecks", label: "Tasks" };
  }
  if (normalized === "skill") {
    return { icon: "Sparkles", label: "Skill" };
  }
  return { icon: "Wrench", label: toolName.trim() || "Tool" };
}

export function parseSubAgentActionLog(log: string): readonly SubAgentAction[] {
  const actions: SubAgentAction[] = [];
  for (const line of log.split(/\r?\n/)) {
    // 本地补丁（codex-vivid-F1）：`]` 后的文字以非空白开头或为空，`\s*(.*)$` 遇到行里的 \r、U+2028 会平方级回溯；结果不变。
    const match = line.trim().match(/^\[([^\]]+)\]\s*(\S.*|)$/);
    if (!match?.[1]) continue;
    const toolName = match[1].trim();
    if (!toolName) continue;
    const summary = match[2]?.trim();
    actions.push({
      index: actions.length,
      toolName,
      ...(summary ? { summary } : {}),
    });
  }
  return actions;
}

function parseHexColor(value: string): [number, number, number] | null {
  const match = value.trim().match(/^#([\da-f]{3}|[\da-f]{6})$/i);
  if (!match) return null;
  const hex = match[1];
  if (!hex) return null;
  if (hex.length === 3) {
    return [
      Number.parseInt(`${hex[0]}${hex[0]}`, 16),
      Number.parseInt(`${hex[1]}${hex[1]}`, 16),
      Number.parseInt(`${hex[2]}${hex[2]}`, 16),
    ];
  }
  return [
    Number.parseInt(hex.slice(0, 2), 16),
    Number.parseInt(hex.slice(2, 4), 16),
    Number.parseInt(hex.slice(4, 6), 16),
  ];
}

function tintColor(color: string, alpha: number, fallback: string): string {
  const rgb = parseHexColor(color);
  return rgb ? `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})` : fallback;
}

export function resolveActivityPalette(
  mode: PaletteMode,
  colors: ActivityThemeColors,
): ActivityPalette {
  const alpha = mode === "vivid" ? 0.1 : mode === "high_contrast" ? 0.16 : 0.06;
  const categoryColors: Record<ActivityCategory, string> = {
    reasoning: mode === "vivid" ? colors.accent : colors.foregroundMuted,
    shell: colors.statusWarning,
    file: mode === "vivid" ? colors.accent : colors.foregroundMuted,
    search: mode === "vivid" ? colors.accent : colors.foregroundMuted,
    agent: mode === "vivid" ? colors.statusSuccess : colors.foregroundMuted,
    plan: colors.foregroundMuted,
    communication: mode === "vivid" ? colors.accent : colors.foregroundMuted,
    unknown: colors.foregroundMuted,
  };
  const statusColors = {
    running: colors.accent,
    completed: colors.statusSuccess,
    failed: colors.statusDanger,
    canceled: colors.foregroundMuted,
  };
  const categoryBackgrounds = Object.fromEntries(
    Object.entries(categoryColors).map(([category, color]) => [
      category,
      tintColor(color, alpha, colors.surface2),
    ]),
  ) as Record<ActivityCategory, string>;
  const statusBackgrounds = Object.fromEntries(
    Object.entries(statusColors).map(([status, color]) => [
      status,
      tintColor(color, alpha, colors.surface2),
    ]),
  ) as ActivityPalette["statusBackgrounds"];
  return {
    mode,
    categoryColors,
    categoryBackgrounds,
    statusColors,
    statusBackgrounds,
    borderWidth: mode === "high_contrast" ? 2 : 1,
  };
}

export function toJsonValue(value: unknown): JsonValue {
  try {
    const serialized = JSON.stringify(value);
    return serialized === undefined ? null : (JSON.parse(serialized) as JsonValue);
  } catch {
    return null;
  }
}

export function parsePiLsOutput(value: unknown): string[] | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const content = (value as Record<string, unknown>).content;
  if (!Array.isArray(content)) return null;

  const textBlocks = content.flatMap((block) => {
    if (block === null || typeof block !== "object" || Array.isArray(block)) return [];
    const record = block as Record<string, unknown>;
    return record.type === "text" && typeof record.text === "string" ? [record.text] : [];
  });
  if (textBlocks.length !== content.length) return null;

  return textBlocks.flatMap((text) => text.split("\n").filter((entry) => entry.length > 0));
}

export interface OpencodeSearchMatch {
  lineNumber?: number;
  text: string;
}

export interface OpencodeSearchFile {
  filePath: string;
  matches: OpencodeSearchMatch[];
}

export interface OpencodeSearchContent {
  numMatches?: number;
  files: OpencodeSearchFile[];
}

function cleanSearchFileHeader(line: string): string | undefined {
  const trimmed = line.trim();
  if (!trimmed) return undefined;
  const withoutColon = trimmed.endsWith(":") ? trimmed.slice(0, -1).trim() : trimmed;
  if (!withoutColon) return undefined;
  const unquoted =
    withoutColon.length >= 2 &&
    ((withoutColon.startsWith('"') && withoutColon.endsWith('"')) ||
      (withoutColon.startsWith("'") && withoutColon.endsWith("'")))
      ? withoutColon.slice(1, -1).trim()
      : withoutColon;
  if (!unquoted || unquoted.length > 500) return undefined;
  return unquoted;
}

function looksLikeSearchFilePath(value: string): boolean {
  if (/[\\/]/.test(value)) return true;
  if (/\.[A-Za-z0-9]{1,10}$/.test(value)) return true;
  if (/^[^\s]+\.[^\s]+$/.test(value)) return true;
  return false;
}

/**
 * Parse opencode `grep`/`search` text output (`Found N matches`, file headers,
 * `Line <n>: <snippet>` rows) into per-file matches. Returns undefined when the
 * content does not follow that shape so callers can fall back to raw text.
 */
export function parseOpencodeSearchContent(content: string | undefined | null): OpencodeSearchContent | undefined {
  if (typeof content !== "string") return undefined;
  const normalized = content.replace(/\r\n?/g, "\n");
  if (!normalized.trim()) return undefined;
  const lines = normalized.split("\n");

  let numMatches: number | undefined;
  const files: OpencodeSearchFile[] = [];
  let current: OpencodeSearchFile | null = null;

  function nextNonEmptyMatchesLine(from: number): boolean {
    for (let index = from + 1; index < lines.length; index += 1) {
      const candidate = (lines[index] ?? "").trim();
      if (!candidate) continue;
      return /^line\s+\d+\s*:/i.test(candidate);
    }
    return false;
  }

  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index] ?? "";
    const trimmed = raw.trim();
    if (!trimmed) continue;

    if (numMatches === undefined && files.length === 0 && !current) {
      const header = trimmed.match(/^found\s+(\d+)\s+matches?\b/i);
      if (header?.[1]) {
        const parsed = Number.parseInt(header[1], 10);
        if (Number.isFinite(parsed)) numMatches = parsed;
        continue;
      }
      if (/^no\s+matches?\s+found\b/i.test(trimmed)) {
        return { files: [] };
      }
    }

    const lineMatch = trimmed.match(/^line\s+(\d+)\s*:\s?([\s\S]*)$/i);
    if (lineMatch) {
      const parsedLine = Number.parseInt(lineMatch[1] ?? "", 10);
      const text = (lineMatch[2] ?? "").trimEnd();
      if (!current) {
        current = { filePath: "", matches: [] };
        files.push(current);
      }
      current.matches.push({
        ...(Number.isFinite(parsedLine) ? { lineNumber: parsedLine } : {}),
        text,
      });
      continue;
    }

    const headerPath = cleanSearchFileHeader(trimmed);
    if (!headerPath) continue;
    const followedByMatch = nextNonEmptyMatchesLine(index);
    if (followedByMatch || ((current?.matches.length ?? 0) > 0 && looksLikeSearchFilePath(headerPath))) {
      current = { filePath: headerPath, matches: [] };
      files.push(current);
      continue;
    }
    if (!current && looksLikeSearchFilePath(headerPath)) {
      current = { filePath: headerPath, matches: [] };
      files.push(current);
    }
  }

  const grouped = files.filter((file) => file.filePath || file.matches.length > 0);
  if (grouped.length === 0) return undefined;
  return { ...(numMatches !== undefined ? { numMatches } : {}), files: grouped };
}

export interface ResolvedSearchCounts {
  matchCount?: number;
  fileCount?: number;
}

/**
 * Counts for the search summary row. Parsed content is ground truth for what
 * is rendered: daemon `numFiles`/`numMatches` can lag the text (e.g. `0`
 * files alongside per-file matches), so prefer parsed evidence whenever the
 * content parsed successfully and fall back to the detail fields otherwise.
 */
export function resolveSearchCounts(
  detail: { numMatches?: number; numFiles?: number },
  parsed: OpencodeSearchContent | undefined,
): ResolvedSearchCounts {
  if (!parsed) {
    return {
      ...(detail.numMatches !== undefined ? { matchCount: detail.numMatches } : {}),
      ...(detail.numFiles !== undefined ? { fileCount: detail.numFiles } : {}),
    };
  }
  const parsedMatches = parsed.files.reduce((total, file) => total + file.matches.length, 0);
  const parsedFiles = parsed.files.filter((file) => file.filePath).length;
  return {
    matchCount: parsed.numMatches ?? parsedMatches,
    fileCount: parsedFiles,
  };
}

export function readErrorMessage(content: string | undefined): string | undefined {
  const text = content?.trim();
  return text && /^(?:E[A-Z0-9_]+|Error):\s/.test(text) ? text : undefined;
}

export function formatUnknownValue(value: unknown): string {
  if (typeof value === "string") {
    const formatted = prettyJson(value);
    return formatted ?? value;
  }
  try {
    const raw = JSON.stringify(value);
    if (raw === undefined) return String(value);
    const formatted = prettyJson(raw);
    return formatted ?? JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return String(value);
  }
}

export function hasMeaningfulUnknownValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (typeof value === "number" || typeof value === "boolean") return true;
  if (Array.isArray(value)) return value.some(hasMeaningfulUnknownValue);
  if (typeof value === "object") return Object.values(value).some(hasMeaningfulUnknownValue);
  return true;
}

function hasMeaningfulSearchDetail(detail: Extract<ToolCallDetail, { type: "search" }>): boolean {
  if (detail.query.trim().length > 0) return true;
  if (detail.content) return true;
  if (detail.filePaths && detail.filePaths.length > 0) return true;
  if (detail.webResults && detail.webResults.length > 0) return true;
  if (detail.annotations && detail.annotations.length > 0) return true;
  return false;
}

function hasMeaningfulReadLikeDetail(detail: { filePath?: unknown; content?: unknown }): boolean {
  return Boolean(detail.filePath || detail.content);
}

function hasMeaningfulEditDetail(detail: Extract<ToolCallDetail, { type: "edit" }>): boolean {
  return Boolean(detail.filePath || detail.unifiedDiff || detail.oldString || detail.newString);
}

function hasMeaningfulFetchDetail(detail: Extract<ToolCallDetail, { type: "fetch" }>): boolean {
  return Boolean(detail.url || detail.result || detail.codeText);
}

function hasMeaningfulWorktreeSetupDetail(
  detail: Extract<ToolCallDetail, { type: "worktree_setup" }>,
): boolean {
  return Boolean(detail.branchName || detail.worktreePath || detail.log);
}

function hasMeaningfulSubAgentDetail(detail: Extract<ToolCallDetail, { type: "sub_agent" }>): boolean {
  return Boolean(detail.subAgentType || detail.description || detail.log);
}

function hasMeaningfulPlainTextDetail(
  detail: Extract<ToolCallDetail, { type: "plain_text" }>,
): boolean {
  return Boolean(detail.label || detail.text);
}

function hasMeaningfulUnknownDetail(detail: Extract<ToolCallDetail, { type: "unknown" }>): boolean {
  return hasMeaningfulUnknownValue(detail.input) || hasMeaningfulUnknownValue(detail.output);
}

/**
 * Whether a tool call detail carries enough signal to expand. Mirrors the
 * host's `hasMeaningfulToolCallDetail`: streaming tool calls arrive with
 * null/empty input and null output, and those rows stay collapsed until the
 * arguments land. Shell is always meaningful once the call exists.
 */
export function hasMeaningfulToolCallDetail(detail: ToolCallDetail | undefined | null): boolean {
  if (!detail) return false;
  switch (detail.type) {
    case "shell":
      return true;
    case "read":
      return hasMeaningfulReadLikeDetail(detail);
    case "edit":
      return hasMeaningfulEditDetail(detail);
    case "write":
      return hasMeaningfulReadLikeDetail(detail);
    case "search":
      return hasMeaningfulSearchDetail(detail);
    case "fetch":
      return hasMeaningfulFetchDetail(detail);
    case "worktree_setup":
      return hasMeaningfulWorktreeSetupDetail(detail);
    case "sub_agent":
      return hasMeaningfulSubAgentDetail(detail);
    case "plain_text":
      return hasMeaningfulPlainTextDetail(detail);
    case "plan":
      return detail.text.trim().length > 0;
    case "unknown":
      return hasMeaningfulUnknownDetail(detail);
  }
}

/** Sub-agent progress rows shown under the header; older actions collapse to "+N more". */
export const MAX_VISIBLE_SUBAGENT_ACTIONS = 5;

/**
 * True when the progress rows under a sub-agent header already render every
 * line of its log, so a raw "Activity log" block would only repeat them.
 */
export function subAgentLogFullyShown(detail: Extract<ToolCallDetail, { type: "sub_agent" }>): boolean {
  if ((detail.actions?.length ?? 0) > 0) return false;
  const lines = (detail.log ?? "").split(/\r?\n/).filter((line) => line.trim()).length;
  const parsed = parseSubAgentActionLog(detail.log ?? "");
  return parsed.length > 0 && parsed.length === lines && parsed.length <= MAX_VISIBLE_SUBAGENT_ACTIONS;
}

/**
 * Paseo tool cards whose body can be reduced to nothing once header
 * duplicates are dropped: agent lifecycle actions, speak, and workspace
 * archive. Every other Paseo tool renders input or result fields.
 */
function paseoToolHasBody(
  toolName: string,
  input: unknown,
  output: unknown,
  headerSummary: string | undefined,
): boolean {
  const leaf = paseoToolLeafName(toolName);
  const result = paseoToolResult(output);
  const record = isRecord(result) ? result : null;
  if (record?.ok === false || typeof record?.success === "boolean") return true;
  switch (leaf) {
    case "cancel_agent":
    case "archive_agent":
    case "kill_agent":
      return Boolean(notInHeader(stringField(input, "agentId"), headerSummary));
    case "speak": {
      const text = stringField(input, "text") ?? (typeof input === "string" ? input : undefined);
      return Boolean(notInHeader(text, headerSummary));
    }
    case "archive_workspace":
      return (
        Boolean(notInHeader(stringField(record, "workspaceId"), headerSummary)) ||
        record?.archivedAgentIds !== undefined ||
        record?.removedDirectory !== undefined
      );
    default:
      return true;
  }
}

/**
 * Whether the expanded body would show anything the header doesn't. Cards
 * without a body must not be expandable. Mirrors the client detail renderers
 * for the cases where header de-duplication can leave the body empty.
 */
export function toolCallHasBody(
  name: string,
  detail: ToolCallDetail | undefined | null,
  headerSummary: string | undefined,
): boolean {
  if (isSkillTool(name)) return false;
  if (!detail) return true;
  if (!hasMeaningfulToolCallDetail(detail)) return false;
  switch (detail.type) {
    case "search":
      return Boolean(
        /^grep$/.test(name) ||
        notInHeader(detail.query, headerSummary) ||
          detail.content ||
          detail.filePaths?.length ||
          detail.webResults?.length ||
          detail.annotations?.length ||
          detail.numMatches !== undefined ||
          detail.numFiles !== undefined,
      );
    case "fetch":
      return Boolean(
        notInHeader(detail.url || undefined, headerSummary) || detail.result || detail.code !== undefined,
      );
    case "sub_agent":
      return Boolean(
        notInHeader(detail.subAgentType || undefined, headerSummary) ||
          notInHeader(detail.description || undefined, headerSummary) ||
          detail.childSessionId ||
          (detail.log && !subAgentLogFullyShown(detail)),
      );
    case "read":
      return Boolean(detail.content) || shouldAttemptImageLoad(detail.filePath, detail.content);
    case "write":
      return Boolean(detail.content);
    case "edit":
      return Boolean(detail.unifiedDiff || detail.oldString || detail.newString);
    case "unknown":
      if (paseoToolLeafName(name)) return paseoToolHasBody(name, detail.input, detail.output, headerSummary);
      if (isTodoTool(name)) {
        const model = todoToolDetailModel(detail.input, detail.output);
        return Boolean(model.resultText) || model.tasks.length > 0;
      }
      if (isOmpWaitTool(name)) return (parseOmpWaitOutput(detail.output)?.jobs.length ?? 0) > 0;
      if (isOmpTaskTool(name, detail.input)) return true;
      return true;
    default:
      return true;
  }
}

/**
 * 本地补丁：错误详情保留换行（lint、测试失败的输出按行才读得懂），只去掉首尾空白、压缩多余空行并限制长度。
 * 上游把所有空白压成一个空格。
 */
function errorText(value: string, maxLength = 1200): string | undefined {
  // codex-vivid-F1：行尾空白线性去掉（shared/text-scan.ts），`[ \t]+\n` 遇到不换行的长空白会平方级回溯。
  const normalized = trimSpacesBeforeLineBreaks(value.replace(/\r\n?/g, "\n")).replace(/\n{3,}/g, "\n\n").trim();
  if (!normalized) return undefined;
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength - 1)}…` : normalized;
}

export function formatError(error: unknown): string | undefined {
  if (error === null || error === undefined) return undefined;
  if (typeof error === "object" && !Array.isArray(error)) {
    const content = (error as Record<string, unknown>).content;
    // 本地补丁：Claude Code 失败的工具结果是 { type: "tool_result", content: "<文本>", is_error }，
    // 上游只认数组形式的 content，会把整个信封当 JSON 显示。
    if (typeof content === "string" && content.trim()) return errorText(content);
    const message = (error as Record<string, unknown>).message;
    if (typeof message === "string" && message.trim()) return errorText(message);
    if (Array.isArray(content)) {
      const text = content
        .filter((part): part is { type: "text"; text: string } =>
          part !== null &&
          typeof part === "object" &&
          !Array.isArray(part) &&
          (part as Record<string, unknown>).type === "text" &&
          typeof (part as Record<string, unknown>).text === "string",
        )
        .map((part) => part.text)
        .join("\n");
      if (text) return errorText(text);
    }
  }
  const text = typeof error === "string" ? error : formatUnknownValue(error);
  return errorText(text);
}

export function formatReasoningText(text: string): string {
  if (!text) return "";
  const parts = text.split(/(```[\s\S]*?(?:```|$)|`[^`\n]+`)/g);
  return parts
    .map((part, index) => {
      if (index % 2 === 1) return part;
      return part.replace(/(\*\*[^*\s\n](?:[^*\n]*?[^*\s\n])?\*\*)\s*(?=\*\*)/g, "$1\n\n");
    })
    .join("");
}

/**
 * Split reasoning prose into steps on blank-line runs, mirroring how a reader
 * scans paragraphs. Bold-only summary paragraphs stay grouped with the next
 * detail paragraph. Single-paragraph text yields one step so short thoughts
 * render without step chrome.
 */
function isBoldSummaryParagraph(paragraph: string | undefined): boolean {
  return paragraph !== undefined && /^\*\*[^*\n]+(?:\*[^*\n]+)*\*\*$/.test(paragraph);
}

export function splitReasoningSteps(text: string): string[] {
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((step) => step.trim())
    .filter((step) => step.length > 0);
  const steps: string[] = [];

  for (let index = 0; index < paragraphs.length; index += 1) {
    const paragraph = paragraphs[index];
    const nextParagraph = paragraphs[index + 1];

    if (
      isBoldSummaryParagraph(paragraph) &&
      nextParagraph &&
      !isBoldSummaryParagraph(nextParagraph)
    ) {
      steps.push(`${paragraph}\n\n${nextParagraph}`);
      index += 1;
    } else {
      steps.push(paragraph);
    }
  }

  return steps;
}

/** 本地补丁：一步思考的标题（开头单独成段的 **粗体**）和正文；没有标题时 title 为 null。 */
export function splitStepTitle(step: string): { title: string | null; body: string } {
  const trimmed = step.trim();
  const match = /^\*\*([^*\n]+(?:\*[^*\n]+)*)\*\*(?:\n\s*\n([\s\S]*))?$/.exec(trimmed);
  if (!match) return { title: null, body: trimmed };
  return { title: match[1]!.trim(), body: (match[2] ?? "").trim() };
}

function isCjk(code: number): boolean {
  return (
    (code >= 0x3000 && code <= 0x30ff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0xac00 && code <= 0xd7af) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xff00 && code <= 0xffef)
  );
}

/**
 * Approximate tokens in fractional units, weighted by character class. The weights are fitted against the
 * provider-reported reasoning token counts of roughly 2,000 DeepSeek thinking blocks: Latin prose lands at four
 * characters per token, a space or punctuation mark carries most of a word's cost, and CJK runs near one token per
 * character. A single charCode pass, no allocation, so streaming rows can weigh an appended tail with the same
 * function.
 */
export function reasoningTokenUnits(text: string, from = 0): number {
  let units = 0;
  for (let index = from; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x80) {
      if (code === 32 || code === 9) units += 0.37;
      else if (code === 10 || code === 13) units += 0.2;
      else if (
        (code >= 65 && code <= 90) ||
        (code >= 97 && code <= 122) ||
        code === 95
      )
        units += 0.17;
      else if (code >= 48 && code <= 57) units += 0.85;
      else units += 0.7;
    } else if (isCjk(code)) {
      units += 0.9;
    } else if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
      const next = text.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        units += 1.2;
        index += 1;
      } else {
        units += 0.45;
      }
    } else {
      units += 0.45;
    }
  }
  return units;
}

/** Weighted token estimate for header counts; any non-empty thought is at least one token. */
export function estimateReasoningTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.round(reasoningTokenUnits(text)));
}

/** 1,668 → "1.7k", 12,345 → "12.3k". Below a thousand, the plain count. */
function formatTokenCount(count: number): string {
  if (!Number.isFinite(count)) return "0";
  const value = Math.max(0, Math.round(count));
  if (value < 1_000) return String(value);
  if (value < 1_000_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
}

/** Quiet header metadata: "2 steps · 116 tokens". Steps are omitted when zero. */
/** 本地补丁：中文。「1.7k token」，多于一步时前面加「N 步 · 」。 */
export function formatReasoningMeta(stepCount: number, tokenCount: number): string {
  return t(stepCount <= 1 ? "sharedPresentation.reasoningTokens" : "sharedPresentation.reasoningStepsTokens", {
    steps: stepCount.toLocaleString("en-US"), tokens: formatTokenCount(tokenCount), count: tokenCount,
  });
}
