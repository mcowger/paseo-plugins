import { describe, expect, it, vi } from "vitest";

const hooks = vi.hoisted(() => ({ paseo: null as unknown, cleanups: [] as Array<() => void> }));
vi.mock("react", () => ({
  useCallback: (callback: unknown) => callback,
  useEffect: (effect: () => (() => void) | undefined) => {
    const cleanup = effect();
    if (cleanup) hooks.cleanups.push(cleanup);
  },
  useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
}));
vi.mock("@getpaseo/plugin/client", () => ({ usePaseo: () => hooks.paseo }));
import { useProviderSubagents } from "./provider-subagents";

const child = (id: string, status = "running") => ({ id, parentAgentId: "parent", title: id.toLowerCase(), status });
const row = (seq: number, path: string) => ({ seq, item: { type: "tool_call", name: "read", detail: { type: "unknown", input: { path } } } });

function host(listed: ReturnType<typeof child>[], rows: ReturnType<typeof row>[]) {
  let handler: (event: unknown) => void = () => undefined;
  const release = vi.fn();
  let answerList: () => void = () => undefined;
  const providerSubagents = {
    list: () => new Promise((resolve) => { answerList = () => resolve({ subagents: listed }); }),
    timeline: async () => ({ epoch: "e", rows }),
    subscribe: (next: (event: unknown) => void) => {
      handler = next;
      return Object.assign(release, { ready: Promise.resolve() });
    },
  };
  hooks.paseo = { agents: { ref: () => ({ providerSubagents }) } };
  return { emit: (event: unknown) => handler(event), answerList: () => answerList(), release };
}
const read = (name?: string) => useProviderSubagents("parent", name);

describe("provider subagents of a wait row", () => {
  it("merges the listing and its timeline with live events, keeping the newer state", async () => {
    const fake = host([child("Scout"), child("Gone"), child("Done", "completed")], [row(1, "a.ts"), row(2, "b.ts")]);
    read();
    await Promise.resolve();
    // Both arrive while the list is in flight and must survive its older answer.
    fake.emit({ type: "remove", subagentId: "Gone" });
    fake.emit({ type: "timeline", subagentId: "Scout", epoch: "e", ...row(3, "c.ts") });
    fake.answerList();
    await vi.waitFor(() => expect(read("Scout")[0]?.activity.map((entry) => entry.summary)).toEqual(["c.ts", "b.ts", "a.ts"]));
    expect(read().map((entry) => entry.id)).toEqual(["Scout"]);
    expect(read("missing")).toEqual([]);

    fake.emit({ type: "upsert", subagent: child("Scout", "completed") });
    expect(read()).toEqual([]);

    hooks.cleanups.splice(0).forEach((cleanup) => cleanup());
    expect(fake.release).toHaveBeenCalled();
  });
});
