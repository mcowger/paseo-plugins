import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import { expect, it } from "vitest";

it("builds a compact class-free client for Hermes", async () => {
  const { outputFiles } = await build({
    entryPoints: ["index.client.tsx"],
    bundle: true,
    format: "cjs",
    platform: "neutral",
    target: "es2020",
    supported: { "async-await": false },
    jsx: "automatic",
    external: ["@getpaseo/*", "react", "react-native", "@tanstack/react-query", "zod"],
    write: false,
  });
  const bundle = outputFiles[0]?.text ?? "";
  expect(bundle).not.toBe("");
  expect(Buffer.byteLength(bundle)).toBeLessThan(300 * 1024);
  expect(bundle.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")).not.toMatch(
    /\bclass\s+[A-Za-z0-9_$]+|\bclass\s*\{|=\s*class\b/,
  );

  const platforms: Partial<Record<NodeJS.Platform, string>> = {
    linux: "linux64",
    darwin: "osx",
    win32: "win64",
  };
  const platform = platforms[process.platform];
  const binary = process.platform === "win32" ? "hermesc.exe" : "hermesc";
  const compiler = `node_modules/react-native/sdks/hermesc/${platform}-bin/${binary}`;
  if (existsSync(compiler)) {
    const dir = mkdtempSync(join(tmpdir(), "worktree-policy-"));
    const output = join(dir, "client.hbc");
    try {
      execFileSync(compiler, ["-emit-binary", "-out", output, "-"], {
        input: `(function(require, module, exports, Promise) {\n${bundle}\n})`,
      });
      expect(statSync(output).size).toBeGreaterThan(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});
