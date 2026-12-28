// Reports whether the prepared runtime bundle (and a running supervisor) matches
// these sources. Exits 1 when the bundle is missing/stale or a running supervisor
// reports a different fingerprint, so a reload cannot silently leave old code live.
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { computeRuntimeFingerprint, readBundleFingerprint } from "./runtime-fingerprint.mjs";

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const paseoHome = process.env.PASEO_HOME || join(homedir(), ".paseo");
const pluginDataRoot =
  process.env.SUPER_BROWSER_DATA_DIR || join(paseoHome, "plugin-data", "super-browser");

async function resolveRuntimeRoot() {
  try {
    const directory = (await readFile(join(pluginDataRoot, "runtime-current"), "utf8")).trim();
    if (
      !/^\.runtime-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
        directory,
      )
    )
      throw new Error("Super Browser runtime pointer is invalid");
    return join(pluginDataRoot, directory);
  } catch (error) {
    if (error?.code === "ENOENT") return join(pluginDataRoot, "runtime");
    throw error;
  }
}

const expected = await computeRuntimeFingerprint(projectRoot);
const runtimeRoot = await resolveRuntimeRoot();
const bundleFingerprint = await readBundleFingerprint(runtimeRoot);

let supervisorReport = "not running";
let stale = bundleFingerprint !== expected;
if (bundleFingerprint === expected) {
  console.log(`bundle: current (${expected.slice(0, 12)}…) in ${runtimeRoot}`);
} else {
  console.log(
    `bundle: ${bundleFingerprint ? `STALE (${bundleFingerprint.slice(0, 12)}…)` : "MISSING fingerprint (legacy bundle)"} in ${runtimeRoot}`,
  );
}

let supervisorDirs = [];
try {
  supervisorDirs = (await readdir(pluginDataRoot, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && entry.name.startsWith("supervisor-v"))
    .map((entry) => join(pluginDataRoot, entry.name))
    .sort();
} catch {}
for (const supervisorRoot of supervisorDirs) {
  try {
    const endpoint = JSON.parse(await readFile(join(supervisorRoot, "runtime.json"), "utf8"));
    let pid = "unknown";
    try {
      pid = (await readFile(join(supervisorRoot, "startup.lock", "pid"), "utf8")).trim();
    } catch {}
    const reported =
      typeof endpoint.bundleFingerprint === "string" ? endpoint.bundleFingerprint : null;
    supervisorReport = `pid ${pid} (${supervisorRoot}), bundle ${reported ? `${reported.slice(0, 12)}…` : "legacy (no fingerprint)"}`;
    if (reported !== expected) stale = true;
  } catch {
    // No endpoint in this root: no supervisor is running under it.
  }
}
console.log(`supervisor: ${supervisorReport}`);
console.log(`sources: ${expected.slice(0, 12)}…`);

if (stale) {
  console.log(
    [
      "",
      "The running code does not match these sources. Rebuild and reload:",
      "  npm run prepare:runtime",
      "  paseo plugin reload super-browser",
      "Reloading rebuilds a stale bundle and restarts a stale supervisor automatically;",
      "open browser sessions restart (profiles/logins are preserved).",
      "Run `npm run runtime:check` again to verify.",
    ].join("\n"),
  );
  process.exit(1);
}
console.log("runtime: current");
