import type { Account } from "./usage";

export const staleAfterMs = 60 * 60 * 1000;
export const activeRefreshMs = 30 * 60 * 1000;

export function isOlderThanStaleLimit(updatedAt: string | null | undefined, now = Date.now()) {
  const updated = updatedAt ? Date.parse(updatedAt) : Number.NaN;
  return Number.isNaN(updated) || now - updated > staleAfterMs;
}

export function sidebarStatus(
  account: Pick<Account, "stale" | "status" | "updatedAt">,
  requestFailed: boolean,
  now = Date.now(),
) {
  if (account.stale || requestFailed)
    return isOlderThanStaleLimit(account.updatedAt, now) ? "Stale" : null;
  return account.status !== "available" ? "Unavailable" : null;
}
