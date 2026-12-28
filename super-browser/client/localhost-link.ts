import type {
  PluginClientContext,
  PluginMarkdownMatcherPressContext,
} from "@getpaseo/plugin/client";
import {
  attachBrowserRpc,
  createBrowserTabRpc,
  detachBrowserRpc,
  navigateBrowserRpc,
} from "../shared/browser";
import { LOCALHOST_LINK_PATTERN, localhostLinkUrl } from "../shared/localhost-link";

const VIEWER_LABEL = "Localhost link";

/** Open the address in a new browser tab of the workspace whose Markdown was pressed. */
export async function openLocalhostLink(context: PluginMarkdownMatcherPressContext): Promise<void> {
  if (context.context === "global") {
    throw new Error("Open this link from a workspace to use Super Browser.");
  }
  const url = localhostLinkUrl(context.match.text);
  if (!url) throw new Error(`${context.match.text} is not a valid localhost address.`);
  const workspaceId = context.workspace.id;
  const attach = (tabId?: string) =>
    context.rpc(attachBrowserRpc, {
      workspaceId,
      viewerLabel: VIEWER_LABEL,
      ...(tabId ? { tabId } : {}),
    });
  // A failed detach only leaves a viewer that expires on its own.
  const detach = (viewerToken: string) =>
    context.rpc(detachBrowserRpc, { viewerToken }).catch(() => undefined);

  const opener = await attach();
  let tabId: string;
  try {
    ({ tabId } = await context.rpc(createBrowserTabRpc, { viewerToken: opener.viewerToken }));
  } finally {
    await detach(opener.viewerToken);
  }

  // A viewer is bound to one page, so navigating the new tab needs its own.
  const viewer = await attach(tabId);
  try {
    // Show the tab first: if the dev server is down, the error page is visible there.
    context.workspaceLayout.open({ panelId: "super-browser", params: { tabId } });
    await context.rpc(navigateBrowserRpc, {
      viewerToken: viewer.viewerToken,
      expected: {
        sessionId: viewer.state.sessionId,
        navigationGeneration: viewer.state.navigationGeneration,
        viewportGeneration: viewer.state.viewportGeneration,
      },
      action: { kind: "goto", url },
    });
  } finally {
    await detach(viewer.viewerToken);
  }
}

export function contributeSuperBrowserLocalhostLinks(client: PluginClientContext) {
  return client.addMarkdownMatcher({
    id: "localhost",
    pattern: LOCALHOST_LINK_PATTERN,
    onPress: openLocalhostLink,
  });
}
