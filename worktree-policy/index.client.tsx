import type { PluginClientContext } from "@getpaseo/plugin/client";
import { PolicyItem } from "./client/policy-item";
import { PolicySettings } from "./client/settings";

export default function contribute(client: PluginClientContext) {
  const removers = [
    client.addNewWorkspaceItem({ id: "policy", Component: PolicyItem }),
    client.addSettingsScreen({
      id: "policy",
      title: "Worktree Policy",
      icon: "GitBranch",
      Component: PolicySettings,
    }),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
