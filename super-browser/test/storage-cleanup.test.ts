import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  pruneStaleRuntimes,
  removeOrphanProfiles,
  workspaceProfileName,
} from "../server/storage-cleanup";

let home: string;
let root: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "super-browser-cleanup-"));
  root = join(home, "plugin-data", "super-browser");
  await mkdir(join(root, "profiles"), { recursive: true });
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

const profile = (id: string) => join(root, "profiles", workspaceProfileName(id));

it("removes only profiles of unlisted workspaces", async () => {
  await mkdir(profile("live"));
  await mkdir(profile("gone"));

  const removed = await removeOrphanProfiles(root, async () => {
    // Opened while the list was in flight, so absent from the answer.
    await mkdir(profile("new"));
    return [{ id: "live" }];
  });

  expect(removed).toBe(1);
  expect((await readdir(join(root, "profiles"))).sort()).toEqual(
    [workspaceProfileName("live"), workspaceProfileName("new")].sort(),
  );
});

it("keeps every profile when the list is empty or fails", async () => {
  await mkdir(profile("a"));

  await removeOrphanProfiles(root, async () => []);
  await expect(
    removeOrphanProfiles(root, async () => {
      throw new Error("daemon unavailable");
    }),
  ).rejects.toThrow("daemon unavailable");

  expect(await readdir(join(root, "profiles"))).toHaveLength(1);
});

it("strips superseded builds but keeps the current, own and freshly staged ones", async () => {
  const names = [1, 2, 3, 4].map((n) => `.runtime-0000000${n}-0000-4000-8000-000000000000`);
  const [stale, current, own, staging] = names as [string, string, string, string];
  const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
  for (const name of names) {
    await mkdir(join(root, name, "chromium"), { recursive: true });
    await mkdir(join(root, name, "node_modules"));
    await writeFile(join(root, name, "super-browser-mcp.cjs"), "");
    if (name !== staging) await utimes(join(root, name), old, old);
  }
  await writeFile(join(root, "runtime-current"), `${current}\n`);

  await pruneStaleRuntimes(root, join(root, own));

  expect(await readdir(join(root, stale))).toEqual(["super-browser-mcp.cjs"]);
  for (const name of [current, own, staging]) {
    expect(await readdir(join(root, name))).toHaveLength(3);
  }
});
