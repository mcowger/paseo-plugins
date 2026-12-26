import type { PluginHooks } from "@getpaseo/plugin/server";
import { type Policy, resolveMode } from "../shared/policy";

type CreateRequest = PluginHooks["workspace.create.before"]["request"];

export interface Project {
  projectId: string;
  projectRootPath: string;
  projectKind: string;
}

export function enforcePolicy(
  policy: Policy,
  projects: readonly Project[],
  request: CreateRequest,
): CreateRequest {
  const { source } = request;
  // A managed directory belongs to no project, so no project policy applies to it.
  if (source.kind === "managed_directory") return request;
  const path = source.kind === "directory" ? source.path : source.cwd;
  const project = projects.find((candidate) =>
    source.projectId === undefined
      ? candidate.projectRootPath === path
      : candidate.projectId === source.projectId,
  );
  const mode = resolveMode(policy, project?.projectId ?? source.projectId);

  if (mode === "always-local") {
    const existingWorktree =
      source.kind === "directory" && project !== undefined && path !== project.projectRootPath;
    if (source.kind === "worktree" || existingWorktree) {
      throw new Error("Worktree Policy: this project never uses worktrees. Choose Local.");
    }
  }

  // A directory other than the project root is an existing worktree, which already satisfies this.
  if (
    mode === "always-worktree" &&
    source.kind === "directory" &&
    project?.projectKind === "git" &&
    source.path === project.projectRootPath
  ) {
    return {
      ...request,
      source: {
        kind: "worktree",
        cwd: source.path,
        projectId: project.projectId,
        action: "branch-off",
      },
    };
  }

  return request;
}
