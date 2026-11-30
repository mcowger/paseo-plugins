import { execCommand } from "@getpaseo/plugin/server";
import type { ServiceRef } from "../shared/exposures.js";

const SCRIPT_TIMEOUT_MS = 60_000;

export interface ScriptState {
  scriptName: string;
  lifecycle: string;
  port: number | null;
}

export type RunScript = (action: "start" | "stop", ref: ServiceRef) => Promise<ScriptState>;

/**
 * The plugin API has no way to start or stop a workspace script, so this drives the `paseo` CLI
 * against the local daemon (the plugin process inherits PASEO_HOME and PATH from it).
 */
export const runScriptWithCli: RunScript = async (action, { workspaceId, scriptName }) => {
  try {
    const { stdout } = await execCommand(
      "paseo",
      ["script", action, scriptName, "--workspace", workspaceId, "--json"],
      { shell: false, timeout: SCRIPT_TIMEOUT_MS },
    );
    return JSON.parse(stdout) as ScriptState;
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      throw new Error("The paseo CLI is not on PATH, so services cannot be started or stopped.");
    }
    const stderr =
      typeof error === "object" && error !== null && "stderr" in error
        ? String(error.stderr).trim()
        : "";
    throw new Error(stderr || (error instanceof Error ? error.message : String(error)));
  }
};
