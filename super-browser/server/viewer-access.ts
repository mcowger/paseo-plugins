import type { PluginHandlerContext } from "@getpaseo/plugin/server";

/** Same text the supervisor uses for an unknown viewer, so the panel reattaches. */
export const VIEWER_EXPIRED_MESSAGE = "Viewer token is invalid or expired";
/** How long a confirmed workspace grant is trusted before the next viewer call checks again. */
export const WORKSPACE_RECHECK_MS = 30_000;
const MAX_VIEWER_OWNERS = 1_024;

interface ViewerOwner {
  accountId: string;
  sessionId: string | undefined;
  workspaceId: string;
  checkedAt: number;
}

/** Throws unless the calling account can see the workspace; `context.paseo` carries its scope. */
export async function requireWorkspace(
  context: PluginHandlerContext,
  workspaceId: string,
): Promise<void> {
  if (!(await context.paseo.workspaces.ref(workspaceId).refresh()))
    throw new Error("Workspace not found");
}

/**
 * Ties each viewer token to the account that attached it. A token alone is not enough: the caller
 * must be that account and must still see the workspace. Unknown tokens fail closed, so a viewer
 * that outlived a plugin reload attaches again.
 */
export class ViewerOwners {
  private readonly owners = new Map<string, ViewerOwner>();

  constructor(private readonly now: () => number = Date.now) {}

  record(viewerToken: string, context: PluginHandlerContext, workspaceId: string): void {
    this.owners.set(viewerToken, {
      accountId: context.account.id,
      sessionId: context.origin.sessionId,
      workspaceId,
      checkedAt: this.now(),
    });
    if (this.owners.size > MAX_VIEWER_OWNERS) {
      const oldest = this.owners.keys().next().value;
      if (oldest !== undefined) this.owners.delete(oldest);
    }
  }

  owns(viewerToken: string, context: PluginHandlerContext): boolean {
    const owner = this.owners.get(viewerToken);
    return owner?.accountId === context.account.id && owner.sessionId === context.origin.sessionId;
  }

  async require(viewerToken: string, context: PluginHandlerContext): Promise<void> {
    const owner = this.owners.get(viewerToken);
    if (!owner || !this.owns(viewerToken, context)) throw new Error(VIEWER_EXPIRED_MESSAGE);
    const now = this.now();
    if (now - owner.checkedAt < WORKSPACE_RECHECK_MS) return;
    await requireWorkspace(context, owner.workspaceId);
    owner.checkedAt = now;
    // Re-insert so the size cap drops idle viewers before live ones.
    if (this.owners.delete(viewerToken)) this.owners.set(viewerToken, owner);
  }

  forget(viewerToken: string): void {
    this.owners.delete(viewerToken);
  }

  clear(): void {
    this.owners.clear();
  }
}
