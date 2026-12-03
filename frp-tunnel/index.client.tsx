import type { PluginClientContext } from "@getpaseo/plugin/client";
import { FrpSettings } from "./client/settings-screen";

export default function contribute(client: PluginClientContext) {
  return client.addSettingsScreen({
    id: "frp-tunnel",
    title: "frp tunnel",
    icon: "Network",
    Component: FrpSettings,
  });
}
