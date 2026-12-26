/**
 * Live set of the subagents a provider runs inside one agent's session. They
 * have no Paseo child agent, so this is the only signal that they are working,
 * including after the parent's own turn has ended.
 */

import type { PaseoAgentProviderSubagentsHandle, PaseoProviderSubagent } from "@getpaseo/client";

export interface ProviderSubagentFollower {
  running(): PaseoProviderSubagent[];
  release(): void;
}

export function followProviderSubagents(
  handle: PaseoAgentProviderSubagentsHandle,
  onChange: () => void,
  onError: (error: unknown) => void,
): ProviderSubagentFollower {
  const running = new Map<string, PaseoProviderSubagent>();
  // Ids changed by live events while a list was in flight: the events are newer.
  let touched = new Set<string>();
  let generation = 0;
  let released = false;

  const apply = (subagent: PaseoProviderSubagent): void => {
    if (subagent.status === "running" && !subagent.archivedAt) running.set(subagent.id, subagent);
    else running.delete(subagent.id);
  };

  const relist = (): void => {
    const current = ++generation;
    touched = new Set();
    void handle
      .list()
      .then(({ subagents }) => {
        if (released || current !== generation) return;
        const listed = new Set<string>();
        for (const subagent of subagents) {
          listed.add(subagent.id);
          if (!touched.has(subagent.id)) apply(subagent);
        }
        for (const id of running.keys()) {
          if (!listed.has(id) && !touched.has(id)) running.delete(id);
        }
        onChange();
      })
      .catch(onError);
  };

  const subscription = handle.subscribe((event) => {
    if (event.type === "upsert") {
      touched.add(event.subagent.id);
      apply(event.subagent);
      onChange();
    } else if (event.type === "remove") {
      touched.add(event.subagentId);
      if (running.delete(event.subagentId)) onChange();
    } else if (event.type === "subscription_restored") {
      relist();
    } else if (event.type === "error") {
      onError(event.error);
    }
  });
  // Events are live-only: list after `ready` so no change falls between them.
  void subscription.ready.then(() => {
    if (!released) relist();
  }, onError);

  return {
    running: () => [...running.values()],
    release() {
      if (released) return;
      released = true;
      void subscription.release().catch(onError);
    },
  };
}
