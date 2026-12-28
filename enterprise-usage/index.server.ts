import type { PluginServerContext } from "@getpaseo/plugin/server";
import { createOpenRouterUsageReader } from "./server/openrouter-usage";
import { createOpenRouterUsageSource } from "./server/published-usage";
import { openRouterRpc } from "./shared/openrouter";
import { displayPreferences } from "./shared/preferences";
import { sidebarPreferences } from "./shared/sidebar";

// Claude and Codex accounts come from Paseo's built-in usage sources, so this daemon side reads
// no Claude, Codex or OMP credential.
export default function contribute(server: PluginServerContext) {
  server.registerSettings(displayPreferences);
  server.registerSettings(sidebarPreferences);
  const openRouterReader = createOpenRouterUsageReader();
  server.registerUsageSource(createOpenRouterUsageSource(openRouterReader));
  server.handle(openRouterRpc, ({ refresh }) => openRouterReader.read(refresh));
  return () => openRouterReader.dispose();
}
