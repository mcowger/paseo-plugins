import assert from "node:assert/strict";
import test from "node:test";
import type {
  PaseoAgentProviderSubagentsHandle,
  PaseoProviderSubagent,
  PaseoProviderSubagentEvent,
  PaseoProviderSubagentListResult,
} from "@getpaseo/client";
import { followProviderSubagents } from "./provider-subagents";

const subagent = (id: string, status: PaseoProviderSubagent["status"]) =>
  ({ id, status }) as PaseoProviderSubagent;

test("a live event newer than the in-flight list wins over it", async () => {
  let emit: (event: PaseoProviderSubagentEvent) => void = () => {};
  let answer: (result: PaseoProviderSubagentListResult) => void = () => {};
  const handle = {
    subscribe(handler: (event: PaseoProviderSubagentEvent) => void) {
      emit = handler;
      return Object.assign(() => {}, { ready: Promise.resolve(), release: async () => {} });
    },
    list: () => new Promise<PaseoProviderSubagentListResult>((resolve) => (answer = resolve)),
  } as unknown as PaseoAgentProviderSubagentsHandle;
  const follower = followProviderSubagents(handle, () => {}, (error) => assert.fail(String(error)));
  await Promise.resolve();
  emit({ type: "upsert", subagent: subagent("done", "completed") });
  emit({ type: "upsert", subagent: subagent("new", "running") });
  answer({ subagents: [subagent("done", "running"), subagent("old", "running")] });
  await Promise.resolve();
  assert.deepEqual(follower.running().map((s) => s.id).sort(), ["new", "old"]);
});
