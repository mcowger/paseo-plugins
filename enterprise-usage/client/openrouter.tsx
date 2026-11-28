import {
  type PluginPopoverProps,
  type PluginSidebarItemProps,
  useRpc,
} from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image, Pressable, Text, View } from "react-native";
import { type OpenRouterState, openRouterRpc } from "../shared/openrouter";
import { accountSelectionKey, openRouterAccountId } from "../shared/published-usage";
import type { SidebarOptions } from "../shared/sidebar";
import { isOlderThanStaleLimit } from "../shared/staleness";
import {
  publishedUsageOptions,
  useActiveRefresh,
  useUsagePopover,
  useUsageTarget,
  verticalItemWidth,
} from "./host-usage";
import { usageLogos } from "./logos";
import { meterColor } from "./meter-color";
import { formatSpend as amount, openRouterSummary, staleOpenRouter } from "./openrouter-meter";

const summaryIcons = {
  daily:
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAABmJLR0QA/wD/AP+gvaeTAAACBUlEQVRoge2a7S4DQRSGH5XuH9wKDYniGgTVjd6RICLxdQXoJVHFL9wAfpAm+DHTpM6sbmfM7Ifsk5ykSefMvGd39u3MbKHi/7IOPOtYz1mLE0/Al46nUINMheoYJTz4WLUQnWZJVUDeTFLAqJu0Lfp+/uVzGi08u9eomwyAzoR5Ljba0WN4da/RAmyLsEGK91ZAO6HjAepW+yL4GMGujiaTuxxkfmpcnzNr0hwiAnaALtAD3nT0gCv9XZSQ5+p0XomBB35OhaS4B7Zz0pjINHBIunAZBxTkh/QIe/HD2M9B7w9iTFHvwDHQBGZ0rAAnwEdCe592bEWEOecfgfkxOQ1My7wj+cEOTgfzyi9MkNfAvBNxII1j6QoRxxa5pyL30oegoRfLOfqb59+KdssWY62I3BsPeoy5mbZseBVtZi0KmBO5L656fPqwzZ5XtpX7Zyf+OoWaFmOtityeBz3WXImOTyxyz0TuhQ9BtuwIEe8oi0xjkYLYaIRamMmHa1wRS5jTog/UgyodQwtzjn6gfH4V5TazwBpwjnnlP4GNzFULDnBfzO3moNeghlpV2orfoyDL6SFbqIVZmvA+sJmTxtQtZR3lKJeo5cGrjmuUVcYkP7CZbClLvakv9bFK6Q+2Sn+0WPrDXVeHcH1HZnW8Xr0jy5uqgLwJWYDrO7LCUPq/GlRMwjdfnnSt8Sd3uQAAAABJRU5ErkJggg==",
  weekly:
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAABmJLR0QA/wD/AP+gvaeTAAABfklEQVRoge2ZsU7DMBCGv1ZssANdGFjgXdqViREJHoulEyuChYJYQBXiKSgzVWGHIQmII43PThzbyJ90U+93/6uv9kWBTCbjyhh4LWMcQN+aBfBZxiKAHoCBq7D84jZrtdUDMHQRxURTAQPgFJgDH/xsdxUS+bkpTPolcA8c47A7I+DWwZSvuAa2tOaHwF0EpmVMtQWcRWB2XUw0BcyF6BLYrskz9bQJk34PeBI5M83C70K042jAhEZ/IHKWXS0M/V1k1j+UVtDXKNHop+58lUltbusuaPTzr2/iJEi+gA1FjssR2RvJ70AuIDSa/0Bs98Avkt+BXEBo2hRQDWNy2Fo3nNnmO+MyTsuoG49t81V+km+hOmyfB3y3UH4eiJo+T6He8HUKefGTfAvV4esU8u3nmxchOOzQjC0j4WWlEV0I0TOw78lgE7vAlfDyqBFO+LttscSJtvppBGZlzLC4VDeB8whMV3FD0VLWHFG85nkLYHoFPFC0TehxJpOJli+GXdc7kgEBngAAAABJRU5ErkJggg==",
  monthSpend:
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAABmJLR0QA/wD/AP+gvaeTAAABfklEQVRoge2ZsU7DMBCGv1ZssANdGFjgXdqViREJHoulEyuChYJYQBXiKSgzVWGHIQmII43PThzbyJ90U+93/6uv9kWBTCbjyhh4LWMcQN+aBfBZxiKAHoCBq7D84jZrtdUDMHQRxURTAQPgFJgDH/xsdxUS+bkpTPolcA8c47A7I+DWwZSvuAa2tOaHwF0EpmVMtQWcRWB2XUw0BcyF6BLYrskz9bQJk34PeBI5M83C70K042jAhEZ/IHKWXS0M/V1k1j+UVtDXKNHop+58lUltbusuaPTzr2/iJEi+gA1FjssR2RvJ70AuIDSa/0Bs98Avkt+BXEBo2hRQDWNy2Fo3nNnmO+MyTsuoG49t81V+km+hOmyfB3y3UH4eiJo+T6He8HUKefGTfAvV4esU8u3nmxchOOzQjC0j4WWlEV0I0TOw78lgE7vAlfDyqBFO+LttscSJtvppBGZlzLC4VDeB8whMV3FD0VLWHFG85nkLYHoFPFC0TehxJpOJli+GXdc7kgEBngAAAABJRU5ErkJggg==",
  monthly:
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAABmJLR0QA/wD/AP+gvaeTAAABfklEQVRoge2ZsU7DMBCGv1ZssANdGFjgXdqViREJHoulEyuChYJYQBXiKSgzVWGHIQmII43PThzbyJ90U+93/6uv9kWBTCbjyhh4LWMcQN+aBfBZxiKAHoCBq7D84jZrtdUDMHQRxURTAQPgFJgDH/xsdxUS+bkpTPolcA8c47A7I+DWwZSvuAa2tOaHwF0EpmVMtQWcRWB2XUw0BcyF6BLYrskz9bQJk34PeBI5M83C70K042jAhEZ/IHKWXS0M/V1k1j+UVtDXKNHop+58lUltbusuaPTzr2/iJEi+gA1FjssR2RvJ70AuIDSa/0Bs98Avkt+BXEBo2hRQDWNy2Fo3nNnmO+MyTsuoG49t81V+km+hOmyfB3y3UH4eiJo+T6He8HUKefGTfAvV4esU8u3nmxchOOzQjC0j4WWlEV0I0TOw78lgE7vAlfDyqBFO+LttscSJtvppBGZlzLC4VDeB8whMV3FD0VLWHFG85nkLYHoFPFC0TehxJpOJli+GXdc7kgEBngAAAABJRU5ErkJggg==",
  limit:
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAABmJLR0QA/wD/AP+gvaeTAAADL0lEQVRoge2YzUsWURTGfyPu0oogaCNEpRIKiWGhrtoEpUQSZgT2Qf+G6yApNGgTtAihoAwSwogI+8D2FlHZh7iJsrCszCzLWtwZ3vHMvTN3rvP2Bs4DF+ad+5xznjNzzn3vXMiRY2XDy8hPJbALaAUagE3ABqDCn58F3gETwBgwCtz175cMZUA7MATMA39SjnngOtDm+/pn8IBDwDMH0abxFOgku4owohZ4kKFwOe4BNcUSfxz4FhP8BdAPdAF1mvl61Js7C7yM8TMLHMlSuAecNgT7CVwEmjR2kiuxExgAFgy+e8mgpDzggiHADWBLjG1SAgFqgGFDjPMsM4kzGqe2r9g2gQCmEj2VWrWPYxpnb1HrvA2mQnZTljaNfgwZt9tWdIBaok/jDVCdwsd+lPAp/zpNbJnELPHlugQecF/jwPbJZ4HtwJzQMGJrfJDoKzyavcZEnNDoOJBkVIb6VwwbfadQCj3A6uLoBd93TyjeD6HlCQmrUrsw0K3R02SfSCB8WhNPatgT52hIkAdYuprIRNI0p0QHhSetEx6sXpfEvWsmh5VEd5VNvsi4AC5oJNqkpgfULO7PAat0TvcJ4nhozvSKXRJYD0wmCJcl+lpw2nSOewWpX8ORTZa2hMpRy6FOdNwicU7wT+qc3xKkrpTibNBHVHyfhd1hYTOsI8ktbv3y9S5BN1HxI6i3koRtwm5cR/osSGuXLbkAXdNOovrBBuuE7YyOtChIWX3e6Zp2DpWULcqF/S8dKcsEqlHr9QfUR48snbS7S5nAgo70RZDWOAgHqAI+EhWdpmklZAl90pFkE9c5BAIYxCz+PXZNK9Eg/DwPJsLnMRPCyDWBlpi53xjqNwFSy6vgIpzAmCC1OgRKwqKjXbP4/Si4CCcwKkh7HYM9dJwzwdNo0fqpILqZ2+EQsAr95m8G2Ojgr0X4MW7mQJ1VhskDDgEBNgNXKOyZrvr3XHBZaBqMI7cJ8gJFPOqzwFZU04c17Y4z0H1S3iyuxljcFloeY/EH20m0fv+X0WGTtYc6JS61WDnu2IgPUI06Cyq16GB8xWERCE7WSi3e5csvR44cOXKsEPwF9E1jA84a9JEAAAAASUVORK5CYII=",
} as const;

function useOpenRouter(hostId: string) {
  const call = useRpc(openRouterRpc);
  const queryClient = useQueryClient();
  const target = useUsageTarget(hostId);
  const remote = target.hostId !== target.localHostId;
  const queryKey = ["enterprise-usage", "openrouter-api", hostId];
  const read = async (refresh = false): Promise<OpenRouterState> => {
    try {
      if (!remote) return await call({ refresh });
      const report = await queryClient.fetchQuery({
        ...publishedUsageOptions(hostId),
        ...(refresh ? { staleTime: 0 } : {}),
      });
      return report.openrouter ?? { status: "not-configured", reading: null };
    } catch {
      return staleOpenRouter(queryClient.getQueryData<OpenRouterState>(queryKey));
    }
  };
  const query = useQuery({
    queryKey,
    queryFn: () => read(),
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    retry: false,
    networkMode: "always",
  });
  const refresh = () => {
    void queryClient.fetchQuery({
      queryKey,
      queryFn: () => read(true),
      staleTime: 0,
      retry: false,
      networkMode: "always",
    });
  };
  const selected =
    target.selectedAccounts === undefined ||
    target.selectedAccounts.includes(accountSelectionKey("openrouter", openRouterAccountId));
  return { state: selected ? query.data : undefined, busy: query.isFetching, refresh, selected };
}

function statusLabel(state: OpenRouterState | undefined) {
  if (!state) return "Loading…";
  switch (state.status) {
    case "available":
      return null;
    case "stale":
      return "Stale";
    case "unavailable":
      return "Unavailable";
    case "not-configured":
      return "Not configured";
  }
}

export function OpenRouterSidebar({
  theme,
  host,
  openPopover,
  options,
}: PluginSidebarItemProps & { options: SidebarOptions }) {
  const { state, selected, refresh } = useOpenRouter(host.id);
  useActiveRefresh(refresh);
  const Details = useUsagePopover(OpenRouterDetails, host);
  const reading = state?.reading;
  const status =
    state?.status === "stale" && !isOlderThanStaleLimit(reading?.updatedAt)
      ? null
      : statusLabel(state);
  const summary = openRouterSummary(reading);
  const vertical = options.orientation === "vertical";
  const values = {
    daily: { label: "Spent today", value: summary.daily },
    weekly: { label: "Spent this week", value: amount(reading?.week) },
    monthSpend: { label: "Spent this month", value: amount(reading?.month) },
    monthly: { label: "Monthly quota used", value: summary.monthly },
    limit: { label: "Monthly limit", value: summary.limit },
  };
  if (!selected || state?.status === "not-configured") return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${host.label}: OpenRouter API-key spend: today ${amount(reading?.today)}, this week ${amount(reading?.week)}, this month ${amount(reading?.month)}, monthly quota used ${summary.monthly}, monthly limit ${amount(reading?.monthlyLimit)}${status ? `, ${status}` : ""}. Show details`}
      onPress={() => openPopover(Details)}
      style={({ pressed }) => ({
        paddingHorizontal: vertical ? 4 : 6,
        paddingVertical: 5,
        ...(vertical ? { width: verticalItemWidth } : {}),
        borderRadius: 6,
        minWidth: 0,
        backgroundColor: pressed ? theme.colors.surface2 : "transparent",
      })}
    >
      <View style={{ flexDirection: vertical ? "column" : "row", alignItems: "center", gap: 5 }}>
        <Image
          accessibilityLabel="OpenRouter"
          source={{ uri: usageLogos.openrouter }}
          style={{ width: 14, height: 14, tintColor: theme.colors.foregroundMuted }}
        />
        <View
          accessibilityRole="progressbar"
          accessibilityLabel="OpenRouter monthly quota used"
          accessibilityValue={
            summary.fill === null
              ? { text: "Monthly quota usage not reported" }
              : {
                  min: 0,
                  max: 100,
                  now: summary.fill,
                  text: `${amount(reading?.month)} of ${amount(reading?.monthlyLimit)}`,
                }
          }
          style={
            vertical
              ? {
                  width: 6,
                  height: options.meterHeight,
                  borderRadius: 3,
                  backgroundColor: theme.colors.border,
                  overflow: "hidden",
                  justifyContent: "flex-end",
                }
              : {
                  flex: 1,
                  minWidth: 12,
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: theme.colors.border,
                  overflow: "hidden",
                }
          }
        >
          {summary.fill !== null ? (
            <View
              style={{
                height: vertical ? `${summary.fill}%` : "100%",
                width: vertical ? "100%" : `${summary.fill}%`,
                backgroundColor: meterColor(theme, summary.fill),
              }}
            />
          ) : null}
        </View>
        <View
          style={{
            flexDirection: vertical ? "column" : "row",
            alignItems: "center",
            flexWrap: vertical ? "nowrap" : "wrap",
            gap: 5,
            flexShrink: 1,
          }}
        >
          {options.openRouterValues
            .filter((icon) => icon !== "status")
            .map((icon) => (
              <View
                key={icon}
                accessibilityLabel={`${values[icon].label}: ${values[icon].value}`}
                style={{ flexDirection: "row", alignItems: "center", gap: 3 }}
              >
                <Image
                  accessibilityLabel={values[icon].label}
                  source={{ uri: summaryIcons[icon] }}
                  style={{ width: 12, height: 12, tintColor: theme.colors.foregroundMuted }}
                />
                <Text
                  numberOfLines={1}
                  style={{
                    color: theme.colors.foreground,
                    fontSize: 11,
                    fontVariant: ["tabular-nums"],
                    flexShrink: 1,
                  }}
                >
                  {values[icon].value}
                </Text>
              </View>
            ))}
        </View>
      </View>
      {options.openRouterValues.includes("status") && status ? (
        <Text style={{ color: theme.colors.statusWarning, fontSize: 11 }}>{status}</Text>
      ) : null}
    </Pressable>
  );
}

function OpenRouterDetails({ theme, host, layout }: PluginPopoverProps) {
  const { state, busy, refresh } = useOpenRouter(host.id);
  const reading = state?.reading;
  const status = statusLabel(state);
  return (
    <View style={{ width: layout.compact ? "100%" : 340, maxWidth: "100%", padding: 16, gap: 14 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <Text
          accessibilityRole="header"
          style={{ color: theme.colors.foreground, fontSize: 16, fontWeight: "600" }}
        >
          OpenRouter usage
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh OpenRouter usage"
          accessibilityState={{ disabled: busy, busy }}
          disabled={busy}
          onPress={refresh}
          style={({ pressed }) => ({
            minHeight: layout.compact ? 44 : 34,
            paddingHorizontal: 10,
            justifyContent: "center",
            borderRadius: 5,
            backgroundColor: pressed ? theme.colors.surface2 : theme.colors.surface1,
          })}
        >
          <Text style={{ color: theme.colors.foreground, fontSize: 12 }}>
            {busy ? "Refreshing…" : "Refresh"}
          </Text>
        </Pressable>
      </View>
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{host.label}</Text>
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
        API-key spend in USD. The sidebar shows today's spend and the percentage of monthly quota
        used.
      </Text>
      {status ? (
        <Text
          accessibilityRole={
            state?.status === "stale" || state?.status === "unavailable" ? "alert" : undefined
          }
          style={{ color: theme.colors.statusWarning, fontSize: 13, lineHeight: 19 }}
        >
          {state?.status === "not-configured"
            ? "Not configured: set OPENROUTER_API_KEY on the daemon host."
            : state?.status === "stale"
              ? "Stale: could not refresh OpenRouter usage. Showing the last successful reading."
              : state?.status === "unavailable"
                ? "OpenRouter usage is unavailable. Check the host connection and API-key configuration, then refresh."
                : status}
        </Text>
      ) : null}
      {(
        [
          ["Today", reading?.today],
          ["This week", reading?.week],
          ["This month", reading?.month],
          [reading?.limitLabel ?? "Monthly limit", reading?.monthlyLimit],
        ] as const
      ).map(([label, value]) => (
        <View
          key={label}
          style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}
        >
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>{label}</Text>
          <Text
            selectable
            style={{ color: theme.colors.foreground, fontSize: 13, fontVariant: ["tabular-nums"] }}
          >
            {amount(value)}
          </Text>
        </View>
      ))}
      {reading ? (
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
          {reading.stale ? "Last successful update" : "Updated"}:{" "}
          {new Date(reading.updatedAt).toLocaleString()}
        </Text>
      ) : null}
    </View>
  );
}
