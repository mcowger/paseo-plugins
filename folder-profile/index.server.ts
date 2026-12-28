import type { PluginServerContext } from "@getpaseo/plugin/server";
import { applyFolderProfile } from "./server/folder-profile";

export default function contribute(server: PluginServerContext) {
  server.addHook("agent.create.before", async ({ request }, context) => {
    try {
      const config = await applyFolderProfile(
        request.config,
        async () => (await context.paseo.config.get()).config.agentProfiles ?? [],
      );
      return { ...request, config };
    } catch (error) {
      console.warn(
        `folder-profile: ${error instanceof Error ? error.message : "error"}; the agent keeps its requested model`,
      );
      return request;
    }
  });
  return () => {};
}
