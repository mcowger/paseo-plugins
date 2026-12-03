import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildFrpcConfig,
  createFrpTunnelProvider,
  newProxyConfig,
  parseServiceExposureId,
  publicUrl,
} from "../server/frp.js";
import { draftFromSettings, settingsFromDraft } from "../shared/draft.js";
import type { FrpSettings } from "../shared/settings.js";

const SETTINGS = { serverAddr: "frp.example.com", subdomainHost: "t.example.com" };
const TARGET = { id: "x", host: "127.0.0.1", port: 3000 };

// Fake frpc: `--version`, or `-c <file>` where FAKE_MODE picks the log output.
const FAKE_FRPC = `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "--version") { console.log("0.61.1"); process.exit(0); }
const config = fs.readFileSync(args[1], "utf8");
fs.writeFileSync(process.env.FAKE_CONFIG_COPY, config);
const name = /^name = "(.+)"$/m.exec(config)[1];
const mode = process.env.FAKE_MODE;
const log = (msg) => console.log("2026-01-01 00:00:00.000 [I] [proxy/proxy.go:1] [abc] [" + name + "] " + msg);
if (mode === "login-fail") { console.error("[E] login to the server failed: token mismatch"); process.exit(1); }
if (mode === "conflict") { log("start error: router config conflict"); setInterval(() => {}, 1000); }
else { log("start proxy success"); setInterval(() => {}, 1000); }
process.on("SIGTERM", () => process.exit(0));
`;

describe("frpc config", () => {
  it("keeps the token and target in a TOML config and escapes strings", () => {
    const proxy = newProxyConfig({ ...TARGET, host: "::1" });
    const text = buildFrpcConfig({ ...SETTINGS, authToken: 'se"cret' }, proxy);
    expect(text).toContain('serverAddr = "frp.example.com"');
    expect(text).toContain("serverPort = 7000");
    expect(text).toContain('auth.token = "se\\"cret"');
    expect(text).toContain('localIP = "::1"');
    expect(text).toContain("localPort = 3000");
    expect(text).toContain(`subdomain = "${proxy.subdomain}"`);
  });

  it("omits auth when no token is set", () => {
    expect(buildFrpcConfig(SETTINGS, newProxyConfig(TARGET))).not.toContain("auth.");
  });

  it("generates distinct unguessable subdomains", () => {
    const a = newProxyConfig(TARGET).subdomain;
    expect(a).toMatch(/^paseo-[0-9a-f]{16}$/);
    expect(newProxyConfig(TARGET).subdomain).not.toBe(a);
  });

  it("builds the public URL, adding a port only when non-default", () => {
    expect(publicUrl(SETTINGS, "s")).toBe("https://s.t.example.com");
    expect(publicUrl({ ...SETTINGS, publicScheme: "http", publicPort: 80 }, "s")).toBe(
      "http://s.t.example.com",
    );
    expect(publicUrl({ ...SETTINGS, publicPort: 8443 }, "s")).toBe("https://s.t.example.com:8443");
  });
});

describe("frp provider", () => {
  let dir: string;
  let binary: string;
  let env: NodeJS.ProcessEnv;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "frp-test-"));
    binary = join(dir, "frpc");
    await writeFile(binary, FAKE_FRPC);
    await chmod(binary, 0o755);
    env = { ...process.env, FAKE_CONFIG_COPY: join(dir, "seen.toml") };
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  const provider = (settings: FrpSettings, mode = "ok") =>
    createFrpTunnelProvider({
      readSettings: async () => ({ binaryPath: binary, ...settings }),
      env: { ...env, FAKE_MODE: mode },
    });

  it("reports unavailable when the binary is missing", async () => {
    const p = createFrpTunnelProvider({
      readSettings: async () => ({ ...SETTINGS, binaryPath: join(dir, "nope") }),
    });
    const status = await p.status({ signal: new AbortController().signal } as never);
    expect(status).toMatchObject({
      status: "unavailable",
      reason: expect.stringContaining("not installed"),
    });
  });

  it("reports unavailable until the server is configured", async () => {
    const status = await provider({}).status({ signal: new AbortController().signal } as never);
    expect(status).toMatchObject({
      status: "unavailable",
      reason: expect.stringContaining("not configured"),
    });
  });

  it("reports available with version and server", async () => {
    const status = await provider(SETTINGS).status({
      signal: new AbortController().signal,
    } as never);
    expect(status).toEqual({ status: "available", detail: "frpc 0.61.1, frp.example.com:7000" });
  });

  it("reports ready with the public URL, then closes on abort", async () => {
    const events: { type: string; url?: string }[] = [];
    const controller = new AbortController();
    const done = provider(SETTINGS).open(TARGET, {
      report: (event: { type: string; url?: string }) => {
        events.push(event);
        if (event.type === "ready") controller.abort();
      },
      signal: controller.signal,
    } as never);
    await done;
    expect(events.map((e) => e.type)).toEqual(["connecting", "ready", "closed"]);
    expect(events[1]?.url).toMatch(/^https:\/\/paseo-[0-9a-f]{16}\.t\.example\.com$/);
  });

  it("fails before ready when frpc cannot log in", async () => {
    const events: { type: string }[] = [];
    await expect(
      provider(SETTINGS, "login-fail").open(TARGET, {
        report: (event: { type: string }) => events.push(event),
        signal: new AbortController().signal,
      } as never),
    ).rejects.toThrow(/exited before the tunnel became ready.*token mismatch/);
    expect(events.map((e) => e.type)).toEqual(["connecting"]);
  });

  it("stops frpc and fails when the proxy is rejected", async () => {
    await expect(
      provider(SETTINGS, "conflict").open(TARGET, {
        report: () => undefined,
        signal: new AbortController().signal,
      } as never),
    ).rejects.toThrow(/router config conflict/);
  });

  it("refuses to open when unconfigured", async () => {
    await expect(
      provider({}).open(TARGET, {
        report: () => undefined,
        signal: new AbortController().signal,
      } as never),
    ).rejects.toThrow(/not configured/);
  });
});

describe("settings draft", () => {
  it("omits blank fields and parses ports", () => {
    const result = settingsFromDraft({
      ...draftFromSettings({}),
      serverAddr: " frp.example.com ",
      serverPort: "7001",
    });
    expect(result).toEqual({
      values: { publicScheme: "https", serverAddr: "frp.example.com", serverPort: 7001 },
    });
  });

  it("rejects invalid ports", () => {
    expect(
      settingsFromDraft({ ...draftFromSettings({}), serverPort: "abc", publicPort: "70000" }),
    ).toEqual({
      errors: { serverPort: expect.any(String), publicPort: expect.any(String) },
    });
  });

  it("round-trips saved settings", () => {
    const values = {
      serverAddr: "a",
      authToken: "t",
      publicScheme: "http" as const,
      publicPort: 8080,
    };
    expect(settingsFromDraft(draftFromSettings(values))).toEqual({ values });
  });
});

describe("service hostname template", () => {
  const paseo = {
    workspaces: {
      ref: () => ({
        refresh: async () => ({
          projectDisplayName: "My App",
          gitRuntime: { currentBranch: "feature/login" },
        }),
      }),
    },
  } as never;

  const open = async (settings: FrpSettings, id: string, slug?: string) => {
    const events: { type: string; url?: string }[] = [];
    const controller = new AbortController();
    const dir = await mkdtemp(join(tmpdir(), "frp-slug-"));
    const binary = join(dir, "frpc");
    await writeFile(binary, FAKE_FRPC);
    await chmod(binary, 0o755);
    const p = createFrpTunnelProvider({
      readSettings: async () => ({ ...SETTINGS, binaryPath: binary, ...settings }),
      env: { ...process.env, FAKE_CONFIG_COPY: join(dir, "seen.toml"), FAKE_MODE: "ok" },
    });
    await p.open({ id, host: "127.0.0.1", port: 3000, ...(slug ? { slug } : {}) }, {
      paseo,
      signal: controller.signal,
      report: (event: { type: string; url?: string }) => {
        events.push(event);
        if (event.type === "ready") controller.abort();
      },
    } as never);
    await rm(dir, { recursive: true, force: true });
    return events.find((e) => e.type === "ready")?.url;
  };

  it("applies the template to a workspace service", async () => {
    expect(
      await open({ subdomainTemplate: "{project}-{branch}" }, "service:w1:web", "web--x"),
    ).toBe("https://my-app-feature-login.t.example.com");
  });

  it("ignores the daemon's guessable slug and stays random when no template is set", async () => {
    expect(await open({}, "service:w1:web", "web--my-app")).toMatch(
      /^https:\/\/paseo-[0-9a-f]{16}\.t\.example\.com$/,
    );
  });

  it("parses service exposure IDs", () => {
    expect(parseServiceExposureId("service:w1:web:dev")).toEqual({
      workspaceId: "w1",
      scriptName: "web:dev",
    });
    expect(parseServiceExposureId("tun_1")).toBeNull();
    expect(parseServiceExposureId("service:w1:")).toBeNull();
  });
});
