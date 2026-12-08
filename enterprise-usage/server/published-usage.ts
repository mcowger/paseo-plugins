import type { UsageReport, UsageSourceRegistration } from "@getpaseo/plugin/server";
import { hashAccountKey } from "@getpaseo/plugin/server/usage";
import { z } from "zod";
import type { OpenRouterState } from "../shared/openrouter";
import {
  openRouterAccountId,
  publishedUsagePayloadPrefix,
  publishedUsageVersion,
  usageSourceIds,
} from "../shared/published-usage";
import type { Account } from "../shared/usage";

const accountInput = z.object({ accountId: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
// Paseo lists every published report in its context meter and renders each detail's label and
// value, but never its id. All quota data therefore travels in one detail id, with blank text,
// so the meter shows no quota data from this plugin.
function publish(data: unknown): UsageReport {
  return {
    status: "available",
    windows: [],
    balances: [],
    details: [
      {
        id: `${publishedUsagePayloadPrefix}${JSON.stringify({ version: publishedUsageVersion, data })}`,
        label: "",
        value: "",
      },
    ],
  };
}

export function publishAccount(account: Account): UsageReport {
  return publish(account);
}

export function publishOpenRouter(state: OpenRouterState): UsageReport {
  return publish(state);
}

export function createAccountUsageSource(
  provider: "claude" | "codex",
  reader: { read(refresh: boolean): Promise<{ accounts: Account[] }> },
): UsageSourceRegistration {
  return {
    id: usageSourceIds[provider],
    label: provider === "claude" ? "Claude" : "Codex",
    providers: [provider],
    input: accountInput,
    async discover() {
      const { accounts } = await reader.read(false);
      return accounts.map((account) => {
        const accountId = hashAccountKey(account.id);
        return {
          key: accountId,
          label: account.label,
          harness: account.source ?? "OMP",
          provider,
          input: { accountId },
        };
      });
    },
    async fetch(input) {
      const { accountId } = accountInput.parse(input);
      const { accounts } = await reader.read(false);
      const account = accounts.find((entry) => hashAccountKey(entry.id) === accountId);
      return account
        ? publishAccount(account)
        : {
            status: "unavailable",
            problem: {
              kind: "no_quota",
              detail: "This account is no longer available on this host.",
            },
          };
    },
  };
}

export function createOpenRouterUsageSource(reader: {
  read(refresh: boolean): Promise<OpenRouterState>;
}): UsageSourceRegistration {
  const accountId = hashAccountKey(openRouterAccountId);
  return {
    id: usageSourceIds.openrouter,
    label: "OpenRouter",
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
