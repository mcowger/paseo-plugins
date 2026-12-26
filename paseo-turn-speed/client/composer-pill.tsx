import type { FunctionComponent } from "react";
import { useSyncExternalStore } from "react";
import type { PluginComposerPillItemProps, PluginHostProps } from "@getpaseo/plugin/client";
import { ComposerPill } from "@getpaseo/plugin/client/ui";
import type { PillView } from "./pill";

type Entry = { view: PillView; Details: FunctionComponent<PluginHostProps> };

/**
 * One composer pill item shared by every agent: the host mounts it above each
 * visible agent's composer, on wide and compact layouts alike.
 */
export function createComposerPills() {
  const entries = new Map<string, Entry>();
  const listeners = new Set<() => void>();
  let revision = 0;
  const notify = () => {
    revision += 1;
    for (const listener of listeners) listener();
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  const snapshot = () => revision;

  function Component({ agentId, openPopover }: PluginComposerPillItemProps) {
    useSyncExternalStore(subscribe, snapshot, snapshot);
    const entry = entries.get(agentId);
    if (!entry?.view.visible) return null;
    return (
      <ComposerPill
        icon="Gauge"
        label={entry.view.label}
        title={entry.view.title}
        onPress={() => openPopover(entry.Details)}
      />
    );
  }

  return {
    Component,
    register(agentId: string, initial: PillView, Details: FunctionComponent<PluginHostProps>) {
      const entry: Entry = { view: initial, Details };
      entries.set(agentId, entry);
      notify();
      return {
        update(view: PillView) {
          if (entries.get(agentId) !== entry) return;
          entry.view = view;
          notify();
        },
        remove() {
          if (entries.get(agentId) !== entry) return;
          entries.delete(agentId);
          notify();
        },
      };
    },
  };
}
