import { access, constants, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import {
  execCommand,
  type PluginWorktreeCreateInput,
  type PluginWorktreeRemoveRequest,
  type PluginWorktreeRestoreRequest,
} from "@getpaseo/plugin/server";
import type { WorktreePolicy } from "../shared/settings.js";
import { resolveBaseRef } from "./base-ref.js";

const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const CREATED_BRANCH_FILE = "paseo-worktrunk-created-branch";
const EMPTY_CONFIG_PATH = join(
  process.env.XDG_STATE_HOME ?? join(homedir(), ".local", "state"),
  "paseo-worktrunk-fresh",
  "empty-wt.toml",
);

interface SwitchJsonOutput {
  path: string;
  action?: string;
  branch?: string;
  createdBranch: boolean;
}

/**
 * Arguments that decide where wt reads its configuration from.
 * `configPath` is null when the user's wt config is respected; then wt's own template decides paths.
 */
export interface WtScope {
  configPath: string | null;
}

const warned = new Set<string>();
const verified = new Map<string, boolean>();
const VERIFY_TIMEOUT_MS = 5000;
const WT_VERSION_OUTPUT = /^(?:git-)?wt\s+v?\d/i;

function warnOnce(message: string): void {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(`[worktrunk-fresh] ${message}`);
}

async function isExecutable(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** True when `bin` runs and identifies itself as Worktrunk (`wt v0.83.0`), not another `wt` program. */
async function isWorktrunk(bin: string): Promise<boolean> {
  const cached = verified.get(bin);
  if (cached !== undefined) return cached;
  let result = false;
  try {
    const { stdout } = await execCommand(bin, ["--version"], {
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
    });
    result = WT_VERSION_OUTPUT.test(stdout.trim());
  } catch {
    result = false;
  }
  verified.set(bin, result);
  return result;
}

/**
 * Resolve the wt executable: WORKTRUNK_BIN first, then PATH (git-wt.exe/wt.exe on Windows).
 * Every candidate must run and identify itself as Worktrunk; an invalid WORKTRUNK_BIN warns once
 * and resolution falls through to PATH.
 */
export async function resolveWorktrunkBin(): Promise<string | null> {
  const configured = process.env.WORKTRUNK_BIN?.trim();
  if (configured) {
    if (await isWorktrunk(configured)) return configured;
    warnOnce(
      `WORKTRUNK_BIN (${configured}) is not an executable Worktrunk (wt) binary; ignoring it.`,
    );
  }
  const names = process.platform === "win32" ? ["git-wt.exe", "wt.exe"] : ["wt"];
  const dirs = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  for (const name of names) {
    for (const dir of dirs) {
      const candidate = join(dir, name);
      if (/WindowsApps/i.test(candidate)) continue;
      if ((await isExecutable(candidate)) && (await isWorktrunk(candidate))) return candidate;
    }
  }
  return null;
}

/** Returns the wt executable, or null after warning once so Paseo falls back to git. */
async function requireWorktrunk(): Promise<string | null> {
  const bin = await resolveWorktrunkBin();
  if (!bin) {
    warnOnce(
      "Worktrunk (wt) not found on the daemon PATH; falling back to git. Install wt or set WORKTRUNK_BIN.",
    );
  }
  return bin;
}

/** Creates (once) the empty plugin-owned config that isolates wt from the user's config. */
export async function ensureEmptyConfig(): Promise<string> {
  await mkdir(dirname(EMPTY_CONFIG_PATH), { recursive: true, mode: 0o700 });
  try {
    await writeFile(EMPTY_CONFIG_PATH, "", { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error) || error.code !== "EEXIST") throw error;
  }
  return EMPTY_CONFIG_PATH;
}

export async function scopeFor(policy: WorktreePolicy): Promise<WtScope> {
  return { configPath: policy.respectUserConfig ? null : await ensureEmptyConfig() };
}

/**
 * Hook policy: `--no-hooks` skips all hooks (wt cannot separate repo hooks from user hooks);
 * `--yes` runs repo hooks unattended. Untrusted sources never run hooks.
 */
export function hookArgs(policy: WorktreePolicy, untrusted: boolean): string[] {
  return untrusted || !policy.respectRepoConfig ? ["--no-hooks"] : ["--yes"];
}

function configArgs(scope: WtScope): string[] {
  return scope.configPath === null ? [] : ["--config", scope.configPath];
}

/** The worktree location is passed explicitly only when the user's wt config is not respected. */
function pathArgs(scope: WtScope, path: string): string[] {
  return scope.configPath === null ? [] : ["--path", path];
}

function parseSwitchOutput(stdout: string | undefined): SwitchJsonOutput | null {
  if (!stdout?.trim()) return null;
  try {
    const parsed: unknown = JSON.parse(stdout);
    if (typeof parsed !== "object" || parsed === null) return null;
    const { path, action, branch, created_branch, from_remote } = parsed as Record<string, unknown>;
    if (typeof path !== "string" || path.length === 0) return null;
    return {
      path,
      createdBranch:
        created_branch === true || (typeof from_remote === "string" && from_remote.length > 0),
      ...(typeof branch === "string" && branch ? { branch } : {}),
      ...(typeof action === "string" ? { action } : {}),
    };
  } catch {
    return null;
  }
}

function requireSwitchOutput(stdout: string): SwitchJsonOutput {
  const parsed = parseSwitchOutput(stdout);
  if (!parsed) throw new Error("wt switch --format=json output did not include a worktree path");
  return parsed;
}

export function buildCreateArgs(
  request: PluginWorktreeCreateInput,
  policy: WorktreePolicy,
  scope: WtScope,
  base?: string,
): string[] | null {
  const common = [
    ...configArgs(scope),
    "-C",
    request.repoRoot,
    "switch",
    "--no-cd",
    ...hookArgs(policy, request.untrusted),
    "--format=json",
    ...pathArgs(scope, request.path),
  ];
  switch (request.kind) {
    case "branch-off":
      return [
        ...common,
        "--create",
        request.branch,
        "--base",
        request.startPoint ?? base ?? request.baseRef,
      ];
    case "checkout-branch":
      return [...common, request.branch];
    case "checkout-change-request":
    case "checkout-github-pr":
      if (!request.headSha) return null;
      return [...common, "--create", request.branch, "--base", request.headSha];
  }
}

export function buildRemoveArgs(
  request: PluginWorktreeRemoveRequest,
  policy: WorktreePolicy,
  scope: WtScope,
): string[] {
  return [
    ...configArgs(scope),
    "-C",
    request.repoRoot ?? request.path,
    "remove",
    "--foreground",
    "--no-delete-branch",
    ...hookArgs(policy, request.untrusted || request.repoRoot === null),
    ...(request.force ? ["--force"] : []),
    request.path,
  ];
}

export function buildRestoreArgs(
  request: PluginWorktreeRestoreRequest,
  policy: WorktreePolicy,
  scope: WtScope,
  base?: string,
): string[] | null {
  if (request.target.type === "commit") return null;
  const common = [
    ...configArgs(scope),
    "-C",
    request.repoRoot,
    "switch",
    "--no-cd",
    ...hookArgs(policy, request.untrusted),
    "--format=json",
    ...pathArgs(scope, request.path),
  ];
  if (request.target.type === "branch") return [...common, request.target.branch];
  return [...common, "--create", request.target.branch, "--base", base ?? request.target.baseRef];
}

async function runWt(bin: string, args: string[], signal?: AbortSignal): Promise<string> {
  try {
    const { stdout } = await execCommand(bin, args, { signal, maxBuffer: MAX_OUTPUT_BYTES });
    return stdout;
  } catch (error) {
    const stderr =
      error instanceof Error && "stderr" in error && typeof error.stderr === "string"
        ? error.stderr.trim()
        : "";
    throw new Error(stderr || (error instanceof Error ? error.message : String(error)), {
      cause: error,
    });
  }
}

/** Switch output carried by a failed run, when wt reports the checkout before a hook failed. */
function failedSwitchOutput(error: unknown): SwitchJsonOutput | null {
  const stdout =
    error instanceof Error &&
    error.cause &&
    typeof error.cause === "object" &&
    "stdout" in error.cause
      ? error.cause.stdout
      : undefined;
  return typeof stdout === "string" ? parseSwitchOutput(stdout) : null;
}

async function createdBranchFile(worktreePath: string): Promise<string> {
  const { stdout } = await execCommand("git", ["rev-parse", "--absolute-git-dir"], {
    cwd: worktreePath,
  });
  return join(stdout.trim(), CREATED_BRANCH_FILE);
}

async function cleanupPartiallyCreatedWorktree(
  bin: string,
  scope: WtScope,
  repoRoot: string,
  output: SwitchJsonOutput | null,
): Promise<void> {
  if (output?.action !== "created") return;
  await runWt(bin, [
    ...configArgs(scope),
    "-C",
    repoRoot,
    "remove",
    "--foreground",
    "--no-delete-branch",
    "--no-hooks",
    "--force",
    output.path,
  ]);
  if (output.createdBranch && output.branch) {
    await execCommand("git", ["branch", "-D", "--", output.branch], { cwd: repoRoot });
  }
}

async function recordCreatedBranch(
  bin: string,
  scope: WtScope,
  repoRoot: string,
  output: SwitchJsonOutput,
): Promise<void> {
  if (output.action !== "created" || !output.createdBranch || !output.branch) return;
  try {
    // The linked worktree owns this record until removal. An archive keeps the branch.
    await writeFile(await createdBranchFile(output.path), output.branch, { flag: "wx" });
  } catch (error) {
    await cleanupPartiallyCreatedWorktree(bin, scope, repoRoot, output).catch(() => {});
    throw error;
  }
}

async function hasLocalBranch(
  repoRoot: string,
  branch: string,
  signal?: AbortSignal,
): Promise<boolean> {
  const ref = `refs/heads/${branch}`;
  const { stdout } = await execCommand("git", ["for-each-ref", "--format=%(refname)", ref], {
    cwd: repoRoot,
    signal,
  });
  return stdout.trim().split(/\r?\n/).includes(ref);
}

/** Creates a worktree through wt, or declines (undefined) so Paseo's git fallback runs. */
export async function createWithWorktrunk(
  request: PluginWorktreeCreateInput,
  policy: WorktreePolicy,
  signal: AbortSignal,
): Promise<{ type: "created"; path: string } | undefined> {
  const bin = await requireWorktrunk();
  if (!bin) return undefined;
  const createsLocalBranch =
    request.kind === "branch-off" ||
    request.kind === "checkout-change-request" ||
    request.kind === "checkout-github-pr";
  // A local branch collision declines so Git allocates a unique branch without touching the existing one.
  if (createsLocalBranch && (await hasLocalBranch(request.repoRoot, request.branch, signal))) {
    return undefined;
  }
  const scope = await scopeFor(policy);
  const base =
    request.kind === "branch-off" && !request.startPoint
      ? await resolveBaseRef({
          repoRoot: request.repoRoot,
          baseRef: request.baseRef,
          mode: policy.baseMode,
          signal,
        })
      : undefined;
  const args = buildCreateArgs(request, policy, scope, base);
  if (!args) return undefined;
  let stdout: string;
  try {
    stdout = await runWt(bin, args, signal);
  } catch (error) {
    await cleanupPartiallyCreatedWorktree(
      bin,
      scope,
      request.repoRoot,
      failedSwitchOutput(error),
    ).catch(() => {});
    throw error;
  }
  const output = requireSwitchOutput(stdout);
  // Switching to an existing checkout instead of creating one declines so Git allocates a unique branch.
  if (output.action !== undefined && output.action !== "created") return undefined;
  await recordCreatedBranch(bin, scope, request.repoRoot, output);
  return { type: "created", path: output.path };
}

export async function removeWithWorktrunk(
  request: PluginWorktreeRemoveRequest,
  policy: WorktreePolicy,
  signal: AbortSignal,
): Promise<{ type: "removed" } | undefined> {
  const bin = await requireWorktrunk();
  if (!bin) return undefined;
  const scope = await scopeFor(policy);
  const createdBranch =
    request.reason === "rollback" && request.repoRoot && request.branch
      ? await createdBranchFile(request.path)
          .then((file) => readFile(file, "utf8"))
          .catch(() => null)
      : null;
  await runWt(bin, buildRemoveArgs(request, policy, scope), signal);
  if (createdBranch && createdBranch === request.branch && request.repoRoot) {
    await execCommand("git", ["branch", "-D", "--", createdBranch], { cwd: request.repoRoot });
  }
  return { type: "removed" };
}

export async function restoreWithWorktrunk(
  request: PluginWorktreeRestoreRequest,
  policy: WorktreePolicy,
  signal: AbortSignal,
): Promise<{ type: "restored"; path: string } | undefined> {
  if (request.target.type === "commit") return undefined;
  const bin = await requireWorktrunk();
  if (!bin) return undefined;
  const scope = await scopeFor(policy);
  const base =
    request.target.type === "from-base"
      ? await resolveBaseRef({
          repoRoot: request.repoRoot,
          baseRef: request.target.baseRef,
          mode: policy.baseMode,
          signal,
        })
      : undefined;
  const args = buildRestoreArgs(request, policy, scope, base);
  if (!args) return undefined;
  let stdout: string;
  try {
    stdout = await runWt(bin, args, signal);
  } catch (error) {
    await cleanupPartiallyCreatedWorktree(
      bin,
      scope,
      request.repoRoot,
      failedSwitchOutput(error),
    ).catch(() => {});
    throw error;
  }
  const output = requireSwitchOutput(stdout);
  // Switching to a different existing checkout is not a restore of the recorded worktree.
  if (output.action !== undefined && output.action !== "created" && output.path !== request.path) {
    return undefined;
  }
  await recordCreatedBranch(bin, scope, request.repoRoot, output);
  return { type: "restored", path: output.path };
}
