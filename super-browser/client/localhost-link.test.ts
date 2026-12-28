import type { PluginMarkdownMatcherPressContext } from "@getpaseo/plugin/client";
import { describe, expect, it, vi } from "vitest";
import { LOCALHOST_LINK_PATTERN, localhostLinkUrl } from "../shared/localhost-link";
import { openLocalhostLink } from "./localhost-link";

const found = (text: string) => text.match(new RegExp(LOCALHOST_LINK_PATTERN, "g")) ?? [];

describe("localhost links", () => {
  it("finds loopback addresses without swallowing sentence punctuation", () => {
    expect(found("Run at localhost:5173/admin?x=1. Or (127.0.0.1:80), [::1]:3000!")).toEqual([
      "localhost:5173/admin?x=1",
      "127.0.0.1:80",
      "[::1]:3000",
    ]);
  });

  it("leaves ordinary links and lookalike hosts alone", () => {
    expect(
      found(
        "http://localhost:3000 evil.localhost:80 me@localhost:22 localhost localhost:80@evil.com",
      ),
    ).toEqual([]);
  });

  it("opens loopback addresses over HTTP and rejects unusable ports", () => {
    expect(localhostLinkUrl("localhost:3000/a")).toBe("http://localhost:3000/a");
    expect(localhostLinkUrl("localhost:0")).toBeNull();
    expect(localhostLinkUrl("localhost:70000")).toBeNull();
    expect(localhostLinkUrl("example.com:80")).toBeNull();
  });

  it("does not touch a browser when the press has no workspace", async () => {
    const rpc = vi.fn();
    const context = { context: "global", match: { text: "localhost:3000" }, rpc };
    await expect(
      openLocalhostLink(context as unknown as PluginMarkdownMatcherPressContext),
    ).rejects.toThrow("workspace");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("releases its viewers and keeps the tab on screen when navigation fails", async () => {
    let viewers = 0;
    const detached: string[] = [];
    const rpc = vi.fn(async (contract: { name: string }, input: { viewerToken?: string }) => {
      if (contract.name === "super-browser.attach") {
        viewers += 1;
        return { viewerToken: `viewer-${viewers}`, state: {} };
      }
      if (contract.name === "super-browser.tabs.create") return { tabId: "tab-new" };
      if (contract.name === "super-browser.navigate") throw new Error("connection refused");
      detached.push(input.viewerToken!);
      return { detached: true };
    });
    const open = vi.fn();
    const context = {
      context: "workspace",
      workspace: { id: "workspace-a" },
      workspaceLayout: { open },
      match: { text: "localhost:3000" },
      rpc,
    };
    await expect(
      openLocalhostLink(context as unknown as PluginMarkdownMatcherPressContext),
    ).rejects.toThrow("connection refused");
    expect(open).toHaveBeenCalledWith({ panelId: "super-browser", params: { tabId: "tab-new" } });
    expect(detached).toEqual(["viewer-1", "viewer-2"]);
  });
});
