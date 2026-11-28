import { describe, expect, it } from "vitest";
import { isOlderThanStaleLimit, sidebarStatus, staleAfterMs } from "./staleness";

const now = Date.parse("2026-01-01T12:00:00Z");
const ago = (ms: number) => new Date(now - ms).toISOString();

describe("sidebar stale status", () => {
  it("hides a failed refresh until the last reading is older than the limit", () => {
    const account = { stale: true, status: "unavailable" as const };
    expect(
      sidebarStatus({ ...account, updatedAt: ago(staleAfterMs - 1000) }, false, now),
    ).toBeNull();
    expect(sidebarStatus({ ...account, updatedAt: ago(staleAfterMs + 1000) }, false, now)).toBe(
      "Stale",
    );
  });

  it("treats a request failure like a stale reading and a missing timestamp as old", () => {
    expect(
      sidebarStatus({ stale: false, status: "available", updatedAt: ago(1000) }, true, now),
    ).toBeNull();
    expect(sidebarStatus({ stale: true, status: "available", updatedAt: null }, false, now)).toBe(
      "Stale",
    );
    expect(isOlderThanStaleLimit("not a date", now)).toBe(true);
  });

  it("still reports an unavailable account that has no stale reading", () => {
    expect(sidebarStatus({ stale: false, status: "error", updatedAt: null }, false, now)).toBe(
      "Unavailable",
    );
    expect(
      sidebarStatus({ stale: false, status: "available", updatedAt: null }, false, now),
    ).toBeNull();
  });
});
