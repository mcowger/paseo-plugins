import type { PluginServerContext } from "@getpaseo/plugin/server";
import { createCodexUsageReader } from "./server/codex-usage";
import { createOpenRouterUsageReader } from "./server/openrouter-usage";
import { createAccountUsageSource, createOpenRouterUsageSource } from "./server/published-usage";
import { createUsageReader } from "./server/usage";
import { openRouterRpc } from "./shared/openrouter";
import { displayPreferences } from "./shared/preferences";
import { sidebarPreferences } from "./shared/sidebar";
import { codexUsageRpc, usageRpc } from "./shared/usage";
export default function contribute(server: PluginServerContext) {
  server.registerSettings(displayPreferences);
  server.registerSettings(sidebarPreferences);
  const reader = createUsageReader();
  const codexReader = createCodexUsageReader();
  const openRouterReader = createOpenRouterUsageReader();
  server.registerUsageSource(createAccountUsageSource("claude", reader));
  server.registerUsageSource(createAccountUsageSource("codex", codexReader));
  server.registerUsageSource(createOpenRouterUsageSource(openRouterReader));
  server.handle(usageRpc, ({ refresh }) => reader.read(refresh));
  server.handle(codexUsageRpc, ({ refresh }) => codexReader.read(refresh));
  server.handle(openRouterRpc, ({ refresh }) => openRouterReader.read(refresh));
  return () => {
    reader.dispose();
    codexReader.dispose();
    openRouterReader.dispose();
  };
}
