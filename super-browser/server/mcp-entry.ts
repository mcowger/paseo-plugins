import { homedir } from "node:os";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  EVALUATE_ENV,
  HAR_RECORDING_ENV,
  harStopInputSchema,
  LOG_KINDS,
  logsInputSchema,
  NETWORK_BODIES_ENV,
  NETWORK_BODY_INLINE_BYTES_ENV,
  PRESS_KEYS,
  STORAGE_ACCESS_ENV,
  STORAGE_AREAS,
  screenshotInputSchema,
} from "../shared/agent-inspect";
import { browserTabIdSchema } from "../shared/browser";
import { MAX_AGENT_VIEWPORT as MAX_VIEWPORT, MIN_VIEWPORT } from "../shared/viewport-limits";
import type { AgentBrowserOperation, JsonValue } from "./runtime-protocol";
import { resolveSupervisorPaths } from "./supervisor";
import { AgentSupervisorClient } from "./supervisor-client";

const TICKET_ENV = "PASEO_SUPER_BROWSER_TICKET";

const INSTRUCTIONS = [
  "Scope: super_browser_* are DEVELOPER TOOLS for verifying software under development. They drive a real, shared, stateful browser that the user watches live, to exercise and debug an app you are building or changing: load it (usually localhost, a dev server, a preview deploy or staging), interact with its UI, and inspect console, network, storage and performance to confirm behavior.",
  "Not for general web access: never use them to search the web, look things up, read documentation, fetch or crawl pages, or research a topic. Use your general-purpose web search and fetch tools for that; they are faster, cheaper and do not take over the user's browser. If a task does not involve testing or debugging software under development, do not use super_browser_*.",
  "Browser control: page actions use shared control (no acquisition); your first action briefly holds the tab against other agents. If the user holds the exclusive lock, actions fail; read-only tools need no control. super_browser_control action=acquire checks usability; action=release frees your hold.",
  "Refs: eN handles come from the latest super_browser_snapshot; invalid after navigation, so re-snapshot.",
  "Input: call super_browser_capture (mode=image) first; set input.frame {width,height} to its frame size (state.viewport × captureScale). Stale frames are rejected.",
  "Saved files: absolute path, deleted when the browser session ends; copy to keep. name has no extension; use letters, digits, '.', '_' or '-'.",
].join("\n");

const buttonSchema = z.enum(["left", "right", "middle"]);
const captureQualitySchema = z.enum(["low", "medium", "high"]);
const captureModeSchema = z.enum(["image", "state", "file"]);

const captureToolSchema = z.object({
  mode: captureModeSchema.optional(),
  quality: captureQualitySchema.optional(),
  fullPage: z.boolean().optional(),
  ref: z.string().optional(),
  name: z.string().optional(),
});

const tabsToolSchema = z.object({
  action: z.enum(["list", "open", "select", "close"]),
  tabId: z.string().optional(),
});

const controlToolSchema = z.object({
  action: z.enum(["acquire", "release"]),
});

const recordToolSchema = z.object({
  kind: z.enum(["har", "trace"]),
  action: z.enum(["start", "stop"]),
  name: z.string().optional(),
});

const navigateToolSchema = z.object({
  action: z.enum(["goto", "back", "forward", "reload"]),
  url: z.string().optional(),
});

const gotoUrlSchema = z.string().trim().min(1).max(8_192);

const advertisedPointSchema = z.object({ x: z.number(), y: z.number() });

const inputEventToolSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("click"),
    point: advertisedPointSchema,
    button: buttonSchema.optional(),
    clickCount: z.union([z.literal(1), z.literal(2)]).optional(),
  }),
  z.object({ kind: z.literal("move"), point: advertisedPointSchema }),
  z.object({
    kind: z.literal("drag"),
    start: advertisedPointSchema,
    end: advertisedPointSchema,
    button: buttonSchema.optional(),
  }),
  z.object({
    kind: z.literal("scroll"),
    point: advertisedPointSchema,
    deltaX: z.number(),
    deltaY: z.number(),
  }),
  z.object({ kind: z.literal("type"), text: z.string() }),
  z.object({ kind: z.literal("key"), key: z.enum(PRESS_KEYS) }),
]);

const inputToolSchema = z.object({
  frame: z.object({ width: z.number(), height: z.number() }),
  event: inputEventToolSchema,
});

const strictPointSchema = z.object({
  x: z.number().finite().nonnegative(),
  y: z.number().finite().nonnegative(),
});

const strictFrameSchema = z.object({
  width: z.number().finite().positive().max(16_384),
  height: z.number().finite().positive().max(16_384),
});

const strictInputEventSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("click"),
    point: strictPointSchema,
    button: buttonSchema.default("left"),
    clickCount: z.union([z.literal(1), z.literal(2)]).default(1),
  }),
  z.object({ kind: z.literal("move"), point: strictPointSchema }),
  z.object({
    kind: z.literal("drag"),
    start: strictPointSchema,
    end: strictPointSchema,
    button: buttonSchema.default("left"),
  }),
  z.object({
    kind: z.literal("scroll"),
    point: strictPointSchema,
    deltaX: z.number().finite().min(-4_000).max(4_000),
    deltaY: z.number().finite().min(-4_000).max(4_000),
  }),
  z.object({ kind: z.literal("type"), text: z.string().min(1).max(4_000) }),
  z.object({ kind: z.literal("key"), key: z.enum(PRESS_KEYS) }),
]);

const strictInputToolSchema = z.object({
  frame: strictFrameSchema,
  event: strictInputEventSchema,
});

const viewportToolSchema = z.object({
  width: z.number(),
  height: z.number(),
});

const strictViewportToolSchema = z.object({
  width: z.number().int().min(MIN_VIEWPORT.width).max(MAX_VIEWPORT.width),
  height: z.number().int().min(MIN_VIEWPORT.height).max(MAX_VIEWPORT.height),
});

const snapshotToolSchema = z.object({
  ref: z.string().optional(),
  interactiveOnly: z.boolean().optional(),
  maxChars: z.number().optional(),
});

const logsBaseFields = {
  kind: z.enum(LOG_KINDS).optional(),
  sinceId: z.number().optional(),
  limit: z.number().optional(),
  urlContains: z.string().optional(),
  requestId: z.string().optional(),
};

const clickRefToolSchema = z.object({
  ref: z.string(),
  button: buttonSchema.optional(),
  clickCount: z.union([z.literal(1), z.literal(2)]).optional(),
});

const fillRefToolSchema = z.object({
  ref: z.string(),
  text: z.string(),
  submit: z.boolean().optional(),
});

const hoverRefToolSchema = z.object({ ref: z.string() });

const selectRefToolSchema = z.object({
  ref: z.string(),
  values: z.array(z.string()),
});

const pressKeyToolSchema = z.object({ key: z.enum(PRESS_KEYS) });

const scrollToolSchema = z.object({
  ref: z.string().optional(),
  deltaX: z.number().optional(),
  deltaY: z.number().optional(),
});

const waitForToolSchema = z.object({
  text: z.string().optional(),
  textGone: z.string().optional(),
  urlContains: z.string().optional(),
  networkIdle: z.boolean().optional(),
  timeoutMs: z.number().optional(),
});

const dialogToolSchema = z.object({
  action: z.enum(["status", "accept", "dismiss"]),
  promptText: z.string().optional(),
});

const performanceToolSchema = z.object({});

const storageToolSchema = z.object({
  area: z.enum(STORAGE_AREAS).optional(),
});

const evaluateToolSchema = z.object({
  expression: z.string(),
  awaitPromise: z.boolean().optional(),
  timeoutMs: z.number().optional(),
});

function paseoHome(): string {
  return process.env.PASEO_HOME ?? join(homedir(), ".paseo");
}

function asObject(value: JsonValue): Record<string, JsonValue> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Super Browser supervisor returned an invalid response");
  return value;
}

function textResult(value: JsonValue) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
  };
}

function errorResult(message: string) {
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: message }],
  };
}

function parseError(issues: readonly { message: string }[]): string {
  return issues[0]?.message ?? "Invalid input";
}

type StrictInputEvent = z.output<typeof strictInputEventSchema>;
type StrictFrame = z.output<typeof strictFrameSchema>;

function withFrame(point: { x: number; y: number }, frame: StrictFrame) {
  return { x: point.x, y: point.y, width: frame.width, height: frame.height };
}

function expandInputEvent(event: StrictInputEvent, frame: StrictFrame): JsonValue {
  switch (event.kind) {
    case "click":
      return {
        kind: "click",
        point: withFrame(event.point, frame),
        button: event.button,
        clickCount: event.clickCount,
      };
    case "move":
      return { kind: "move", point: withFrame(event.point, frame) };
    case "drag":
      return {
        kind: "drag",
        start: withFrame(event.start, frame),
        end: withFrame(event.end, frame),
        button: event.button,
      };
    case "scroll":
      return {
        kind: "scroll",
        point: withFrame(event.point, frame),
        deltaX: event.deltaX,
        deltaY: event.deltaY,
      };
    case "type":
      return { kind: "type", text: event.text };
    case "key":
      return { kind: "key", key: event.key };
  }
  throw new Error("Unknown input event");
}

async function main(): Promise<void> {
  const ticket = process.env[TICKET_ENV];
  if (!ticket) throw new Error(`${TICKET_ENV} is required`);
  const client = new AgentSupervisorClient({
    ticket,
    paths: resolveSupervisorPaths(paseoHome()),
  });
  await client.open();

  const server = new McpServer(
    {
      name: "super-browser",
      version: "0.2.2",
    },
    { instructions: INSTRUCTIONS },
  );

  const requestWith = async (operation: AgentBrowserOperation, input: object) =>
    asObject(await client.request(operation, input as unknown as JsonValue));

  server.registerTool(
    "super_browser_capture",
    {
      description:
        "Dev tool for verifying an app under development, not for reading arbitrary websites (use your web fetch tools). Current page: image returns state plus frame; state returns only state (reattaches a lapsed session); file saves a PNG and returns path, size and dimensions. quality applies to image; fullPage (max 16,384 px per side) or ref scope file; name names it.",
      inputSchema: captureToolSchema,
      annotations: { readOnlyHint: true, idempotentHint: false },
    },
    async (input) => {
      const parsed = captureToolSchema.safeParse(input);
      if (!parsed.success) return errorResult(parseError(parsed.error.issues));
      const { mode = "image", quality, fullPage, ref, name } = parsed.data;
      if (mode === "state") return textResult(await client.request("status", {}));
      if (mode === "file") {
        const fileInput = screenshotInputSchema.safeParse({
          ...(fullPage !== undefined ? { fullPage } : {}),
          ...(ref !== undefined ? { ref } : {}),
          ...(name !== undefined ? { name } : {}),
        });
        if (!fileInput.success) return errorResult(parseError(fileInput.error.issues));
        return textResult((await requestWith("screenshot", fileInput.data)).result ?? null);
      }
      const parsedQuality = captureQualitySchema.safeParse(quality ?? "medium");
      if (!parsedQuality.success) return errorResult(parseError(parsedQuality.error.issues));
      const result = await client.request("capture", { quality: parsedQuality.data });
      const data = asObject(result);
      const frame = data.frame;
      const content: Array<
        { type: "text"; text: string } | { type: "image"; data: string; mimeType: string }
      > = [{ type: "text", text: JSON.stringify(data.state ?? null, null, 2) }];
      if (frame && typeof frame === "object" && !Array.isArray(frame)) {
        const image = frame as Record<string, JsonValue>;
        if (typeof image.dataBase64 === "string" && typeof image.mimeType === "string")
          content.push({
            type: "image",
            data: image.dataBase64,
            mimeType: image.mimeType,
          });
      }
      return { content };
    },
  );

  server.registerTool(
    "super_browser_tabs",
    {
      description:
        "List this agent's workspace tabs, open a new tab, select tabId, or close the selected tab for every viewer.",
      inputSchema: tabsToolSchema,
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async (input) => {
      const parsed = tabsToolSchema.safeParse(input);
      if (!parsed.success) return errorResult(parseError(parsed.error.issues));
      const { action, tabId } = parsed.data;
      if (action === "list") return textResult(await client.request("tabs.list", {}));
      if (action === "open") return textResult(await client.request("tabs.create", {}));
      if (action === "close") return textResult(await client.request("tabs.close", {}));
      const parsedTabId = browserTabIdSchema.safeParse(tabId);
      if (!parsedTabId.success)
        return errorResult(
          tabId === undefined
            ? "tabId is required for select"
            : parseError(parsedTabId.error.issues),
        );
      return textResult(await client.request("tabs.select", { tabId: parsedTabId.data }));
    },
  );

  server.registerTool(
    "super_browser_control",
    {
      description:
        "Check the tab is usable (acquire) or release this agent's brief hold on it (release).",
      inputSchema: controlToolSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    async ({ action }) =>
      textResult(
        await client.request(action === "acquire" ? "acquire-control" : "release-control", {}),
      ),
  );

  const bodiesAllowed = process.env[NETWORK_BODIES_ENV] === "1";

  if (process.env[HAR_RECORDING_ENV] === "1") {
    server.registerTool(
      "super_browser_record",
      {
        description:
          "Record all tabs: HAR captures network traffic (sensitive headers/cookies; response bodies when enabled); trace captures a Chrome DevTools performance trace. One of each runs at a time; stop saves the file; name names it.",
        inputSchema: recordToolSchema,
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
      },
      async (input) => {
        const parsed = recordToolSchema.safeParse(input);
        if (!parsed.success) return errorResult(parseError(parsed.error.issues));
        const { kind, action, name } = parsed.data;
        if (action === "start") {
          if (kind === "har")
            return textResult(
              (await requestWith("har-start", { content: bodiesAllowed ? "text" : "none" }))
                .result ?? null,
            );
          return textResult((await requestWith("trace-start", {})).result ?? null);
        }
        const stopInput = harStopInputSchema.safeParse(name === undefined ? {} : { name });
        if (!stopInput.success) return errorResult(parseError(stopInput.error.issues));
        const operation = kind === "har" ? "har-stop" : "trace-stop";
        return textResult((await requestWith(operation, stopInput.data)).result ?? null);
      },
    );
  }

  server.registerTool(
    "super_browser_navigate",
    {
      description:
        "Navigate the shared dev browser tab to the app under test (localhost, dev server, preview or staging); goto requires url. Not for web search, research or reading docs: use your web search and fetch tools instead.",
      inputSchema: navigateToolSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    async (input) => {
      const parsed = navigateToolSchema.safeParse(input);
      if (!parsed.success) return errorResult(parseError(parsed.error.issues));
      const { action, url } = parsed.data;
      if (action === "goto") {
        const parsedUrl = gotoUrlSchema.safeParse(url);
        if (!parsedUrl.success) return errorResult(parseError(parsedUrl.error.issues));
        return textResult(
          await client.request("navigate", {
            action: { kind: "goto", url: parsedUrl.data },
          }),
        );
      }
      return textResult(
        await client.request("navigate", {
          action: { kind: action },
        }),
      );
    },
  );

  server.registerTool(
    "super_browser_input",
    {
      description: "Send one input event to the page.",
      inputSchema: inputToolSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    async (input) => {
      const parsed = strictInputToolSchema.safeParse(input);
      if (!parsed.success) return errorResult(parseError(parsed.error.issues));
      return textResult(
        await client.request("input", {
          event: expandInputEvent(parsed.data.event, parsed.data.frame),
        }),
      );
    },
  );

  server.registerTool(
    "super_browser_viewport",
    {
      description: "Resize the browser viewport.",
      inputSchema: viewportToolSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    async (input) => {
      const parsed = strictViewportToolSchema.safeParse(input);
      if (!parsed.success) return errorResult(parseError(parsed.error.issues));
      return textResult(
        await client.request("viewport", {
          viewport: parsed.data,
        }),
      );
    },
  );

  server.registerTool(
    "super_browser_snapshot",
    {
      description:
        "Dev tool for verifying the UI of an app under development, not for extracting content from websites (use your web fetch tools). Read the page accessibility tree (roles, names, values, states) as text; interactive elements carry refs. ref scopes to a subtree, interactiveOnly lists only actionable elements, maxChars bounds output. Cross-origin iframes are excluded.",
      inputSchema: snapshotToolSchema,
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async (input) => {
      const data = await requestWith("snapshot", input);
      const snapshot = asObject(data.result ?? null);
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(data.state ?? null, null, 2) },
          { type: "text" as const, text: String(snapshot.text ?? "") },
        ],
      };
    },
  );

  const bodyInlineBytes = logsInputSchema.shape.bodyInlineBytes.parse(
    process.env[NETWORK_BODY_INLINE_BYTES_ENV] === undefined
      ? undefined
      : Number(process.env[NETWORK_BODY_INLINE_BYTES_ENV]),
  );
  const logsToolSchema = bodiesAllowed
    ? z.object({ ...logsBaseFields, includeBodies: z.boolean().optional() })
    : z.object(logsBaseFields);
  const logsDescription =
    "Read buffered page activity: console messages, exceptions, browser logs and network requests. kind=errors filters failures; sinceId with returned latestId reads new entries; requestId reads one request.";
  server.registerTool(
    "super_browser_logs",
    {
      description: bodiesAllowed
        ? `${logsDescription} includeBodies adds finished request/response bodies: up to ${bodyInlineBytes} bytes inline, larger or binary saved to requestBodyFile/responseBodyFile with sizes. Sensitive: narrow with requestId or urlContains first.`
        : `${logsDescription} No headers or bodies.`,
      inputSchema: logsToolSchema,
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async (input) =>
      textResult(
        (await requestWith("logs", bodiesAllowed ? { ...input, bodyInlineBytes } : input)).result ??
          null,
      ),
  );

  server.registerTool(
    "super_browser_click_ref",
    {
      description: "Click the element with a snapshot ref.",
      inputSchema: clickRefToolSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (input) => textResult(await requestWith("click-ref", input)),
  );

  server.registerTool(
    "super_browser_fill_ref",
    {
      description:
        "Replace the contents of the text field with a snapshot ref; submit presses Enter afterwards.",
      inputSchema: fillRefToolSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (input) => textResult(await requestWith("fill-ref", input)),
  );

  server.registerTool(
    "super_browser_hover_ref",
    {
      description:
        "Move the mouse over the element with a snapshot ref, to open menus or tooltips.",
      inputSchema: hoverRefToolSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (input) => textResult(await requestWith("hover-ref", input)),
  );

  server.registerTool(
    "super_browser_select_ref",
    {
      description:
        "Choose options of a <select> snapshot ref by value or visible label; multiple values only for a multi-select. Fires input and change events.",
      inputSchema: selectRefToolSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (input) => textResult(await requestWith("select-ref", input)),
  );

  server.registerTool(
    "super_browser_press_key",
    {
      description:
        "Press and release one key on the focused element; click or fill it first to focus.",
      inputSchema: pressKeyToolSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (input) => textResult(await requestWith("press-key", input)),
  );

  server.registerTool(
    "super_browser_scroll",
    {
      description:
        "Scroll the wheel by deltaX/deltaY CSS pixels (positive deltaY scrolls down) over a snapshot ref or the viewport center without ref.",
      inputSchema: scrollToolSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (input) => textResult(await requestWith("scroll", input)),
  );

  server.registerTool(
    "super_browser_wait_for",
    {
      description:
        "Wait until every condition holds: text appears, textGone disappears, urlContains matches, or networkIdle (no request in flight 500 ms). Returns early with any dialog. Times out after timeoutMs (default 10,000) and reports what is unmet.",
      inputSchema: waitForToolSchema,
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async (input) => {
      const waited = (await requestWith("wait-for", input)).result ?? null;
      return { isError: asObject(waited).matched !== true, ...textResult(waited) };
    },
  );

  server.registerTool(
    "super_browser_dialog",
    {
      description:
        "Check (status), accept or dismiss a JavaScript dialog (alert, confirm, prompt, beforeunload); a dialog blocks the page until answered. promptText answers a prompt.",
      inputSchema: dialogToolSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (input) => textResult((await requestWith("dialog", input)).result ?? null),
  );

  server.registerTool(
    "super_browser_performance",
    {
      description:
        "Report page performance since load: navigation and paint timings, LCP/CLS, slowest resources, and tab counters (JS heap, DOM nodes, layout/style recalculations).",
      inputSchema: performanceToolSchema,
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async (input) => textResult((await requestWith("performance", input)).result ?? null),
  );

  if (process.env[STORAGE_ACCESS_ENV] === "1") {
    server.registerTool(
      "super_browser_storage",
      {
        description:
          "Read cookies (including HttpOnly), localStorage and sessionStorage of the current page; area selects one. Sensitive: often holds login tokens. Values over 4,000 characters are cut; each list caps at 200 entries.",
        inputSchema: storageToolSchema,
        annotations: { readOnlyHint: true, idempotentHint: true },
      },
      async (input) => textResult((await requestWith("storage", input)).result ?? null),
    );
  }

  if (process.env[EVALUATE_ENV] !== "0") {
    server.registerTool(
      "super_browser_evaluate",
      {
        description:
          "Evaluate a JavaScript expression in the page's main frame; awaits promises by default and returns the result as text. May change the page.",
        inputSchema: evaluateToolSchema,
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
      },
      async (input) => {
        const data = await requestWith("evaluate", input);
        const evaluated = asObject(data.result ?? null);
        return {
          isError: evaluated.ok !== true,
          content: [
            { type: "text" as const, text: JSON.stringify(data.state ?? null, null, 2) },
            {
              type: "text" as const,
              text: `${evaluated.ok === true ? "" : "Exception: "}${String(evaluated.text ?? "")}${
                evaluated.truncated === true ? "\n[result truncated]" : ""
              }`,
            },
          ],
        };
      },
    );
  }

  const transport = new StdioServerTransport();
  process.once("exit", () => client.disconnect());
  await server.connect(transport);
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
