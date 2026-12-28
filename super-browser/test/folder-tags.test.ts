import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FOLDER_TAGS_FILE, readFolderTags } from "../server/folder-tags";

describe("folder tags", () => {
  let folder: string;
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "super-browser-tags-"));
  });
  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });
  const declare = (text: string) => writeFile(join(folder, FOLDER_TAGS_FILE), text);

  it("reads the folder's tags", async () => {
    await declare('{"tags":["no-superbrowser"]}');
    expect(await readFolderTags(folder)).toEqual({ "no-superbrowser": "" });
  });

  it("has no tags without a file, and does not inherit a parent's", async () => {
    await declare('{"tags":["no-superbrowser"]}');
    const child = join(folder, "child");
    await mkdir(child);
    expect(await readFolderTags(child)).toEqual({});
  });

  it.each(["not json", '{"tags":"no-superbrowser"}', "{}"])("rejects %s", async (text) => {
    await declare(text);
    await expect(readFolderTags(folder)).rejects.toThrow();
  });
});
