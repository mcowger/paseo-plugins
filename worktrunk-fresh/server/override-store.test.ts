import { describe, expect, it } from "vitest";
import { DEFAULT_POLICY, METADATA_KEYS, policyFromMetadata } from "../shared/settings.js";
import {
  changeRequestCorrelationKey,
  createOverrideStore,
  overridesFromMetadata,
} from "./override-store.js";

describe("override store", () => {
  it("consumes an entry once", () => {
    const store = createOverrideStore({ ttlMs: 1000 });
    store.stash("k", { baseMode: "local" });
    expect(store.take("k")).toEqual({ baseMode: "local" });
    expect(store.take("k")).toBeUndefined();
  });

  it("serves same-key entries in order", () => {
    const store = createOverrideStore({ ttlMs: 1000 });
    store.stash("k", { baseMode: "local" });
    store.stash("k", { baseMode: "remote" });
    expect(store.take("k")?.baseMode).toBe("local");
    expect(store.take("k")?.baseMode).toBe("remote");
  });

  it("expires entries and reports them", () => {
    let time = 0;
    const expired: string[] = [];
    const store = createOverrideStore({
      ttlMs: 100,
      now: () => time,
      onExpired: (key) => expired.push(key),
    });
    store.stash("k", { baseMode: "local" });
    time = 101;
    expect(store.take("k")).toBeUndefined();
    expect(expired).toEqual(["k"]);
  });
});

describe("override store pruning and keys", () => {
  it("expires entries under other keys too", () => {
    let time = 0;
    const expired: string[] = [];
    const store = createOverrideStore({
      ttlMs: 100,
      now: () => time,
      onExpired: (k) => expired.push(k),
    });
    store.stash("a", { baseMode: "local" });
    time = 101;
    store.take("b");
    expect(expired).toEqual(["a"]);
  });

  it("keeps concurrent change requests in one repo apart", () => {
    const store = createOverrideStore({ ttlMs: 1000 });
    store.stash(changeRequestCorrelationKey("/repo", 1), { baseMode: "local" });
    store.stash(changeRequestCorrelationKey("/repo", 2), { baseMode: "remote" });
    expect(store.take(changeRequestCorrelationKey("/repo", 2))?.baseMode).toBe("remote");
    expect(store.take(changeRequestCorrelationKey("/repo", 1))?.baseMode).toBe("local");
  });
});

describe("metadata overrides", () => {
  it("ignores absent and malformed keys", () => {
    expect(overridesFromMetadata(undefined)).toBeUndefined();
    expect(overridesFromMetadata({ [METADATA_KEYS.baseMode]: "bogus" })).toBeUndefined();
  });

  it("reads valid keys and merges over defaults", () => {
    const metadata = {
      [METADATA_KEYS.baseMode]: "remote",
      [METADATA_KEYS.respectRepoConfig]: false,
    };
    expect(overridesFromMetadata(metadata)).toEqual({
      baseMode: "remote",
      respectRepoConfig: false,
    });
    expect(policyFromMetadata(metadata, DEFAULT_POLICY)).toEqual({
      baseMode: "remote",
      respectUserConfig: true,
      respectRepoConfig: false,
    });
  });
});
