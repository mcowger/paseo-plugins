import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyFolderProfile } from "../server/folder-profile";

const folders: string[] = [];
afterAll(() => Promise.all(folders.map((f) => rm(f, { recursive: true, force: true }))));
async function folder(file?: string) {
  const cwd = await mkdtemp(join(tmpdir(), "folder-profile-"));
  folders.push(cwd);
  if (file !== undefined) await writeFile(join(cwd, ".paseo-profile.json"), file);
  return cwd;
}
const profiles = async () => [
  { name: "Chat", provider: "omp", model: "m/chat", thinkingOptionId: "medium" },
];
const asked = (cwd: string, provider = "omp") => ({ provider, cwd, model: "m/other" });

test("applies the named profile", async () => {
  const cwd = await folder('{"profile":"Chat"}');
  expect(await applyFolderProfile(asked(cwd), profiles)).toEqual({
    provider: "omp", cwd, model: "m/chat", thinkingOptionId: "medium",
  } as never);
});

test("leaves other folders and providers alone", async () => {
  const plain = asked(await folder());
  expect(await applyFolderProfile(plain, profiles)).toBe(plain);
  const other = asked(await folder('{"profile":"Chat"}'), "codex");
  expect(await applyFolderProfile(other, profiles)).toBe(other);
});

test.each(["not json", '{"profile":"Missing"}'])("rejects %s", async (text) => {
  await expect(applyFolderProfile(asked(await folder(text)), profiles)).rejects.toThrow();
});
