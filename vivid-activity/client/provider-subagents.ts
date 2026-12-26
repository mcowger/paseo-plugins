import { usePaseo } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { resolveToolCallPresentation } from "../shared/presentation";

// The SDK types come from the host's hooks: @getpaseo/client is not importable at runtime.
type Handle = ReturnType<ReturnType<typeof usePaseo>["agents"]["ref"]>["providerSubagents"];
type Descriptor = Awaited<ReturnType<Handle["list"]>>["subagents"][number];
type Item = Awaited<ReturnType<Handle["timeline"]>>["rows"][number]["item"];

export type ProviderSubagentActivity = {
  id: string;
  title: string;
  summary?: string;
};
type ProviderSubagent = {
  id: string;
  title: string;
  status: Descriptor["status"];
  activity: readonly ProviderSubagentActivity[];
};
export type ProviderSubagentsSnapshot = readonly ProviderSubagent[];

const EMPTY: ProviderSubagentsSnapshot = Object.freeze([]);
const MAX_CHILDREN = 32;
/** The progress block shows the three newest entries of a child. */
const MAX_ACTIVITY = 3;
const TIMELINE_LIMIT = 10;
const MAX_TEXT = 2_000;

type Activity = { epoch: string; rows: readonly (ProviderSubagentActivity & { seq: number })[] };
type Store = {
  children: ProviderSubagentsSnapshot;
  listeners: Set<() => void>;
  refs: number;
  stop: (() => void) | null;
};
const stores = new Map<string, Store>();

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
function string(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value.slice(0, MAX_TEXT) : undefined;
}
function toolCallSummary(name: string, detail: Record<string, unknown> | undefined): string | undefined {
  if (!detail) return undefined;
  const presented = typeof detail.type === "string" ? string(resolveToolCallPresentation({ name, detail } as Parameters<typeof resolveToolCallPresentation>[0]).summary) : undefined;
  const input = record(detail.input);
  return presented ?? string(detail.summary ?? detail.command ?? detail.query ?? input?.path ?? input?.file_path ?? input?.filePath);
}
function describe(item: Item): { title: string; summary?: string } {
  switch (item.type) {
    case "reasoning": return { title: "Thinking", summary: string(item.text) };
    case "assistant_message": return { title: "Agent", summary: string(item.text) };
    case "user_message": return { title: "Prompt", summary: string(item.text) };
    case "error": return { title: "Error", summary: string(item.message) };
    case "notification": return { title: item.level, summary: string(item.message) };
    case "tool_call": return { title: item.name, summary: toolCallSummary(item.name, record(item.detail)) };
    case "todo": return { title: "Tasks" };
    case "plugin": return { title: item.kind };
    default: return { title: item.type };
  }
}

/** Follows one parent's provider subagents: live events first, then the list and each running child's newest rows. */
function follow(handle: Handle, publish: (children: ProviderSubagentsSnapshot) => void): () => void {
  let stopped = false;
  let descriptors = new Map<string, Descriptor>();
  const activity = new Map<string, Activity>();
  /** Children that changed live while a list was in flight: the event is newer than the listed record. */
  let touched = new Set<string>();
  let generation = 0;

  const emit = () => {
    const running: ProviderSubagent[] = [];
    for (const child of descriptors.values()) {
      if (child.status !== "running") continue;
      running.push(Object.freeze({ id: child.id, title: child.title ?? "Subagent", status: child.status, activity: activity.get(child.id)?.rows ?? [] }));
    }
    publish(running.length ? Object.freeze(running.slice(-MAX_CHILDREN)) : EMPTY);
  };
  const addRow = (childId: string, epoch: string, seq: number, item: Item) => {
    const prior = activity.get(childId);
    const rows = prior?.epoch === epoch ? prior.rows : [];
    if (rows.some((row) => row.seq === seq)) return;
    const { title, summary } = describe(item);
    const next = [...rows, { id: `${childId}:${seq}`, seq, title, ...(summary ? { summary } : {}) }];
    activity.set(childId, { epoch, rows: next.sort((left, right) => right.seq - left.seq).slice(0, MAX_ACTIVITY) });
  };

  const catchUp = async () => {
    const current = ++generation;
    touched = new Set();
    const { subagents } = await handle.list();
    if (stopped || current !== generation) return;
    const next = new Map(subagents.map((child) => [child.id, child]));
    for (const id of touched) {
      const live = descriptors.get(id);
      if (live) next.set(id, live);
      else next.delete(id);
    }
    descriptors = next;
    emit();
    const running = [...next.values()].filter((child) => child.status === "running").slice(-MAX_CHILDREN);
    await Promise.all(running.map(async (child) => {
      const page = await handle.timeline(child.id, { direction: "tail", limit: TIMELINE_LIMIT });
      if (stopped || current !== generation) return;
      // A live event of a newer history wins over this page.
      const live = activity.get(child.id);
      if (live && live.epoch !== page.epoch) return;
      for (const row of page.rows) addRow(child.id, page.epoch, row.seq, row.item);
      emit();
    }));
  };
  // A failed read leaves what live events deliver.
  const reread = () => void catchUp().catch(() => undefined);

  const subscription = handle.subscribe((event) => {
    if (stopped) return;
    switch (event.type) {
      case "upsert":
        touched.add(event.subagent.id);
        descriptors.set(event.subagent.id, event.subagent);
        break;
      case "remove":
        touched.add(event.subagentId);
        descriptors.delete(event.subagentId);
        activity.delete(event.subagentId);
        break;
      case "timeline":
        addRow(event.subagentId, event.epoch, event.seq, event.item);
        break;
      case "subscription_restored":
        reread();
        return;
      case "error":
        generation += 1;
        descriptors.clear();
        activity.clear();
        break;
    }
    emit();
  });
  // `ready` rejects when the subscription failed; the `error` event covers that.
  void subscription.ready.then(() => {
    if (!stopped) reread();
  }, () => undefined);

  return () => {
    stopped = true;
    subscription();
  };
}

/** Read the running children addressed by a wait call. An unnamed wait observes all running children. */
export function useProviderSubagents(parentAgentId: string, name: string | undefined, enabled = true): ProviderSubagentsSnapshot {
  const paseo = usePaseo();
  const key = enabled && !parentAgentId.startsWith("provider:") ? parentAgentId : "";
  useEffect(() => {
    if (!key) return;
    const store = storeFor(key);
    store.refs += 1;
    if (store.refs === 1) {
      store.stop = follow(paseo.agents.ref(key).providerSubagents, (children) => {
        store.children = children;
        for (const listener of store.listeners) listener();
      });
    }
    return () => {
      store.refs -= 1;
      if (store.refs > 0) return;
      store.stop?.();
      store.stop = null;
      store.children = EMPTY;
      for (const listener of store.listeners) listener();
      dropUnused(key, store);
    };
  }, [key, paseo]);
  const subscribe = useCallback((listener: () => void) => {
    if (!key) return () => undefined;
    const store = storeFor(key);
    store.listeners.add(listener);
    return () => {
      store.listeners.delete(listener);
      dropUnused(key, store);
    };
  }, [key]);
  const getSnapshot = () => (key ? stores.get(key)?.children ?? EMPTY : EMPTY);
  const children = useSyncExternalStore(subscribe, getSnapshot, () => EMPTY);
  return name ? children.filter((child) => child.id === name) : children;
}

function storeFor(key: string): Store {
  let store = stores.get(key);
  if (!store) stores.set(key, store = { children: EMPTY, listeners: new Set(), refs: 0, stop: null });
  return store;
}
function dropUnused(key: string, store: Store): void {
  if (store.refs === 0 && store.listeners.size === 0 && stores.get(key) === store) stores.delete(key);
}
