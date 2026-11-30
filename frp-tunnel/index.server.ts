import type { PluginServerContext } from "@getpaseo/plugin/server";
import { createFrpTunnelProvider } from "./server/frp.js";
import { type FrpSettings, frpSettings } from "./shared/settings.js";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(frpSettings);

  const readSettings = async (): Promise<FrpSettings> => {
    const state = await settings.read();
    return state.status === "ready" ? state.values : {};
  };

  return server.registerTunnelProvider(createFrpTunnelProvider({ readSettings }));
}
