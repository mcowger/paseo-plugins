import type { UsageReport, UsageSourceRegistration } from "@getpaseo/plugin/server";
import { hashAccountKey } from "@getpaseo/plugin/server/usage";
import { z } from "zod";
import type { OpenRouterState } from "../shared/openrouter";
import {
  openRouterAccountId,
  openRouterSourceId,
  publishedUsagePayloadPrefix,
  publishedUsageVersion,
} from "../shared/published-usage";

const accountInput = z.object({ accountId: z.string().regex(/^[a-f0-9]{64}$/) }).strict();

// Paseo lists every published report in its context meter and renders each detail's label and
// value, but never its id. All quota data therefore travels in one detail id, with blank text,
// so the meter shows no quota data from this plugin.
export function publishOpenRouter(state: OpenRouterState): UsageReport {
  return {
    status: "available",
    windows: [],
    balances: [],
    details: [
      {
        id: `${publishedUsagePayloadPrefix}${JSON.stringify({ version: publishedUsageVersion, data: state })}`,
        label: "",
        value: "",
      },
    ],
  };
}

export function createOpenRouterUsageSource(reader: {
  read(refresh: boolean): Promise<OpenRouterState>;
}): UsageSourceRegistration {
  const accountId = hashAccountKey(openRouterAccountId);
  return {
    id: openRouterSourceId,
    label: "OpenRouter limits (Enterprise Usage)",
    input: accountInput,
    async discover() {
      // An unconfigured account is not published, so hosts show nothing for it.
      const state = await reader.read(false);
      return state.status === "not-configured"
        ? []
        : [{ key: accountId, label: "API key", input: { accountId } }];
    },
    async fetch(input) {
      if (accountInput.parse(input).accountId !== accountId)
        return {
          status: "unavailable",
          problem: {
            kind: "no_quota",
            detail: "This OpenRouter account is not available on this host.",
          },
        };
      return publishOpenRouter(await reader.read(false));
    },
  };
}
