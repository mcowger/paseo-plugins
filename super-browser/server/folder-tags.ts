import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

export const FOLDER_TAGS_FILE = ".super-browser.json";

const folderTagsSchema = z.object({ tags: z.array(z.string().min(1)) });

/**
 * The tags declared by `<cwd>/.super-browser.json`, as labels without a value. Parent folders are not read.
 * No file means no tags; an unreadable or malformed file throws.
 */
export async function readFolderTags(cwd: string): Promise<Record<string, string>> {
  let text: string;
  try {
    text = await readFile(join(cwd, FOLDER_TAGS_FILE), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
  const { tags } = folderTagsSchema.parse(JSON.parse(text));
  return Object.fromEntries(tags.map((tag) => [tag, ""]));
}
