/** Per-tab state Paseo persists across tab restoration and app reloads. */
import { z } from "zod";
import { browserTabIdSchema } from "../shared/browser";

export const browserPanelStateSchema = z.object({
  scaleMode: z.enum(["fit", "actual"]),
  selectedTabId: browserTabIdSchema.nullable(),
  /** The last tab a panel opener asked for, so a restored panel keeps the later selection. */
  openedTabId: z.exactOptional(browserTabIdSchema),
});
export type BrowserPanelState = z.infer<typeof browserPanelStateSchema>;

/** What `workspaceLayout.open` may send to the panel. */
export const browserPanelParamsSchema = z.object({ tabId: browserTabIdSchema.optional() });
export type BrowserPanelParams = z.infer<typeof browserPanelParamsSchema>;

export const DEFAULT_BROWSER_PANEL_STATE: BrowserPanelState = {
  scaleMode: "fit",
  selectedTabId: null,
};
