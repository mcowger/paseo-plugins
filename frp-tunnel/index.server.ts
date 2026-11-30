import type { PluginServerContext } from "@getpaseo/plugin/server";
import { createExposureRegistry } from "./server/exposures.js";
import { createFrpTunnelProvider } from "./server/frp.js";
import { runScriptWithCli } from "./server/paseo-cli.js";
import {
  closeExposureRpc,
  exposeRpc,
  listExposuresRpc,
  startServiceRpc,
  stopServiceRpc,
} from "./shared/rpc.js";
import { type FrpSettings, frpSettings } from "./shared/settings.js";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(frpSettings);

  const readSettings = async (): Promise<FrpSettings> => {
    const state = await settings.read();
    return state.status === "ready" ? state.values : {};
  };

  const provider = createFrpTunnelProvider({ readSettings });
  const exposures = createExposureRegistry(provider, { readSettings, runScript: runScriptWithCli });

  server.handle(listExposuresRpc, () => ({ exposures: exposures.list() }));
  server.handle(exposeRpc, async ({ start, ...ref }, { paseo }) => ({
    exposure: await exposures.open(paseo, ref, { start }),
  }));
  server.handle(startServiceRpc, async (ref, { paseo }) => {
    await exposures.startService(paseo, ref);
    return {};
  });
  server.handle(stopServiceRpc, async (ref, { paseo }) => {
    await exposures.stopService(paseo, ref);
    return {};
  });
  server.handle(closeExposureRpc, async (ref) => ({ closed: await exposures.close(ref) }));

  const unregister = server.registerTunnelProvider(provider);
  return async () => {
    unregister();
    await exposures.closeAll();
  };
}
