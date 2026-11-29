import type { PluginClientContext } from "@getpaseo/plugin/client";
import { WorktrunkNewWorkspaceItem } from "./client/new-workspace-item";
import { WorktreeSettings } from "./client/settings-screen";

export default function contribute(client: PluginClientContext) {
  client.addSettingsScreen({
    id: "worktrees",
    title: "Worktrees",
    icon: "GitBranch",
    Component: WorktreeSettings,
  });
  client.addCommandCenterItem({
    id: "worktrees-settings",
    title: "Configure worktrees",
    icon: "GitBranch",
    context: "global",
    keywords: ["worktrunk", "wt", "worktree"],
    onSelect({ openSettings }) {
      openSettings("worktrees");
    },
  });
  client.addNewWorkspaceItem({ id: "worktrunk", Component: WorktrunkNewWorkspaceItem });
  return () => {};
}
