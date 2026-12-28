import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { describe, expect, it } from "vitest";
import {
  VIEWER_EXPIRED_MESSAGE,
  ViewerOwners,
  WORKSPACE_RECHECK_MS,
} from "../server/viewer-access";

function caller(
  accountId: string,
  visible: Set<string>,
  sessionId = "session",
): PluginHandlerContext {
  return {
    origin: { sessionId },
    account: { id: accountId },
    paseo: {
      workspaces: {
        ref: (id: string) => ({ refresh: async () => (visible.has(id) ? { id } : null) }),
      },
    },
  } as unknown as PluginHandlerContext;
}

describe("viewer ownership", () => {
  it("rejects another account and tokens attached before a reload", async () => {
    const visible = new Set(["ws_a"]);
    const owners = new ViewerOwners();
    owners.record("token", caller("alice", visible), "ws_a");

    await expect(owners.require("token", caller("alice", visible))).resolves.toBeUndefined();
    await expect(owners.require("token", caller("bob", visible))).rejects.toThrow(
      VIEWER_EXPIRED_MESSAGE,
    );
    const scoped = caller("alice", new Set(), "restricted");
    expect(owners.owns("token", scoped)).toBe(false);
    await expect(owners.require("token", scoped)).rejects.toThrow(VIEWER_EXPIRED_MESSAGE);
    await expect(new ViewerOwners().require("token", caller("alice", visible))).rejects.toThrow(
      VIEWER_EXPIRED_MESSAGE,
    );
  });

  it("stops serving a viewer once the account loses its workspace", async () => {
    let now = 0;
    const visible = new Set(["ws_a"]);
    const owners = new ViewerOwners(() => now);
    owners.record("token", caller("alice", visible), "ws_a");
    visible.delete("ws_a");

    now = WORKSPACE_RECHECK_MS;
    await expect(owners.require("token", caller("alice", visible))).rejects.toThrow(
      "Workspace not found",
    );
    // A failed check must not count as a fresh one.
    await expect(owners.require("token", caller("alice", visible))).rejects.toThrow(
      "Workspace not found",
    );
  });
});
