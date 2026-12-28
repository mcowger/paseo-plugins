import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import type { Readable, Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import { PathError } from "./paths";
import { runtimeHtml } from "./runtime.gen";

// Renders a scene with the bundled offline Excalidraw runtime in a throwaway headless Chromium.
// Chromium is driven over its DevTools pipe rather than through the Playwright library: Paseo
// bundles plugin server code into one evaluated script, where a library cannot find its own files.

const RENDER_TIMEOUT_MS = 30_000;
const INSTALL_HINT =
  "Install it on the daemon host with `npx playwright@1.64.1 install --with-deps chromium-headless-shell`, or set SUPER_DRAW_CHROMIUM_PATH to a Chromium or Chrome executable.";

const NETWORK_OFF = [
  "--disable-background-networking",
  "--disable-component-update",
  "--disable-sync",
  "--host-resolver-rules=MAP * ~NOTFOUND",
  // A dead proxy, including for loopback, catches requests to literal IP addresses.
  "--proxy-server=http://127.0.0.1:1",
  "--proxy-bypass-list=<-loopback>",
  "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
];

/** Browsers in Playwright's download cache, newest revision first, headless shell preferred. */
async function cachedBrowsers(): Promise<string[]> {
  const home = homedir();
  const cache =
    process.env.PLAYWRIGHT_BROWSERS_PATH ||
    (process.platform === "darwin"
      ? path.join(home, "Library", "Caches", "ms-playwright")
      : process.platform === "win32"
        ? path.join(
            process.env.LOCALAPPDATA ?? path.join(home, "AppData", "Local"),
            "ms-playwright",
          )
        : path.join(process.env.XDG_CACHE_HOME || path.join(home, ".cache"), "ms-playwright"));
  const entries = await readdir(cache).catch(() => []);
  const found: string[] = [];
  const suffix = process.platform === "win32" ? ".exe" : "";
  for (const [prefix, names] of [
    ["chromium_headless_shell-", ["chrome-headless-shell", "headless_shell"]],
    ["chromium-", ["chrome"]],
  ] as const) {
    const revisions = entries
      .filter((entry) => entry.startsWith(prefix))
      .sort((a, b) => Number(b.slice(prefix.length)) - Number(a.slice(prefix.length)));
    for (const revision of revisions) {
      const directory = path.join(cache, revision);
      for (const platform of await readdir(directory).catch(() => [])) {
        for (const name of names) found.push(path.join(directory, platform, name + suffix));
      }
    }
  }
  return found;
}

function systemBrowsers(): string[] {
  if (process.platform === "darwin") {
    return ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"];
  }
  if (process.platform === "win32") {
    return [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"]]
      .filter((root) => root !== undefined)
      .map((root) => path.join(root, "Google", "Chrome", "Application", "chrome.exe"));
  }
  const directories = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  return ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable"].flatMap((name) =>
    directories.map((directory) => path.join(directory, name)),
  );
}

async function findBrowser(): Promise<string> {
  const configured = process.env.SUPER_DRAW_CHROMIUM_PATH;
  if (configured) {
    if (existsSync(configured)) return configured;
    throw new PathError(`SUPER_DRAW_CHROMIUM_PATH does not exist: ${configured}. ${INSTALL_HINT}`);
  }
  const found = [...(await cachedBrowsers()), ...systemBrowsers()].find((file) => existsSync(file));
  if (found) return found;
  throw new PathError(`Rendering a preview needs Chromium, and none was found. ${INSTALL_HINT}`);
}

interface CdpMessage {
  id?: number;
  method?: string;
  result?: Record<string, unknown>;
  error?: { message: string };
}

async function renderOnce(executable: string, directory: string, sceneText: string) {
  const page = path.join(directory, "runtime.html");
  await writeFile(page, runtimeHtml);
  const child = spawn(
    executable,
    [
      "--headless",
      "--remote-debugging-pipe",
      `--user-data-dir=${path.join(directory, "profile")}`,
      "--no-first-run",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--js-flags=--max-old-space-size=512",
      ...NETWORK_OFF,
      // Chromium refuses to start its sandbox as root.
      ...(process.getuid?.() === 0 ? ["--no-sandbox"] : []),
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] },
  );
  const input = child.stdio[3] as Writable;
  const output = child.stdio[4] as Readable;

  let stderr = "";
  child.stderr?.on("data", (data: Buffer) => {
    stderr = (stderr + data.toString()).slice(-2000);
  });

  const pending = new Map<number, (message: CdpMessage) => void>();
  let loaded: () => void = () => {};
  const load = new Promise<void>((resolve) => {
    loaded = resolve;
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const failed = new Promise<never>((_, reject) => {
    const fail = (reason: string) => reject(new PathError(`Preview rendering failed: ${reason}`));
    timer = setTimeout(
      () => fail(`timed out after ${RENDER_TIMEOUT_MS / 1000} s`),
      RENDER_TIMEOUT_MS,
    );
    child.on("error", (error) => fail(`could not start ${executable}: ${error.message}`));
    child.on("exit", () =>
      fail(`Chromium exited early (${executable}). ${stderr.trim()}\n${INSTALL_HINT}`),
    );
    // A closed pipe is reported by the exit handler.
    input.on("error", () => {});
    output.on("error", () => {});
  });

  let buffered: Buffer[] = [];
  output.on("data", (data: Buffer) => {
    let start = 0;
    for (let end = data.indexOf(0); end !== -1; end = data.indexOf(0, start)) {
      buffered.push(data.subarray(start, end));
      const message = JSON.parse(Buffer.concat(buffered).toString("utf8")) as CdpMessage;
      buffered = [];
      start = end + 1;
      if (message.id !== undefined) pending.get(message.id)?.(message);
      else if (message.method === "Page.loadEventFired") loaded();
    }
    if (start < data.length) buffered.push(data.subarray(start));
  });

  let nextId = 0;
  const send = (method: string, params: object, sessionId?: string) =>
    Promise.race([
      failed,
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const id = ++nextId;
        pending.set(id, (message) => {
          pending.delete(id);
          if (message.error)
            reject(new PathError(`Preview rendering failed: ${message.error.message}`));
          else resolve(message.result ?? {});
        });
        input.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
      }),
    ]);

  try {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const session = (await send("Target.attachToTarget", { targetId, flatten: true }))
      .sessionId as string;
    await send("Page.enable", {}, session);
    await send("Page.navigate", { url: pathToFileURL(page).href }, session);
    await Promise.race([failed, load]);
    const reply = (await send(
      "Runtime.evaluate",
      {
        expression: `window.superDrawRender(${JSON.stringify(sceneText)})`,
        awaitPromise: true,
        returnByValue: true,
      },
      session,
    )) as {
      result?: { value?: unknown };
      exceptionDetails?: { exception?: { description?: string }; text: string };
    };
    if (reply.exceptionDetails || typeof reply.result?.value !== "string") {
      const detail = reply.exceptionDetails;
      throw new PathError(
        `Preview rendering failed: ${detail?.exception?.description ?? detail?.text ?? "no image returned"}`,
      );
    }
    return reply.result.value;
  } finally {
    clearTimeout(timer);
    if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
      const exited = new Promise((resolve) => child.once("exit", resolve));
      child.kill("SIGKILL");
      await exited;
    }
  }
}

let queue: Promise<unknown> = Promise.resolve();

/** Render scene JSON to a base64 PNG. One browser runs at a time to bound memory use. */
export function renderScenePng(sceneText: string): Promise<string> {
  const result = queue.then(async () => {
    const executable = await findBrowser();
    const directory = await mkdtemp(path.join(tmpdir(), "super-draw-preview-"));
    try {
      return await renderOnce(executable, directory, sceneText);
    } finally {
      await rm(directory, { recursive: true, force: true, maxRetries: 3 });
    }
  });
  queue = result.catch(() => undefined);
  return result;
}
