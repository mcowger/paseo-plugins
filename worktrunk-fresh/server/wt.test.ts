import type { PluginWorktreeCreateInput } from "@getpaseo/plugin/server";
import { describe, expect, it } from "vitest";
import type { WorktreePolicy } from "../shared/settings.js";
import { buildCreateArgs, hookArgs, resolveWorktrunkBin } from "./wt.js";

const policy = (over: Partial<WorktreePolicy> = {}): WorktreePolicy => ({
  baseMode: "latest",
  respectUserConfig: true,
  respectRepoConfig: true,
  ...over,
});

const branchOff = (over: Record<string, unknown> = {}): PluginWorktreeCreateInput =>
  ({
    kind: "branch-off",
    repoRoot: "/repo",
    sourceCheckout: "/repo",
    branch: "feat",
    slug: "feat",
    path: "/wts/feat",
    baseRef: "main",
    untrusted: false,
    ...over,
  }) as PluginWorktreeCreateInput;

describe("hook policy", () => {
  it("approves repo hooks when respected", () => {
    expect(hookArgs(policy(), false)).toEqual(["--yes"]);
  });
  it("skips all hooks when repo config is ignored", () => {
    expect(hookArgs(policy({ respectRepoConfig: false }), false)).toEqual(["--no-hooks"]);
  });
  it("never approves hooks for untrusted sources", () => {
    expect(hookArgs(policy(), true)).toEqual(["--no-hooks"]);
  });
});

describe("create args", () => {
  it("lets wt choose the path when user config is respected", () => {
    const args = buildCreateArgs(
      branchOff(),
      policy(),
      { configPath: null },
      "refs/remotes/origin/main",
    );
    expect(args).toEqual([
      "-C",
      "/repo",
      "switch",
      "--no-cd",
      "--yes",
      "--format=json",
      "--create",
      "feat",
      "--base",
      "refs/remotes/origin/main",
    ]);
  });

  it("passes config and path on the CLI when user config is ignored", () => {
    const args = buildCreateArgs(
      branchOff(),
      policy({ respectUserConfig: false, respectRepoConfig: false }),
      { configPath: "/empty.toml" },
      "main",
    );
    expect(args?.slice(0, 2)).toEqual(["--config", "/empty.toml"]);
    expect(args).toContain("--no-hooks");
    expect(args).not.toContain("--yes");
    expect(args?.slice(args.indexOf("--path"), args.indexOf("--path") + 2)).toEqual([
      "--path",
      "/wts/feat",
    ]);
  });

  it("keeps a fork startPoint over the resolved base", () => {
    const args = buildCreateArgs(
      branchOff({ startPoint: "abc123" }),
      policy(),
      { configPath: null },
      "refs/remotes/origin/main",
    );
    expect(args?.at(-1)).toBe("abc123");
  });

  it("uses headSha for change requests and declines without one", () => {
    const cr = { kind: "checkout-github-pr", headSha: "deadbeef", untrusted: true };
    expect(buildCreateArgs(branchOff(cr), policy(), { configPath: null })).toEqual(
      expect.arrayContaining(["--no-hooks", "--base", "deadbeef"]),
    );
    expect(
      buildCreateArgs(branchOff({ ...cr, headSha: undefined }), policy(), { configPath: null }),
    ).toBeNull();
  });
});

describe("resolveWorktrunkBin", () => {
  it("ignores a WORKTRUNK_BIN that is not Worktrunk", async () => {
    const previous = process.env.WORKTRUNK_BIN;
    process.env.WORKTRUNK_BIN = "/bin/true";
    try {
      expect(await resolveWorktrunkBin()).not.toBe("/bin/true");
    } finally {
      if (previous === undefined) delete process.env.WORKTRUNK_BIN;
      else process.env.WORKTRUNK_BIN = previous;
    }
  });
});
