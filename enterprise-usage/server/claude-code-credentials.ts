import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export interface ClaudeCodeCredentials {
  accessToken: string;
  expiresAt: number | null;
  subscriptionType: string | null;
}

// Claude Code refreshes its own login; this only reads the stored OAuth token and never rotates it.
export async function readClaudeCodeCredentials(): Promise<ClaudeCodeCredentials | null> {
  const directory = process.env.CLAUDE_CONFIG_DIR?.trim() || join(homedir(), ".claude");
  let oauth: unknown;
  try {
    oauth = (
      JSON.parse(await readFile(join(directory, ".credentials.json"), "utf8")) as Record<
        string,
        unknown
      >
    ).claudeAiOauth;
  } catch {
    return null;
  }
  if (oauth === null || typeof oauth !== "object") return null;
  const { accessToken, expiresAt, subscriptionType } = oauth as Record<string, unknown>;
  if (typeof accessToken !== "string" || !accessToken.trim()) return null;
  return {
    accessToken: accessToken.trim(),
    expiresAt: typeof expiresAt === "number" && Number.isFinite(expiresAt) ? expiresAt : null,
    subscriptionType:
      typeof subscriptionType === "string" && subscriptionType.trim()
        ? subscriptionType.trim()
        : null,
  };
}
