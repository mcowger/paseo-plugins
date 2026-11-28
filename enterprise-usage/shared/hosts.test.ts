import { describe, expect, it } from "vitest";
import { hostPreferences, hostSectionLabel } from "./hosts";

describe("multi-host bar preferences", () => {
  it("preserves hidden hosts and account choices separately per host", () => {
    expect(
      hostPreferences.schema.parse({
        hostIds: [],
        accounts: { alpha: ["claude-account"], beta: [] },
      }),
    ).toEqual({ hostIds: [], accounts: { alpha: ["claude-account"], beta: [] }, labels: {} });
  });

  it("leaves the initial host implicit so each installation starts locally", () => {
    const parsed = hostPreferences.schema.parse({});
    expect(parsed.hostIds).toBeUndefined();
    expect(parsed.accounts).toEqual({});
  });

  it("labels a host section with the saved text or emoji, falling back to the host name", () => {
    expect(hostSectionLabel({ alpha: " 🏠 Home " }, "alpha", "alpha-host")).toBe("🏠 Home");
    expect(hostSectionLabel({ alpha: "  " }, "alpha", "alpha-host")).toBe("alpha-host");
    expect(hostSectionLabel({}, "beta", "beta-host")).toBe("beta-host");
  });
});
