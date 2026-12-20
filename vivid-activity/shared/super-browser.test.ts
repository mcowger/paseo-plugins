import { describe, expect, it } from "vitest";
import {
  parseSuperBrowserOutput,
  superBrowserDialog,
  superBrowserEvaluate,
  superBrowserFile,
  superBrowserLogs,
  superBrowserPerformance,
  superBrowserSelected,
  superBrowserSnapshot,
  superBrowserStateFields,
  superBrowserStorage,
  superBrowserToolCategory,
  superBrowserToolIcon,
  superBrowserToolKind,
  superBrowserToolLabel,
  superBrowserToolSummary,
  superBrowserWait,
} from "./super-browser";

const STATE = {
  sessionId: "s".repeat(32),
  workspaceId: "ws-1",
  status: "ready",
  url: "https://example.com/",
  title: "Example Domain",
  viewport: { width: 1280, height: 800 },
  controller: "other",
  controllerLabel: "Paseo web · SuperDev",
  viewerCount: 1,
  userAgent: "Mozilla/5.0",
};

function mcpText(value: unknown) {
  return {
    content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }],
    details: {},
  };
}

describe("Super Browser tool presentation", () => {
  it("recognizes direct, MCP-namespaced, and Code Mode spellings", () => {
    expect(superBrowserToolKind("super_browser_navigate")).toBe("navigate");
    expect(superBrowserToolKind("mcp_super-browser_super_browser_navigate")).toBe("navigate");
    expect(superBrowserToolKind("mcp__super-browser__super_browser_click_ref")).toBe("click_ref");
    expect(superBrowserToolKind("super_browser.navigate")).toBe("navigate");
    expect(superBrowserToolKind("super_browser_capture")).toBe("capture");
    expect(superBrowserToolKind("super_browser_capture", { mode: "state" })).toBe("status");
    expect(superBrowserToolKind("super_browser_capture", { mode: "file" })).toBe("screenshot");
    expect(superBrowserToolKind("super_browser_tabs")).toBe("tabs");
    expect(superBrowserToolKind("super_browser_tabs", { action: "open" })).toBe("tab_open");
    expect(superBrowserToolKind("super_browser_tabs", { action: "select" })).toBe("tab_select");
    expect(superBrowserToolKind("super_browser_tabs", { action: "close" })).toBe("tab_close");
    expect(superBrowserToolKind("super_browser_control", { action: "acquire" })).toBe(
      "acquire_control",
    );
    expect(superBrowserToolKind("super_browser_control", { action: "release" })).toBe(
      "release_control",
    );
    expect(superBrowserToolKind("super_browser_record", { kind: "har", action: "start" })).toBe(
      "har_start",
    );
    expect(superBrowserToolKind("super_browser_record", { kind: "har", action: "stop" })).toBe(
      "har_stop",
    );
    expect(superBrowserToolKind("super_browser_record", { kind: "trace", action: "stop" })).toBe(
      "trace_stop",
    );
    expect(superBrowserToolKind("super_browser_unknown_thing")).toBeNull();
    expect(superBrowserToolKind("browser_screenshot")).toBeNull();
    expect(superBrowserToolKind("exa_web_search")).toBeNull();
  });

  it("provides labels, icons, and categories", () => {
    expect(superBrowserToolLabel("navigate")).toBe("Navigate");
    expect(superBrowserToolIcon("capture")).toBe("Camera");
    expect(superBrowserToolCategory("snapshot")).toBe("search");
    expect(superBrowserToolCategory("click_ref")).toBe("agent");
  });

  it("summarizes inputs without quoting typed or filled text", () => {
    expect(
      superBrowserToolSummary("navigate", { action: "goto", url: "https://example.com/" }),
    ).toBe("https://example.com/");
    expect(superBrowserToolSummary("navigate", { action: "back" })).toBe("Back");
    expect(superBrowserToolSummary("har_stop", { kind: "har", action: "stop", name: "flow" })).toBe(
      "flow",
    );
    expect(
      superBrowserToolSummary("fill_ref", { ref: "e3", text: "hunter2-secret", submit: true }),
    ).toBe("e3 · 14 chars · Enter ↵");
    expect(
      superBrowserToolSummary("input", { event: { kind: "type", text: "secret typed" } }),
    ).toBe("type 12 chars");
    expect(
      superBrowserToolSummary("input", { event: { kind: "click", point: { x: 10.4, y: 20.6 } } }),
    ).toBe("click 10, 21");
    expect(superBrowserToolSummary("viewport", { width: 800, height: 600 })).toBe("800×600");
    expect(superBrowserToolSummary("press_key", { key: "Enter" })).toBe("Enter");
    expect(superBrowserToolSummary("wait_for", { text: "Welcome", networkIdle: true })).toMatch(
      /Welcome/,
    );
  });
});

describe("Super Browser output parsing", () => {
  it("unwraps a bare browser state from an MCP text part", () => {
    const parsed = parseSuperBrowserOutput(mcpText(STATE));
    expect(parsed.state?.url).toBe("https://example.com/");
    expect(superBrowserStateFields(parsed.state)).toEqual([
      ["Title", "Example Domain"],
      ["URL", "https://example.com/"],
      ["Viewport", "1280×800"],
      ["Control", "other · Paseo web · SuperDev"],
      ["Viewers", "1"],
    ]);
  });

  it("reads the locked-tab error envelope as plain text, with no state", () => {
    const message =
      "The user has taken exclusive control of this browser tab (Paseo web · SuperDev · mxf7r6fylqh7). Request the user release it.";
    const parsed = parseSuperBrowserOutput({
      content: [{ type: "text", text: message }],
      details: {},
      isError: true,
    });
    expect(parsed.state).toBeNull();
    expect(parsed.texts).toEqual([message]);
  });

  it("flags capture images without keeping base64", () => {
    const parsed = parseSuperBrowserOutput({
      content: [
        { type: "text", text: JSON.stringify(STATE) },
        { type: "image", data: "QUJD", mimeType: "image/jpeg" },
      ],
    });
    expect(parsed.hasImage).toBe(true);
    expect(JSON.stringify(parsed)).not.toContain("QUJD");
  });

  it("splits snapshot state JSON from the accessibility tree text", () => {
    const parsed = parseSuperBrowserOutput({
      content: [
        { type: "text", text: JSON.stringify(STATE) },
        { type: "text", text: '- heading "Example" [ref=e1]' },
      ],
    });
    // The snapshot payload arrives through the supervisor result, not the text envelope.
    const withResult = parseSuperBrowserOutput(
      mcpText({
        state: STATE,
        result: {
          text: '- heading "Example" [ref=e1]',
          nodeCount: 4,
          refCount: 1,
          truncated: false,
        },
      }),
    );
    expect(superBrowserSnapshot(withResult).text).toContain("[ref=e1]");
    expect(superBrowserSnapshot(withResult).nodeCount).toBe(4);
    expect(parsed.state?.title).toBe("Example Domain");
  });

  it("reads logs, performance, files, dialogs, waits, and selections", () => {
    const logs = parseSuperBrowserOutput(
      mcpText({
        entries: [
          {
            id: 1,
            kind: "network",
            method: "GET",
            url: "https://example.com/a",
            status: 500,
            durationMs: 42,
          },
          { id: 2, kind: "console", level: "error", text: "boom" },
        ],
        latestId: 9,
        dropped: 3,
      }),
    );
    expect(superBrowserLogs(logs).entries).toHaveLength(2);
    expect(superBrowserLogs(logs).latestId).toBe(9);

    const perf = parseSuperBrowserOutput(
      mcpText({
        vitals: {
          navigation: { ttfbMs: 120.4, domContentLoadedMs: 300, loadMs: 900 },
          paintMs: { "first-contentful-paint": 250 },
          cumulativeLayoutShift: 0.02,
          resources: {
            count: 12,
            slowest: [{ url: "https://example.com/big.js", durationMs: 700 }],
          },
        },
      }),
    );
    expect(superBrowserPerformance(perf).fields).toContainEqual(["TTFB", "120 ms"]);
    expect(superBrowserPerformance(perf).slowest[0]?.url).toContain("big.js");

    const shot = parseSuperBrowserOutput(
      mcpText({ path: "/tmp/shot.png", bytes: 2048, width: 800, height: 600, scope: "viewport" }),
    );
    expect(superBrowserFile(shot)).toMatchObject({
      path: "/tmp/shot.png",
      bytes: 2048,
      width: 800,
    });

    expect(superBrowserDialog(parseSuperBrowserOutput(mcpText(null)))).toBeNull();
    expect(
      superBrowserDialog(parseSuperBrowserOutput(mcpText({ type: "confirm", message: "Sure?" }))),
    ).toMatchObject({ type: "confirm", message: "Sure?" });

    expect(
      superBrowserWait(
        parseSuperBrowserOutput(
          mcpText({ matched: false, waitedMs: 10000, unmet: ["the network is not idle"] }),
        ),
      ),
    ).toMatchObject({ matched: false, waitedMs: 10000, unmet: ["the network is not idle"] });

    expect(superBrowserSelected(parseSuperBrowserOutput(mcpText({ selected: ["Home"] })))).toEqual([
      "Home",
    ]);
  });

  it("never carries storage values into the view model", () => {
    const parsed = parseSuperBrowserOutput(
      mcpText({
        url: "https://example.com/",
        cookies: {
          total: 1,
          entries: [{ name: "session", value: "tok-secret", domain: ".example.com" }],
        },
        localStorage: { total: 1, entries: { token: "local-secret" } },
        sessionStorage: { total: 0, entries: {} },
      }),
    );
    const view = superBrowserStorage(parsed);
    expect(view.cookies?.names).toEqual(["session"]);
    expect(view.localStorage?.names).toEqual(["token"]);
    expect(JSON.stringify(view)).not.toContain("secret");
  });

  it("reads evaluate results", () => {
    const parsed = parseSuperBrowserOutput(
      mcpText({ ok: true, type: "string", text: '"hi"', truncated: false }),
    );
    expect(superBrowserEvaluate(parsed)).toMatchObject({ ok: true, type: "string", text: '"hi"' });
  });
});
