import {
  type PluginPopoverProps,
  type PluginSidebarItemProps,
  useHosts,
  useSettings,
} from "@getpaseo/plugin/client";
import { Pressable, ScrollView, Text, View } from "react-native";
import { hostPreferences, hostSectionLabel } from "../shared/hosts";
import { defaultSidebarOptions, type SidebarOptions, sidebarPreferences } from "../shared/sidebar";
import { HeightSlider } from "./height-slider";
import { HostSelection } from "./host-selection";
import { UsageTarget } from "./host-usage";
import { OpenRouterSidebar } from "./openrouter";
import { ClaudeUsageSidebar, CodexUsageSidebar } from "./usage";

const providers = [
  ["claude", "Claude"],
  ["codex", "Codex"],
  ["openrouter", "OpenRouter"],
] as const;
const values = [
  ["daily", "Today's spend"],
  ["weekly", "Weekly spend"],
  ["monthSpend", "Monthly spend"],
  ["monthly", "Monthly quota percentage"],
  ["limit", "Monthly limit"],
  ["status", "Status"],
] as const;

export function UsageSidebar(props: PluginSidebarItemProps) {
  const settings = useSettings(sidebarPreferences);
  const hostSettings = useSettings(hostPreferences);
  const hosts = useHosts();
  const hostIds =
    hostSettings.status === "ready"
      ? (hostSettings.values.hostIds ?? [props.host.id])
      : [props.host.id];
  const options = settings.status === "ready" ? settings.values : defaultSidebarOptions;
  return (
    <View style={{ flexDirection: "row-reverse", alignItems: "flex-start", gap: 2 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Manage usage bars"
        onPress={() => props.openPopover(ManageBars)}
        style={({ pressed }) => ({
          paddingHorizontal: 8,
          minWidth: props.layout.compact ? 44 : 28,
          minHeight: props.layout.compact ? 44 : 28,
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 6,
          backgroundColor: pressed ? props.theme.colors.surface2 : "transparent",
        })}
      >
        <View accessible={false} style={{ width: 16, height: 16, justifyContent: "space-around" }}>
          {[3, 9, 5].map((left) => (
            <View
              key={left}
              style={{ height: 1, backgroundColor: props.theme.colors.foregroundMuted }}
            >
              <View
                style={{
                  position: "absolute",
                  left,
                  top: -2,
                  width: 4,
                  height: 5,
                  borderRadius: 1,
                  backgroundColor: props.theme.colors.foregroundMuted,
                }}
              />
            </View>
          ))}
        </View>
      </Pressable>
      <View
        style={{
          flex: 1,
          minWidth: 0,
          flexDirection: options.orientation === "vertical" ? "row" : "column",
          flexWrap: options.orientation === "vertical" ? "wrap" : "nowrap",
          gap: 2,
        }}
      >
        {hostIds.map((id, index) => {
          const known = hosts.find((item) => item.serverId === id);
          const host = {
            id,
            label: known?.label ?? (id === props.host.id ? props.host.label : id),
          };
          const selectedAccounts =
            hostSettings.status === "ready" ? hostSettings.values.accounts[id] : undefined;
          const sectionLabel = hostSectionLabel(
            hostSettings.status === "ready" ? hostSettings.values.labels : {},
            id,
            host.label,
          );
          const vertical = options.orientation === "vertical";
          const separator = {
            borderColor: props.theme.colors.border,
            borderWidth: 0,
            ...(index === 0
              ? {}
              : vertical
                ? { borderLeftWidth: 1, paddingLeft: 6 }
                : { borderTopWidth: 1, paddingTop: 4 }),
          };
          return (
            <UsageTarget
              key={id}
              hostId={id}
              localHostId={props.host.id}
              selectedAccounts={selectedAccounts}
            >
              <View
                accessibilityLabel={`Usage on ${sectionLabel}`}
                style={{
                  gap: 2,
                  minWidth: 0,
                  ...(vertical ? {} : ({ width: "100%" } as const)),
                  ...separator,
                }}
              >
                <View style={{ alignSelf: "stretch", alignItems: "center" }}>
                  <Text
                    numberOfLines={1}
                    style={{
                      color: props.theme.colors.foregroundMuted,
                      fontSize: 11,
                      textAlign: "center",
                    }}
                  >
                    {sectionLabel}
                  </Text>
                </View>
                <View
                  style={{
                    flexDirection: vertical ? "row" : "column",
                    flexWrap: vertical ? "wrap" : "nowrap",
                    justifyContent: "center",
                    gap: 2,
                    minWidth: 0,
                    ...(vertical ? {} : ({ width: "100%" } as const)),
                  }}
                >
                  {options.providers.includes("claude") ? (
                    <ClaudeUsageSidebar {...props} host={host} options={options} />
                  ) : null}
                  {options.providers.includes("codex") ? (
                    <CodexUsageSidebar {...props} host={host} options={options} />
                  ) : null}
                  {options.providers.includes("openrouter") ? (
                    <OpenRouterSidebar {...props} host={host} options={options} />
                  ) : null}
                </View>
              </View>
            </UsageTarget>
          );
        })}
      </View>
    </View>
  );
}

function ManageBars({ theme, host, layout, close }: PluginPopoverProps) {
  const settings = useSettings(sidebarPreferences);
  const options = settings.status === "ready" ? settings.values : null;
  const save = (patch: Partial<SidebarOptions>) => {
    if (settings.status === "ready" && !settings.saving) {
      void settings.save({ ...settings.values, ...patch }, settings.revision);
    }
  };
  const choice = (
    label: string,
    selected: boolean,
    onPress: () => void,
    radio = false,
    disabled = false,
  ) => (
    <Pressable
      key={label}
      accessibilityRole={radio ? "radio" : "checkbox"}
      accessibilityLabel={label}
      accessibilityState={{ checked: selected, disabled: settings.saving || disabled }}
      disabled={settings.saving || disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 44,
        paddingHorizontal: 10,
        borderRadius: 6,
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        backgroundColor: pressed
          ? theme.colors.surface2
          : selected
            ? theme.colors.surface1
            : "transparent",
        opacity: settings.saving || disabled ? 0.6 : 1,
      })}
    >
      <View
        style={{
          width: 16,
          height: 16,
          borderRadius: radio ? 8 : 3,
          borderWidth: 1,
          borderColor: theme.colors.foregroundMuted,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {selected ? (
          <View
            style={{
              width: 8,
              height: 8,
              borderRadius: radio ? 4 : 1,
              backgroundColor: theme.colors.foreground,
            }}
          />
        ) : null}
      </View>
      <Text style={{ color: theme.colors.foreground, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
  return (
    <ScrollView
      style={{ width: layout.compact ? "100%" : 340, maxWidth: "100%", maxHeight: 560 }}
      contentContainerStyle={{ padding: 16, gap: 10 }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text
          accessibilityRole="header"
          style={{ color: theme.colors.foreground, fontSize: 16, fontWeight: "600" }}
        >
          Manage usage bars
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={close}
          style={{ minHeight: 44, paddingHorizontal: 10, justifyContent: "center" }}
        >
          <Text style={{ color: theme.colors.foreground, fontSize: 13 }}>Done</Text>
        </Pressable>
      </View>
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
        Host/account choices save on this device. Display options save on {host.label}.
      </Text>
      <HostSelection host={host} theme={theme} choice={choice} />
      {options ? (
        <>
          <Text
            accessibilityRole="header"
            style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}
          >
            Bars
          </Text>
          {providers.map(([id, label]) =>
            choice(label, options.providers.includes(id), () =>
              save({
                providers: options.providers.includes(id)
                  ? options.providers.filter((item) => item !== id)
                  : [...options.providers, id],
              }),
            ),
          )}
          <View accessibilityRole="radiogroup" accessibilityLabel="Bar orientation">
            {choice(
              "Horizontal bars",
              options.orientation === "horizontal",
              () => save({ orientation: "horizontal" }),
              true,
            )}
            {choice(
              "Vertical bars",
              options.orientation === "vertical",
              () => save({ orientation: "vertical" }),
              true,
            )}
          </View>
          <HeightSlider
            value={options.meterHeight}
            disabled={settings.saving}
            theme={theme}
            onChange={(meterHeight) => save({ meterHeight })}
          />
          {choice("Show Claude and Codex values", options.showPercent, () =>
            save({ showPercent: !options.showPercent }),
          )}
          <Text
            accessibilityRole="header"
            style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}
          >
            OpenRouter values
          </Text>
          {values.map(([id, label]) =>
            choice(label, options.openRouterValues.includes(id), () =>
              save({
                openRouterValues: options.openRouterValues.includes(id)
                  ? options.openRouterValues.filter((item) => item !== id)
                  : [...options.openRouterValues, id],
              }),
            ),
          )}
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
            Tap a bar for all values and refresh controls.
          </Text>
        </>
      ) : (
        <>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13 }}>
            {settings.status === "error" || settings.status === "invalid"
              ? settings.error
              : "Loading settings…"}
          </Text>
          {settings.status !== "loading" ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => void settings.reload()}
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <Text style={{ color: theme.colors.foreground, fontSize: 13 }}>Reload settings</Text>
            </Pressable>
          ) : null}
          {settings.status === "invalid" ? (
            <Pressable
              accessibilityRole="button"
              disabled={settings.saving}
              onPress={() => void settings.reset()}
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <Text style={{ color: theme.colors.foreground, fontSize: 13 }}>
                Reset bar settings
              </Text>
            </Pressable>
          ) : null}
        </>
      )}
      {settings.saveError ? (
        <Text accessibilityRole="alert" style={{ color: theme.colors.statusWarning, fontSize: 12 }}>
          {settings.saveError}
        </Text>
      ) : null}
    </ScrollView>
  );
}
