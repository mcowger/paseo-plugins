import {
  type PluginNewWorkspaceItemProps,
  useNewWorkspace,
  useSettings,
} from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import { Text } from "react-native";
import { policySettings, preferredIsolation, resolveMode } from "../shared/policy";
import { createPreselection } from "./preselection";

/** Preselects the project's isolation. Paseo remounts it when the project or host changes. */
export function PolicyItem({ theme }: PluginNewWorkspaceItemProps) {
  const newWorkspace = useNewWorkspace();
  const settings = useSettings(policySettings);
  const [preselect] = useState(createPreselection);

  const projectId = newWorkspace.project?.id;
  const mode =
    settings.status === "ready" && projectId !== undefined
      ? resolveMode(settings.values, projectId)
      : "none";
  const preferred = preferredIsolation(mode);

  useEffect(() => {
    if (preferred !== null) preselect(newWorkspace, preferred);
  }, [preferred, newWorkspace, preselect]);

  if (mode !== "always-local" && mode !== "always-worktree") return null;
  return (
    <Text style={{ color: theme.colors.foregroundMuted }}>
      {mode === "always-local" ? "Worktrees disabled" : "Worktree required"}
    </Text>
  );
}
