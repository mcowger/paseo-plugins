import { z } from "zod";
import { type OpenRouterState, openRouterStateSchema } from "./openrouter";
import type { Account, Balance, Window } from "./usage";

export const openRouterSourceId = "enterprise-usage-openrouter";
export const openRouterAccountId = "api-key";
export const publishedUsagePayloadPrefix = "enterprise-usage.payload:";
export const publishedUsageVersion = 1;

// Structural transport types keep shared code independent of either SDK runtime.
interface ReportData {
  planLabel?: string;
  observedAt?: string;
  windows: {
    id: string;
    label: string;
    shortLabel?: string;
    summary?: boolean;
    usedPct?: number | null;
    remainingPct?: number | null;
    resetsAt?: string | null;
    durationSeconds?: number;
  }[];
  balances?: {
    id: string;
    label: string;
    used?: number | null;
    remaining?: number | null;
    limit?: number | null;
    unit: "usd" | "credits" | "requests" | "tokens";
    resetsAt?: string | null;
  }[];
  details?: { id: string; label: string; value: string }[];
}
type Problem =
  | { kind: "expired"; refreshedBy?: string }
  | { kind: "rejected"; status: number; refreshedBy?: string }
  | { kind: "no_quota"; detail: string };
export interface UsageEntry {
  id: string;
  sourceId: string;
  sourceLabel: string;
  account: { label?: string };
  fetchedAt: string;
  successfulAt?: string;
  report:
    | ({ status: "available" } & ReportData)
    | { status: "unavailable"; problem: Problem }
    | { status: "error"; error: string }
    | { status: "not_fetched" };
  lastSuccessful?: { fetchedAt: string; report: ReportData };
}
export interface HostUsage {
  claude: Account[];
  codex: Account[];
  openrouter: OpenRouterState | null;
}
type AccountProvider = "claude" | "codex";

export function accountSelectionKey(
  provider: AccountProvider | "openrouter",
  accountId: string,
): string {
  return JSON.stringify([provider, accountId]);
}

// Earlier versions saved this plugin's own account ids, which have no source prefix. They cannot
// be matched to host reports, so a selection that holds one selects all of that provider.
function isLegacySelection(key: string, provider: AccountProvider) {
  const prefix = JSON.stringify([provider]).slice(0, -1);
  return key.startsWith(`${prefix},`) && !key.includes(":");
}

export function isAccountSelected(
  selected: readonly string[],
  provider: AccountProvider,
  accountId: string,
) {
  return (
    selected.includes(accountSelectionKey(provider, accountId)) ||
    selected.some((key) => isLegacySelection(key, provider))
  );
}

function accountProvider(entry: UsageEntry): AccountProvider | null {
  if (entry.sourceId === "claude" || entry.sourceId === "codex") return entry.sourceId;
  // The OMP source covers many vendors; its report id names the one behind each account.
  if (entry.id.startsWith("omp:anthropic.")) return "claude";
  if (entry.id.startsWith("omp:openai-codex.")) return "codex";
  return null;
}

// Each source names the same individual spend limit differently.
const spendIds: ReadonlySet<string> = new Set([
  "extra_usage_monthly",
  "individual_limit",
  "individual_limit_usd",
  "individual_limit_credits",
  "anthropic:extra",
  "openai-codex:spend-cap",
]);
const sessionSeconds = 5 * 3600;
const weekSeconds = 7 * 86400;

function quota(data: ReportData): { balances: Balance[]; windows: Window[] } {
  const spendWindow = data.windows.find((window) => spendIds.has(window.id));
  const balances: Balance[] = [];
  let spend: Balance | null = null;
  for (const item of data.balances ?? []) {
    if (item.unit !== "usd" && item.unit !== "credits") continue;
    const isSpend = spendIds.has(item.id);
    const used = item.used ?? null;
    const limit = item.limit ?? null;
    const balance: Balance = {
      id: isSpend ? "spend" : item.id,
      label: item.label,
      used,
      limit,
      remaining: item.remaining ?? null,
      usedPct:
        (isSpend ? spendWindow?.usedPct : null) ??
        (used !== null && limit !== null && limit > 0 ? (used / limit) * 100 : null),
      resetsAt: item.resetsAt ?? (isSpend ? (spendWindow?.resetsAt ?? null) : null),
      unit: item.unit,
    };
    if (isSpend) spend = balance;
    else balances.push(balance);
  }
  const windows: Window[] = [];
  const taken = new Set<string>();
  for (const window of data.windows) {
    // A spend limit reported with amounts is shown once, as the balance.
    if (spend && spendIds.has(window.id)) continue;
    const summary = window.summary ?? false;
    let id = window.id;
    // The meters pair the account-wide session and week windows, whatever a source calls them.
    if (summary && window.durationSeconds === sessionSeconds && !taken.has("five_hour"))
      id = "five_hour";
    else if (summary && window.durationSeconds === weekSeconds && !taken.has("weekly"))
      id = "weekly";
    taken.add(id);
    windows.push({
      id,
      label: window.label,
      shortLabel: window.shortLabel ?? window.label,
      summary,
      usedPct: window.usedPct ?? (window.remainingPct == null ? null : 100 - window.remainingPct),
      resetsAt: window.resetsAt ?? null,
    });
  }
  // A spend limit supersedes the prepaid credit balance.
  return {
    balances: spend ? [spend, ...balances.filter((item) => item.id !== "credits")] : balances,
    windows,
  };
}

function problemMessage(problem: Problem, source: string) {
  if (problem.kind === "no_quota") return problem.detail;
  const refresher = problem.refreshedBy ?? source;
  return problem.kind === "expired"
    ? `This login has expired. Use ${refresher} to refresh it, then refresh here.`
    : `This login was rejected (HTTP ${problem.status}). Sign in again with ${refresher}, then refresh.`;
}

function account(entry: UsageEntry, provider: AccountProvider): Account | null {
  const { report } = entry;
  if (report.status === "not_fetched") return null;
  const source = entry.sourceId === "omp" ? "OMP" : entry.sourceLabel;
  const last = report.status === "available" ? report : entry.lastSuccessful?.report;
  return {
    id: entry.id,
    label: entry.account.label ?? (provider === "claude" ? "Claude account" : "Codex account"),
    source,
    plan: last?.planLabel ?? null,
    status: report.status,
    message:
      report.status === "available"
        ? null
        : report.status === "error"
          ? report.error
          : problemMessage(report.problem, source),
    ...(last ? quota(last) : { balances: [], windows: [] }),
    updatedAt:
      report.status === "available"
        ? (report.observedAt ?? entry.successfulAt ?? entry.fetchedAt)
        : (entry.lastSuccessful?.fetchedAt ?? null),
    stale: report.status !== "available" && last !== undefined,
  };
}

function openRouterPayload(report: ReportData): OpenRouterState {
  const matches = (report.details ?? []).filter((detail) =>
    detail.id.startsWith(publishedUsagePayloadPrefix),
  );
  const [match] = matches;
  if (matches.length !== 1 || match === undefined) throw new Error("Missing usage payload");
  const envelope = z
    .object({ version: z.literal(publishedUsageVersion), data: z.unknown() })
    .parse(JSON.parse(match.id.slice(publishedUsagePayloadPrefix.length)));
  return openRouterStateSchema.parse(envelope.data);
}

export function decodeUsageReports(reports: readonly UsageEntry[]): HostUsage {
  const result: HostUsage = { claude: [], codex: [], openrouter: null };
  for (const entry of reports) {
    if (entry.sourceId === openRouterSourceId) {
      if (entry.report.status !== "available") continue;
      try {
        result.openrouter = openRouterPayload(entry.report);
      } catch {
        // A malformed or newer publication must not turn into a plausible zero reading.
      }
      continue;
    }
    const provider = accountProvider(entry);
    const decoded = provider && account(entry, provider);
    if (provider && decoded) result[provider].push(decoded);
  }
  return result;
}
