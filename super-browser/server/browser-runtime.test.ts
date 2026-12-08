/** A missing browser runtime is prepared from the plugin's own script, once, on demand. */
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { ensureBrowserRuntime } from "./browser";

let paseoHome: string;
let pluginDir: string;
let counterPath: string;
let savedEnv: NodeJS.ProcessEnv;

beforeEach(async () => {
  savedEnv = { ...process.env };
  paseoHome = await mkdtemp(join(tmpdir(), "super-browser-home-"));
  pluginDir = await mkdtemp(join(tmpdir(), "super-browser-plugin-"));
  counterPath = join(pluginDir, "prepare-count.txt");
  await mkdir(join(pluginDir, "scripts"), { recursive: true });
  await writeFile(
    join(pluginDir, "scripts", "prepare-runtime.mjs"),
    [
      'import { mkdir, writeFile, appendFile } from "node:fs/promises";',
      'import { join } from "node:path";',
      "await appendFile(process.env.SUPER_BROWSER_PREPARE_COUNTER, 'x\\n');",
      'const runtimeRoot = join(process.env.PASEO_HOME, "plugin-data", "super-browser", "runtime");',
      "await mkdir(runtimeRoot, { recursive: true });",
      'await writeFile(join(runtimeRoot, "supervisor.cjs"), "// prepared\\n");',
      "",
    ].join("\n"),
  );
  await writeFile(
    join(paseoHome, "config.json"),
    JSON.stringify({ plugins: { "super-browser": { path: pluginDir } } }),
  );
  process.env.PASEO_HOME = paseoHome;
  process.env.SUPER_BROWSER_PREPARE_COUNTER = counterPath;
});

afterEach(async () => {
  process.env = savedEnv;
  await rm(paseoHome, { recursive: true, force: true });
  await rm(pluginDir, { recursive: true, force: true });
});

it("runs the plugin prepare script when the runtime is missing, then leaves it alone", async () => {
  await ensureBrowserRuntime();
  const supervisor = await readFile(
    join(paseoHome, "plugin-data", "super-browser", "runtime", "supervisor.cjs"),
    "utf8",
  );
  expect(supervisor).toContain("// prepared");
  await ensureBrowserRuntime();
  expect(await readFile(counterPath, "utf8")).toBe("x\n");
});

it("reports the missing runtime when no plugin directory is configured", async () => {
  await rm(join(paseoHome, "config.json"));
  await expect(ensureBrowserRuntime()).rejects.toThrow(/supervisor runtime is missing/);
});
