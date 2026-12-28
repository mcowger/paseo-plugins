import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, it } from "vitest";

it("ships an offline runtime matching its sources", async () => {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    ["scripts/build-runtime.mjs", "--check"],
    {
      cwd: process.cwd(),
      timeout: 60_000,
      maxBuffer: 1024 * 1024,
    },
  );
  expect(stdout).toContain("runtime");
}, 65_000);
