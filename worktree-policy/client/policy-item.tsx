import {
  type PluginNewWorkspaceItemProps,
  useNewWorkspace,
  useSettings,
} from "@getpaseo/plugin/client";
import { useEffect, useRef } from "react";
import { Text } from "react-native";
import { policySettings, preferredIsolation, resolveMode } from "../shared/policy";

/** Preselects the project's isolation. Paseo remounts it when the project or host changes. */
export function PolicyItem({ theme }: PluginNewWorkspaceItemProps) {
  const newWorkspace = useNewWorkspace();
  const settings = useSettings(policySettings);
  const applied = useRef(false);

  const projectId = newWorkspace.project?.id;
  const mode =
    settings.status === "ready" && projectId !== undefined
      ? resolveMode(settings.values, projectId)
      : "none";
  const preferred = preferredIsolation(mode);

  useEffect(() => {
    if (applied.current || preferred === null) return;
    newWorkspace.setIsolation(preferred).then(
      () => {
        applied.current = true;
      },
      // The project cannot make worktrees (yet); retried when the screen's state changes.
      () => {},
    );
  }, [preferred, newWorkspace]);

  if (mode !== "always-local" && mode !== "always-worktree") return null;
  return (
    <Text style={{ color: theme.colors.foregroundMuted }}>
      {mode === "always-local" ? "Worktrees disabled" : "Worktree required"}
    </Text>
  );
}
