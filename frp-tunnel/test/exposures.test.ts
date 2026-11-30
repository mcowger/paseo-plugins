import { describe, expect, it } from "vitest";
import { createExposureRegistry } from "../server/exposures.js";
import type { FrpSettings } from "../shared/settings.js";

type Provider = Parameters<typeof createExposureRegistry>[0];

const ref = { workspaceId: "w1", scriptName: "web" };
type Script = { scriptName: string; type: string; lifecycle: string; port: number };
const running = (port = 3000): Script[] => [
  { scriptName: "web", type: "service", lifecycle: "running", port },
];

function fakePaseo(scripts: () => Script[], workspace: Record<string, unknown> = {}) {
  return {
    workspaces: {
      ref: () => ({
        refresh: async () => ({
          projectDisplayName: "My App",
          gitRuntime: { currentBranch: "feature/login" },
          ...workspace,
          scripts: scripts(),
        }),
      }),
    },
    observeEvents: () => ({
      subscribe: () => undefined,
      ready: Promise.resolve(),
      release: async () => undefined,
    }),
  } as never;
}

/** Provider that reports ready, then runs until aborted (like frpc). */
const longRunning: Provider = {
  id: "frp",
  label: "frp",
  status: async () => ({ status: "available" }),
  open: (_target, { report, signal }) =>
    new Promise<void>((resolve) => {
      report({ type: "ready", url: "https://x.example.com" });
      signal.addEventListener("abort", () => {
        report({ type: "closed", reason: "aborted" });
        resolve();
      });
    }),
};

const noScripts = async () => ({ scriptName: "web", lifecycle: "running", port: 1 });
const options = { readSettings: async (): Promise<FrpSettings> => ({}), runScript: noScripts };

describe("exposure registry", () => {
  it("resolves the port from the daemon, not the caller, and closes on request", async () => {
    const targets: { host: string; port: number }[] = [];
    const registry = createExposureRegistry(
      {
        ...longRunning,
        open: (target, context) => {
          targets.push(target);
          return longRunning.open(target, context);
        },
      },
      options,
    );
    const exposure = await registry.open(
      fakePaseo(() => running(4242)),
      ref,
    );
    expect(targets).toEqual([expect.objectContaining({ host: "127.0.0.1", port: 4242 })]);
    expect(exposure).toMatchObject({ state: "ready", url: "https://x.example.com", port: 4242 });
    expect(await registry.close(ref)).toBe(true);
    expect(registry.list()).toEqual([]);
    expect(await registry.close(ref)).toBe(false);
  });

  it("refuses a service that is not running", async () => {
    const registry = createExposureRegistry(longRunning, options);
    await expect(
      registry.open(
        fakePaseo(() => [
          { scriptName: "web", type: "service", lifecycle: "stopped", port: null as never },
        ]),
        ref,
      ),
    ).rejects.toThrow("web is not running");
  });

  it("returns the existing exposure for a service that is already ready", async () => {
    const registry = createExposureRegistry(longRunning, options);
    const paseo = fakePaseo(() => running());
    await registry.open(paseo, ref);
    await registry.open(paseo, ref);
    expect(registry.list()).toHaveLength(1);
  });

  it("rejects and leaves no entry when the provider fails before ready", async () => {
    const registry = createExposureRegistry(
      {
        ...longRunning,
        open: async () => {
          throw new Error("login failed");
        },
      },
      options,
    );
    await expect(
      registry.open(
        fakePaseo(() => running()),
        ref,
      ),
    ).rejects.toThrow("login failed");
    expect(registry.list()).toEqual([]);
  });

  it("closeAll aborts every exposure", async () => {
    const registry = createExposureRegistry(longRunning, options);
    const paseo = fakePaseo(() => [
      ...running(),
      { scriptName: "api", type: "service", lifecycle: "running", port: 3001 },
    ]);
    await registry.open(paseo, ref);
    await registry.open(paseo, { ...ref, scriptName: "api" });
    await registry.closeAll();
    expect(registry.list()).toEqual([]);
  });

  it("starts a stopped service when asked, then exposes it on the reported port", async () => {
    let scripts: Script[] = [
      { scriptName: "web", type: "service", lifecycle: "stopped", port: null as never },
    ];
    const calls: string[] = [];
    const registry = createExposureRegistry(longRunning, {
      ...options,
      runScript: async (action) => {
        calls.push(action);
        scripts = running(5555);
        return { scriptName: "web", lifecycle: "running", port: 5555 };
      },
    });
    const paseo = fakePaseo(() => scripts);
    await expect(registry.open(paseo, ref)).rejects.toThrow("web is not running");
    expect(calls).toEqual([]);
    const exposure = await registry.open(paseo, ref, { start: true });
    expect(calls).toEqual(["start"]);
    expect(exposure.port).toBe(5555);
  });

  it("stopService closes the exposure before stopping the script", async () => {
    const order: string[] = [];
    const registry = createExposureRegistry(
      {
        ...longRunning,
        open: async (target, context) => {
          const done = longRunning.open(target, context);
          context.signal.addEventListener("abort", () => order.push("closed"));
          return done;
        },
      },
      {
        ...options,
        runScript: async (action) => {
          order.push(action);
          return noScripts();
        },
      },
    );
    const paseo = fakePaseo(() => running());
    await registry.open(paseo, ref);
    await registry.stopService(paseo, ref);
    expect(order).toEqual(["closed", "stop"]);
    expect(registry.list()).toEqual([]);
  });

  it("passes the rendered hostname template to the provider as the slug", async () => {
    const slugs: (string | undefined)[] = [];
    const registry = createExposureRegistry(
      {
        ...longRunning,
        open: (target, context) => {
          slugs.push(target.slug);
          return longRunning.open(target, context);
        },
      },
      { ...options, readSettings: async () => ({ subdomainTemplate: "{project}-{branch}" }) },
    );
    await registry.open(
      fakePaseo(() => running()),
      ref,
    );
    expect(slugs).toEqual(["my-app-feature-login"]);
  });

  it("refuses a script name that is not a service of the workspace", async () => {
    const registry = createExposureRegistry(longRunning, options);
    await expect(
      registry.open(
        fakePaseo(() => running()),
        { ...ref, scriptName: "--evil" },
        { start: true },
      ),
    ).rejects.toThrow("not a service");
  });
});
