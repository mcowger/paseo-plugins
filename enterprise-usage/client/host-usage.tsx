import { getPaseoClient, type PluginPopoverProps } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import {
  type ComponentType,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
} from "react";
import { accountSelectionKey, decodePublishedUsage } from "../shared/published-usage";
import { activeRefreshMs } from "../shared/staleness";
import type { Account } from "../shared/usage";

type Target = { hostId: string; localHostId: string; selectedAccounts?: readonly string[] };
const TargetContext = createContext<Target | null>(null);

export function UsageTarget({ children, ...target }: Target & { children: ReactNode }) {
  return <TargetContext.Provider value={target}>{children}</TargetContext.Provider>;
}

export function useUsageTarget(hostId: string) {
  const target = useContext(TargetContext);
  return target ?? { hostId, localHostId: hostId };
}

export function publishedUsageOptions(hostId: string) {
  return {
    queryKey: ["enterprise-usage", "published", hostId],
    queryFn: async () =>
      decodePublishedUsage((await getPaseoClient(hostId).providers.listUsage()).providers),
    staleTime: 30_000,
    retry: false as const,
    networkMode: "always" as const,
  };
}

export function useHostUsage(hostId: string, enabled = true) {
  return useQuery({
    ...publishedUsageOptions(hostId),
    enabled,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
}

export function selectAccounts(
  accounts: Account[],
  provider: "claude" | "codex",
  selected?: readonly string[],
) {
  return selected === undefined
    ? accounts
    : accounts.filter((account) => selected.includes(accountSelectionKey(provider, account.id)));
}

// Popovers are rendered by the host outside the sidebar's React context tree.
export function useUsagePopover(
  Content: ComponentType<PluginPopoverProps>,
  host: PluginPopoverProps["host"],
) {
  const target = useUsageTarget(host.id);
  return function TargetPopover(props: PluginPopoverProps) {
    return (
      <UsageTarget {...target}>
        <Content {...props} host={host} />
      </UsageTarget>
    );
  };
}

export const verticalItemWidth = 60;

export function useActiveRefresh(refresh: () => void) {
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    const timer = setInterval(() => latest.current(), activeRefreshMs);
    return () => clearInterval(timer);
  }, []);
}
