import type { PluginNewWorkspace } from "@getpaseo/plugin/client";
import type { Isolation } from "../shared/policy";

export function createPreselection() {
  let started = false;
  return (workspace: Pick<PluginNewWorkspace, "setIsolation">, preferred: Isolation) => {
    if (started) return;
    // setIsolation notifies the screen synchronously, before its promise settles.
    started = true;
    void workspace.setIsolation(preferred).catch(() => {
      // Retry on the next screen update if worktrees weren't available yet.
      started = false;
    });
  };
}
