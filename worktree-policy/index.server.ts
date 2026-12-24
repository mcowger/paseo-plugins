import type { PluginServerContext } from "@getpaseo/plugin/server";
import { enforcePolicy } from "./server/enforce";
import { policySettings } from "./shared/policy";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(policySettings);

  server.addHook("workspace.create.before", async ({ request }, { paseo }) => {
    const state = await settings.read();
    if (state.status !== "ready") {
      throw new Error(`Worktree Policy: settings are unreadable: ${state.error}`);
    }
    const { projects } = await paseo.projects.list();
    return enforcePolicy(state.values, projects, request);
  });

  return () => {};
}
