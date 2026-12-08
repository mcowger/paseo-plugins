import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";
import { computeRuntimeFingerprint as computeScriptFingerprint } from "../scripts/runtime-fingerprint.mjs";
import {
  computeRuntimeFingerprint,
  isBundleFingerprint,
  runtimeFingerprintFiles,
} from "./runtime-fingerprint";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "super-browser-fingerprint-"));
  await mkdir(join(root, "server"), { recursive: true });
  await mkdir(join(root, "scripts"), { recursive: true });
  await mkdir(join(root, "shared"), { recursive: true });
  await writeFile(join(root, "shared", "s.ts"), "export const s = 1;\n");
  await writeFile(join(root, "server", "a.ts"), "export const a = 1;\n");
  await writeFile(join(root, "server", "a.test.ts"), "export const testOnly = true;\n");
  await writeFile(join(root, "package.json"), '{"name":"fixture"}\n');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

it("agrees with the scripts implementation on the same tree", async () => {
  expect(await computeRuntimeFingerprint(root)).toBe(await computeScriptFingerprint(root));
});

it("changes when a bundled source changes, not when a test changes", async () => {
  const before = await computeRuntimeFingerprint(root);
  await writeFile(join(root, "server", "a.test.ts"), "export const testOnly = false;\n");
  expect(await computeRuntimeFingerprint(root)).toBe(before);

  await writeFile(join(root, "server", "a.ts"), "export const a = 2;\n");
  const after = await computeRuntimeFingerprint(root);
  expect(after).not.toBe(before);
  expect(isBundleFingerprint(after)).toBe(true);
});

it("changes when a shared source changes", async () => {
  const before = await computeRuntimeFingerprint(root);
  await writeFile(join(root, "shared", "s.ts"), "export const s = 2;\n");
  expect(await computeRuntimeFingerprint(root)).not.toBe(before);
});

it("excludes test files from the fingerprint inputs", async () => {
  const files = await runtimeFingerprintFiles(root);
  expect(files).toContain("server/a.ts");
  expect(files).toContain("shared/s.ts");
  expect(files).not.toContain("server/a.test.ts");
  expect(files).toContain("package.json");
  expect(files).toContain("scripts/agent-browser-native.mjs");
  expect(files).toContain("scripts/chromium-release.mjs");
});

it("matches the script implementation on this repository", async () => {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  expect(await computeRuntimeFingerprint(repoRoot)).toBe(await computeScriptFingerprint(repoRoot));
});
