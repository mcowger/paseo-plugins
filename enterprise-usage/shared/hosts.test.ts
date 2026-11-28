import { describe, expect, it } from "vitest";
import { hostPreferences } from "./hosts";

describe("multi-host bar preferences", () => {
  it("preserves hidden hosts and account choices separately per host", () => {
    expect(hostPreferences.schema.parse({
      hostIds: [], accounts: { alpha: ["claude-account"], beta: [] },
    })).toEqual({ hostIds: [], accounts: { alpha: ["claude-account"], beta: [] } });
  });

  it("leaves the initial host implicit so each installation starts locally", () => {
    const parsed = hostPreferences.schema.parse({});
    expect(parsed.hostIds).toBeUndefined();
    expect(parsed.accounts).toEqual({});
  });
});
