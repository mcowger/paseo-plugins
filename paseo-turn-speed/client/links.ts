/**
 * Parent linkage for delegated (subagent) agents. Pure, unit-testable.
 *
 * Paseo marks delegated agents with the `paseo.parent-agent-id` label (the
 * same mechanism the app's Subagents popover uses).
 */

import type { PaseoAgent } from "@getpaseo/client";

export const PARENT_AGENT_ID_LABEL = "paseo.parent-agent-id";

export function parentAgentIdOf(agent: Partial<Pick<PaseoAgent, "labels">>): string | null {
  return agent.labels?.[PARENT_AGENT_ID_LABEL]?.trim() || null;
}
