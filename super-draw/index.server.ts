import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  createFile,
  getRuntimeChunk,
  getRuntimeInfo,
  listFiles,
  readFile,
  statFile,
  writeFile,
} from "./server/handlers";
import { startMcpServer } from "./server/mcp";
import { providerSupportsMcp } from "./server/providers";
import {
  createFileRpc,
  listFilesRpc,
  readFileRpc,
  runtimeChunkRpc,
  runtimeInfoRpc,
  statFileRpc,
  writeFileRpc,
} from "./shared/rpc";
import { agentSettings, diagramSettings } from "./shared/settings";

export default function contribute(server: PluginServerContext) {
  server.registerSettings(diagramSettings);
  const preferences = server.registerSettings(agentSettings);
  server.handle(listFilesRpc, listFiles);
  server.handle(statFileRpc, statFile);
  server.handle(readFileRpc, readFile);
  server.handle(writeFileRpc, writeFile);
  server.handle(createFileRpc, createFile);
  server.handle(runtimeInfoRpc, getRuntimeInfo);
  server.handle(runtimeChunkRpc, getRuntimeChunk);

  // Offer the diagram tools to every new agent, scoped to that agent's working directory.
  const mcp = startMcpServer(server.dataDir);
  mcp.catch((error) =>
    console.error(`[super-draw] MCP server failed to start: ${error?.message ?? error}`),
  );
  server.addHook("agent.create.before", async ({ request }) => {
    const cwd = request.config.cwd;
    if (
      !cwd ||
      request.config.mcpServers?.["super-draw"] ||
      !providerSupportsMcp(request.config.provider, true)
    )
      return request;
    try {
      if (!providerSupportsMcp(request.config.provider)) {
        const settings = await preferences.read();
        if (settings.status !== "ready" || !settings.values.enablePiMcp) return request;
      }
      const endpoint = await mcp;
      return {
        ...request,
        config: {
          ...request.config,
          mcpServers: {
            ...request.config.mcpServers,
            "super-draw": { type: "http" as const, url: endpoint.urlFor(cwd) },
          },
        },
      };
    } catch {
      return request;
    }
  });

  return async () => {
    await mcp.then((endpoint) => endpoint.close()).catch(() => undefined);
  };
}
