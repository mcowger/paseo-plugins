import { useAgent } from "@getpaseo/plugin/client";
import { useMemo } from "react";
import { pendingCalls } from "../shared/vivid-model";

/**
 * Which tool calls of the Agent wait for your answer (「等你批准」/「等你回答」). Claude's request carries
 * metadata.toolUseId, ACP's metadata.toolCallId, Codex's metadata.itemId; each is the timeline callId
 * (shared/vivid-model.ts pendingCalls). `active`: the row can show it (it is running).
 */
export function usePendingPermissions(agentId: string, active = true): { ids: ReadonlySet<string>; questions: ReadonlySet<string>; any: boolean; onlyQuestions: boolean } {
  const pending = useAgent(agentId, (agent) => (active ? agent.pendingPermissions : null));
  return useMemo(() => ({ ...pendingCalls(pending), any: (pending?.length ?? 0) > 0 }), [pending]);
}
