import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveBaseRef } from "./base-ref.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], {
    cwd,
    encoding: "utf8",
  }).trim();

let root: string;
let repo: string;
let other: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "wtf-"));
  const bare = join(root, "bare.git");
  repo = join(root, "repo");
  other = join(root, "other");
  execFileSync("git", ["init", "-q", "-b", "main", "--bare", bare]);
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  git(repo, "remote", "add", "origin", bare);
  git(repo, "commit", "-q", "--allow-empty", "-m", "one");
  git(repo, "push", "-q", "-u", "origin", "main");
  execFileSync("git", ["clone", "-q", bare, other]);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function advanceRemote(): string {
  git(other, "commit", "-q", "--allow-empty", "-m", "two");
  git(other, "push", "-q", "origin", "main");
  return git(other, "rev-parse", "HEAD");
}

describe("resolveBaseRef", () => {
  it("latest fetches and returns the remote-tracking ref without moving the local branch", async () => {
    const tip = advanceRemote();
    const local = git(repo, "rev-parse", "main");
    const ref = await resolveBaseRef({ repoRoot: repo, baseRef: "main", mode: "latest" });
    expect(ref).toBe("refs/remotes/origin/main");
    expect(git(repo, "rev-parse", ref)).toBe(tip);
    expect(git(repo, "rev-parse", "main")).toBe(local);
  });

  it("remote does not fetch", async () => {
    const before = git(repo, "rev-parse", "refs/remotes/origin/main");
    advanceRemote();
    const ref = await resolveBaseRef({ repoRoot: repo, baseRef: "main", mode: "remote" });
    expect(ref).toBe("refs/remotes/origin/main");
    expect(git(repo, "rev-parse", ref)).toBe(before);
  });

  it("follows a differently named upstream branch", async () => {
    const tip = advanceRemote();
    git(repo, "branch", "dev", "main");
    git(repo, "branch", "--set-upstream-to=origin/main", "dev");
    const ref = await resolveBaseRef({ repoRoot: repo, baseRef: "dev", mode: "latest" });
    expect(ref).toBe("refs/remotes/origin/main");
    expect(git(repo, "rev-parse", ref)).toBe(tip);
  });

  it("local returns the bare branch", async () => {
    expect(await resolveBaseRef({ repoRoot: repo, baseRef: "main", mode: "local" })).toBe("main");
  });

  it("falls back to local when there is no remote", async () => {
    git(repo, "remote", "remove", "origin");
    expect(await resolveBaseRef({ repoRoot: repo, baseRef: "main", mode: "latest" })).toBe("main");
  });

  it("falls back to the stale remote ref when the fetch fails", async () => {
    git(repo, "remote", "set-url", "origin", join(root, "missing.git"));
    expect(await resolveBaseRef({ repoRoot: repo, baseRef: "main", mode: "latest" })).toBe(
      "refs/remotes/origin/main",
    );
  });

  it("leaves a non-local ref untouched", async () => {
    expect(
      await resolveBaseRef({ repoRoot: repo, baseRef: "refs/remotes/origin/main", mode: "latest" }),
    ).toBe("refs/remotes/origin/main");
  });
});
