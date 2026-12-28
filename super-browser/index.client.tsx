import type { PluginClientContext } from "@getpaseo/plugin/client";
import { AgentAccessSettings } from "./client/agent-access-settings";
import { contributeSuperBrowserClient, SuperBrowserPanel } from "./client/browser";
import { browserPanelParamsSchema } from "./client/browser-panel-state";
import { contributeSuperBrowserLocalhostLinks } from "./client/localhost-link";
import { contributeSuperBrowserSidebar } from "./client/sidebar";

export default function contribute(client: PluginClientContext) {
  client.addWorkspacePanel({
    id: "super-browser",
    title: "Super Browser",
    icon: "PanelsTopLeft",
    locations: ["workspace", "explorer"],
    params: browserPanelParamsSchema,
    Component: SuperBrowserPanel,
  });
  client.addCommandCenterItem({
    id: "open-super-browser",
    title: "Open Super Browser",
    icon: "PanelsTopLeft",
    keywords: ["browser", "shared", "remote"],
    context: "workspace",
    onSelect({ workspaceLayout }) {
      workspaceLayout.open({ panelId: "super-browser" });
    },
  });

  const removeSettings = client.addSettingsScreen({
    id: "agent-access",
    title: "Super Browser",
    icon: "PanelsTopLeft",
    Component: AgentAccessSettings,
  });
  const removeSidebar = contributeSuperBrowserSidebar(client);
  const removeLocalhostLinks = contributeSuperBrowserLocalhostLinks(client);
  const cleanup = contributeSuperBrowserClient(client);
  return () => {
    removeSettings();
    removeSidebar();
    removeLocalhostLinks();
    return cleanup();
  };
}
