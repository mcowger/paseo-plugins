import { describe, expect, it } from "vitest";
import { toRecordPatch } from "./records";

/** Shape of a usage row as Plexus's SQLite-backed REST endpoint returns it: numerics as strings, flags as 0/1. */
const sqliteRow = {
  requestId: "req_8f2a",
  date: "2026-11-28T17:56:09.000Z",
  responseStatus: "success",
  apiKey: "dev-laptop",
  incomingApiType: "chat",
  outgoingApiType: "messages",
  incomingModelAlias: "gemini-4-hydrogen",
  selectedModelName: "google/gemini-4-hydrogen",
  finalAttemptModel: "google/gemini-4-hydrogen",
  provider: "martllm",
  reasoningEffort: "medium",
  serviceTier: null,
  requestedServiceTier: null,
  finishReason: "stop",
  tokensInput: "2512",
  tokensCached: "91400",
  tokensCacheWrite: "0",
  tokensOutput: "71",
  tokensReasoning: null,
  tokensEstimated: 0,
  costTotal: "0.001168",
  durationMs: "3700",
  ttftMs: "3700",
  tokensPerSec: "35.0",
  attemptCount: "2",
  messageCount: "32",
  toolsDefined: "4",
  toolCallsCount: "0",
  isStreamed: 1,
  isRaw: 0,
  isPassthrough: 1,
  isVisionFallthrough: 0,
};

describe("toRecordPatch", () => {
  it("coerces SQLite numeric strings and 0/1 flags into typed fields", () => {
    const patch = toRecordPatch(sqliteRow);
    expect(patch).not.toBeNull();
    expect(patch).toMatchObject({
      requestId: "req_8f2a",
      responseStatus: "success",
      apiKey: "dev-laptop",
      incomingApiType: "chat",
      outgoingApiType: "messages",
      provider: "martllm",
      finishReason: "stop",
      tokensInput: 2512,
      tokensCached: 91400,
      tokensCacheWrite: 0,
      tokensOutput: 71,
      costTotal: 0.001168,
      durationMs: 3700,
      ttftMs: 3700,
      tokensPerSec: 35,
      attemptCount: 2,
      messageCount: 32,
      toolsDefined: 4,
      toolCallsCount: 0,
      isStreamed: true,
      isRaw: false,
      isPassthrough: true,
      isVisionFallthrough: false,
      tokensEstimated: false,
    });
  });

  it("keeps explicit nulls so a later patch can clear a field", () => {
    const patch = toRecordPatch(sqliteRow);
    expect(patch).toHaveProperty("tokensReasoning", null);
    expect(patch).toHaveProperty("serviceTier", null);
  });

  it("returns null for payloads without a request id", () => {
    expect(toRecordPatch({ date: sqliteRow.date })).toBeNull();
    expect(toRecordPatch("not a record")).toBeNull();
  });
});
