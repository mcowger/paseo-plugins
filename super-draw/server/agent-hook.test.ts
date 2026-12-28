import type { PluginServerContext } from "@getpaseo/plugin/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import contribute from "../index.server";
import { agentSettings } from "../shared/settings";

vi.mock("./handlers", () => ({
  createFile: vi.fn(),
  getRuntimeChunk: vi.fn(),
  getRuntimeInfo: vi.fn(),
  listFiles: vi.fn(),
  readFile: vi.fn(),
  statFile: vi.fn(),
  writeFile: vi.fn(),
}));
vi.mock("./mcp", () => ({
  startMcpServer: async () => ({
    urlFor: () => "http://127.0.0.1:1234/mcp/test",
    close: async () => {},
  }),
}));

afterEach(() => vi.restoreAllMocks());

type Request = {
  config: { provider: string; cwd: string; mcpServers?: Record<string, unknown> };
  env: Record<string, string>;
};
async function runHook(provider: string, settings: unknown, existing?: Record<string, unknown>) {
  let hook: (event: { request: Request }) => Promise<Request> = async ({ request }) => request;
  const server = {
    registerSettings: () => ({
      read: async () => {
        if (settings instanceof Error) throw settings;
        return settings;
      },
    }),
    handle: vi.fn(),
    addHook: (event: string, callback: typeof hook) => {
      expect(event).toBe("agent.create.before");
      hook = callback;
    },
  };
  const cleanup = contribute(server as unknown as PluginServerContext);
  const request: Request = {
    config: { provider, cwd: "/project", mcpServers: existing },
    env: { KEEP: "yes" },
  };
  try {
    return { request, result: await hook({ request }) };
  } finally {
    await cleanup();
  }
}

describe("agent creation hook", () => {
  it("defaults Pi injection off", async () => {
    const values = agentSettings.schema.parse({});
    expect(values.enablePiMcp).toBe(false);
    const { request, result } = await runHook("pi/model", { status: "ready", values });
    expect(result).toBe(request);
  });
  it("preserves requests when Pi settings are unavailable or invalid", async () => {
    for (const settings of [
      { status: "invalid" },
      { status: "ready", values: { enablePiMcp: false } },
      new Error("EACCES"),
    ]) {
      const { request, result } = await runHook("pi", settings);
      expect(result).toBe(request);
    }
  });
  it("injects for OMP without consulting Pi settings", async () => {
    for (const provider of ["omp", "omp/openai/model", " OMP/model ", "codex"]) {
      const { result } = await runHook(provider, new Error("EACCES"));
      expect(result.config.mcpServers?.["super-draw"]).toEqual({
        type: "http",
        url: "http://127.0.0.1:1234/mcp/test",
      });
    }
  });
  it("preserves existing servers and environment for enabled Pi", async () => {
    const { result } = await runHook(
      "pi/model",
      { status: "ready", values: { enablePiMcp: true } },
      { other: { type: "http", url: "http://localhost/other" } },
    );
    expect(result.env).toEqual({ KEEP: "yes" });
    expect(result.config.mcpServers).toEqual({
      other: { type: "http", url: "http://localhost/other" },
      "super-draw": { type: "http", url: "http://127.0.0.1:1234/mcp/test" },
    });
  });
  it("leaves manual Super Draw servers and unknown providers unchanged", async () => {
    for (const [provider, existing] of [
      ["omp", { "super-draw": { type: "http", url: "http://localhost/manual" } }],
      ["unknown", undefined],
    ] as const) {
      const { request, result } = await runHook(
        provider,
        { status: "ready", values: { enablePiMcp: true } },
        existing,
      );
      expect(result).toBe(request);
    }
  });
});
