import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { accountSelectionKey } from "../shared/published-usage";
import type { Account } from "../shared/usage";
import { hasSelectedProvider, publishedUsageOptions, selectAccounts } from "./host-usage";

const { getClient, listUsage } = vi.hoisted(() => ({
  getClient: vi.fn(),
  listUsage: vi.fn(),
}));
vi.mock("@getpaseo/plugin/client", () => ({ getPaseoClient: getClient }));

const clients: QueryClient[] = [];
function client() {
  const result = new QueryClient();
  clients.push(result);
  return result;
}
afterEach(() => {
  clients.forEach((value) => value.clear());
  clients.length = 0;
  vi.resetAllMocks();
});

describe("published host usage routing", () => {
  it("targets the requested host and shares one collection request across consumers", async () => {
    getClient.mockReturnValue({ providers: { listUsage } });
    listUsage.mockResolvedValue({ providers: [] });
    const cache = client();
    const results = await Promise.all([
      cache.fetchQuery(publishedUsageOptions("remote-a")),
      cache.fetchQuery(publishedUsageOptions("remote-a")),
      cache.fetchQuery(publishedUsageOptions("remote-a")),
    ]);
    expect(getClient).toHaveBeenCalledWith("remote-a");
    expect(listUsage).toHaveBeenCalledTimes(1);
    expect(results).toEqual(Array(3).fill({ claude: [], codex: [], openrouter: null }));
    await cache.fetchQuery(publishedUsageOptions("remote-a"));
    expect(listUsage).toHaveBeenCalledTimes(1);
  });

  it("isolates hosts and forces a new report collection on manual refresh", async () => {
    getClient.mockReturnValue({ providers: { listUsage } });
    listUsage.mockResolvedValue({ providers: [] });
    const cache = client();
    await cache.fetchQuery(publishedUsageOptions("remote-a"));
    await cache.fetchQuery(publishedUsageOptions("remote-b"));
    await cache.fetchQuery({ ...publishedUsageOptions("remote-a"), staleTime: 0 });
    expect(getClient.mock.calls.map(([host]) => host)).toEqual(["remote-a", "remote-b", "remote-a"]);
    expect(listUsage).toHaveBeenCalledTimes(3);
  });

  it("keeps the last host report after failure without reading a different host", async () => {
    getClient.mockReturnValue({ providers: { listUsage } });
    listUsage.mockResolvedValueOnce({ providers: [] }).mockRejectedValueOnce(new Error("offline"));
    const cache = client();
    const options = publishedUsageOptions("remote-a");
    const previous = await cache.fetchQuery(options);
    await expect(cache.fetchQuery({ ...options, staleTime: 0 })).rejects.toThrow("offline");
    expect(cache.getQueryData(options.queryKey)).toBe(previous);
    expect(getClient.mock.calls.map(([host]) => host)).toEqual(["remote-a", "remote-a"]);
  });
});

describe("per-host account presentation", () => {
  const accounts: Account[] = ["first", "second"].map((id) => ({
    id, label: id, plan: null, status: "available", message: null,
    balances: [], windows: [], updatedAt: null, stale: false,
  }));

  it("defaults to all accounts and distinguishes empty selection", () => {
    expect(selectAccounts(accounts, "claude")).toBe(accounts);
    expect(selectAccounts(accounts, "claude", [])).toEqual([]);
  });

  it("filters only presentation and never confuses provider account identities", () => {
    const selected = [accountSelectionKey("claude", "second")];
    expect(selectAccounts(accounts, "claude", selected)).toEqual([accounts[1]]);
    expect(selectAccounts(accounts, "codex", selected)).toEqual([]);
    expect(accounts).toHaveLength(2);
    expect(hasSelectedProvider("claude", selected)).toBe(true);
    expect(hasSelectedProvider("codex", selected)).toBe(false);
    expect(hasSelectedProvider("claude", [])).toBe(false);
    expect(hasSelectedProvider("claude")).toBe(true);
  });
});
