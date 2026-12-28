import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const FOLDER_PROFILE_FILE = ".paseo-profile.json";

interface Profile {
  name: string;
  provider: string;
  model?: string | undefined;
  thinkingOptionId?: string | undefined;
}

interface Config {
  provider: string;
  cwd: string;
  model?: string | undefined;
  thinkingOptionId?: string | undefined;
}

/**
 * The config with the model and thinking level of the profile named in `<cwd>/.paseo-profile.json`.
 * Unchanged without that file. Parent folders are not read.
 */
export async function applyFolderProfile<T extends Config>(
  config: T,
  listProfiles: () => Promise<readonly Profile[]>,
): Promise<T> {
  let text: string;
  try {
    text = await readFile(join(config.cwd, FOLDER_PROFILE_FILE), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return config;
    throw error;
  }
  const { profile: name } = JSON.parse(text) as { profile?: unknown };
  const profile = (await listProfiles()).find((candidate) => candidate.name === name);
  if (!profile) throw new Error(`no agent profile named ${JSON.stringify(name)}`);
  if (profile.provider !== config.provider) return config;
  return {
    ...config,
    ...(profile.model && { model: profile.model }),
    ...(profile.thinkingOptionId && { thinkingOptionId: profile.thinkingOptionId }),
  };
}
