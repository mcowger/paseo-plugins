// Fingerprint of everything that goes into the supervisor/MCP bundles.
// The prepared runtime records this in `bundle-fingerprint`; the plugin server
// recomputes it from the installed sources and rebuilds (then restarts a stale
// supervisor) when the recorded value no longer matches. Keep the algorithm in
// lockstep with scripts/runtime-fingerprint.mjs — a test asserts both agree.
import { createHash } from "node:crypto";
import type { Dirent } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
export const BUNDLE_FINGERPRINT_FILENAME = "bundle-fingerprint";

const EXTRA_FILES = [
  "package.json",
  "scripts/agent-browser-native.mjs",
  "scripts/chromium-release.mjs",
  "scripts/prepare-runtime.mjs",
  "scripts/replace-runtime.mjs",
  "scripts/runtime-fingerprint.mjs",
] as const;

export function isBundleFingerprint(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
}

async function collectTreeFiles(dir: string, root: string, out: string[]): Promise<void> {
  let entries: Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules") await collectTreeFiles(full, root, out);
    } else if (entry.isFile() && !/\.test\.tsx?$/u.test(entry.name)) {
      out.push(relative(root, full).split(sep).join("/"));
    }
  }
}

export async function runtimeFingerprintFiles(root: string): Promise<string[]> {
  const files: string[] = [];
  // server/ holds the bundle entries and their implementation; shared/ holds the
  // schemas and contracts both bundles import — a change in either changes the bundle.
  await collectTreeFiles(join(root, "server"), root, files);
  await collectTreeFiles(join(root, "shared"), root, files);
  for (const file of EXTRA_FILES) files.push(file);
  return [...new Set(files)].sort();
}

export async function computeRuntimeFingerprint(root: string): Promise<string> {
  const hash = createHash("sha256");
  hash.update("super-browser-runtime-v1\0");
  for (const rel of await runtimeFingerprintFiles(root)) {
    let content: Buffer;
    try {
      content = await readFile(join(root, ...rel.split("/")));
    } catch {
      continue;
    }
    hash.update(`${rel}\0`);
    hash.update(content);
    hash.update("\0");
  }
  return hash.digest("hex");
}

export async function readBundleFingerprint(runtimeRoot: string): Promise<string | null> {
  try {
    const value = (await readFile(join(runtimeRoot, BUNDLE_FINGERPRINT_FILENAME), "utf8")).trim();
    return isBundleFingerprint(value) ? value : null;
  } catch {
    return null;
  }
}
