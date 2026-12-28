import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Hands the plugin data directory to the processes the plugin starts. */
export const DATA_DIR_ENV = "SUPER_BROWSER_DATA_DIR";

let configuredDataDir: string | undefined;

/** Called by the plugin server with the host-provided `server.dataDir`. */
export function configureDataDir(dataDir: string | undefined): void {
  configuredDataDir = dataDir;
}

/** Where the host puts this plugin's data for a Paseo home. */
export function dataDirForHome(paseoHome: string): string {
  return join(paseoHome, "plugin-data", "super-browser");
}

/**
 * The host's data directory, as configured or inherited. The Paseo home fallback covers the
 * manifest build, standalone scripts and MCP entries stored by earlier releases.
 */
export function resolveDataDir(): string {
  return (
    configuredDataDir ??
    (process.env[DATA_DIR_ENV] ||
      dataDirForHome(process.env.PASEO_HOME || join(homedir(), ".paseo")))
  );
}

export function resolveBrowserRuntimeRoot(dataDir: string): string {
  let directory: string;
  try {
    directory = readFileSync(join(dataDir, "runtime-current"), "utf8").trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return join(dataDir, "runtime");
    throw error;
  }
  if (
    !/^\.runtime-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
      directory,
    )
  ) {
    throw new Error("Super Browser runtime pointer is invalid");
  }
  return join(dataDir, directory);
}
