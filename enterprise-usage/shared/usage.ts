export interface Balance {
  id: string;
  label: string;
  used: number | null;
  limit: number | null;
  remaining: number | null;
  usedPct: number | null;
  resetsAt: string | null;
  unit?: "usd" | "credits";
}
export interface Window {
  id: string;
  label: string;
  shortLabel: string;
  summary: boolean;
  usedPct: number | null;
  resetsAt: string | null;
}
export interface Account {
  /** The host's usage report id, e.g. `claude:<key>` or `omp:anthropic.<key>`. */
  id: string;
  label: string;
  source?: string;
  plan: string | null;
  status: "available" | "unavailable" | "error";
  message: string | null;
  balances: Balance[];
  windows: Window[];
  updatedAt: string | null;
  stale: boolean;
}
