/**
 * Pure aggregation of subagent stores into a parent-facing team view.
 *
 * Subagents are ordinary Paseo agents with their own stores; this module
 * only folds those stores together at read time. No subscriptions, no I/O,
 * unit-testable with `node --test`.
 */

import type { PaseoProviderSubagent } from "@getpaseo/client";
import type { AgentSpeedStore } from "./store";

export interface TeamMemberInput {
  id: string;
  title: string | null;
  model: string | null;
  store: AgentSpeedStore;
}

export interface TeamMemberView {
  id: string;
  title: string | null;
  model: string | null;
  running: boolean;
  liveTokPerSec: number | null;
  estTokens: number;
  approx: boolean;
}

export interface TeamView {
  members: readonly TeamMemberView[];
  /** Running provider subagents: no Paseo child, so no meter of their own. */
  background: readonly { id: string; title: string | null }[];
  /** Subagents working now, linked and provider-run. */
  running: number;
  /** Sum of running members' live rates; null unless at least one has one. */
  liveTokPerSec: number | null;
  /** Sum of running members' estimated turn tokens. */
  estTokens: number;
  /** True when any member's number is character-estimated. */
  approx: boolean;
}

/** A team with nobody in it. */
export const EMPTY_TEAM: TeamView = {
  members: [],
  background: [],
  running: 0,
  liveTokPerSec: null,
  estTokens: 0,
  approx: false,
};

/**
 * Fold child stores into one view. Non-running members are reported (the
 * popover shows who just finished) but never contribute to the sums.
 */
export function summarizeTeam(
  members: readonly TeamMemberInput[],
  windowSec: number,
  now: number,
  maxTokPerSec?: number,
): TeamView {
  const views: TeamMemberView[] = [];
  let running = 0;
  let live: number | null = null;
  let estTokens = 0;
  let approx = false;
  for (const member of members) {
    const isRunning = member.store.isRunning();
    const summary = member.store.summary(now);
    const liveTokPerSec = isRunning ? member.store.liveTokPerSec(windowSec, maxTokPerSec) : null;
    views.push({
      id: member.id,
      title: member.title,
      model: member.model,
      running: isRunning,
      liveTokPerSec,
      estTokens: summary.estTokens,
      approx: summary.approx,
    });
    if (!isRunning) continue;
    running += 1;
    estTokens += summary.estTokens;
    approx = approx || summary.approx;
    if (liveTokPerSec !== null) live = (live ?? 0) + liveTokPerSec;
  }
  views.sort((a, b) => {
    if (a.running !== b.running) return a.running ? -1 : 1;
    return b.estTokens - a.estTokens;
  });
  return { members: views, background: [], running, liveTokPerSec: live, estTokens, approx };
}

/**
 * Add the signals that carry no meter: running provider subagents, and open
 * `sub_agent` tool calls. A call that owns a running provider subagent is
 * already counted by it; the other calls may be the linked members.
 */
export function withBackground(
  view: TeamView,
  openCalls: ReadonlySet<string>,
  providers: readonly PaseoProviderSubagent[],
): TeamView {
  let uncovered = openCalls.size;
  if (uncovered > 0 && providers.length > 0) {
    const covered = new Set<string>();
    for (const { toolCallId } of providers) {
      if (toolCallId && openCalls.has(toolCallId)) covered.add(toolCallId);
    }
    uncovered -= covered.size;
  }
  return {
    ...view,
    background: providers.map((p) => ({ id: p.id, title: p.title ?? p.description })),
    running: Math.max(view.running, uncovered) + providers.length,
  };
}
