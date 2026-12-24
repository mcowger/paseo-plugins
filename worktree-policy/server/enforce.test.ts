import { describe, expect, it } from "vitest";
import type { Mode } from "../shared/policy";
import { enforcePolicy } from "./enforce";

const projects = [{ projectId: "p", projectRootPath: "/repo", projectKind: "git" }];
const run = (mode: Mode, source: Parameters<typeof enforcePolicy>[2]["source"]) =>
  enforcePolicy({ fallback: "none", projects: { p: mode } }, projects, { source }).source;

const local = { kind: "directory", path: "/repo" } as const;
const existing = { kind: "directory", path: "/wt/a", projectId: "p" } as const;
const worktree = { kind: "worktree", cwd: "/repo" } as const;

describe("enforcePolicy", () => {
  it("turns a local request into a worktree when one is required", () => {
    expect(run("always-worktree", local)).toEqual({
      kind: "worktree",
      cwd: "/repo",
      projectId: "p",
      action: "branch-off",
    });
  });

  it("keeps an existing worktree when one is required", () => {
    expect(run("always-worktree", existing)).toEqual(existing);
  });

  it("rejects new and existing worktrees when disabled", () => {
    expect(() => run("always-local", worktree)).toThrow("never uses worktrees");
    expect(() => run("always-local", existing)).toThrow("never uses worktrees");
    expect(run("always-local", local)).toEqual(local);
  });

  it("leaves defaults to the user", () => {
    expect(run("default-worktree", local)).toEqual(local);
    expect(run("default-local", worktree)).toEqual(worktree);
  });

  it("applies the fallback to a project without its own mode", () => {
    const policy = { fallback: "always-local", projects: {} } as const;
    expect(() => enforcePolicy(policy, projects, { source: worktree })).toThrow();
  });
});
