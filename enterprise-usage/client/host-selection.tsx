import {
  type PluginHostProps,
  type PluginHostSummary,
  useHosts,
  useSettings,
} from "@getpaseo/plugin/client";
import { type ReactNode, useEffect, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { hostPreferences } from "../shared/hosts";
import {
  accountSelectionKey,
  isAccountSelected,
  openRouterAccountId,
} from "../shared/published-usage";
import { useHostUsage } from "./host-usage";

type Choice = (
  label: string,
  selected: boolean,
  onPress: () => void,
  radio?: boolean,
  disabled?: boolean,
) => ReactNode;

export function HostSelection({
  host,
  theme,
  choice,
}: Pick<PluginHostProps, "host" | "theme"> & { choice: Choice }) {
  const hosts = useHosts();
  const settings = useSettings(hostPreferences);
  if (settings.status !== "ready") {
    return (
      <View style={{ gap: 4 }}>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
          {settings.status === "loading" ? "Loading host choices…" : settings.error}
        </Text>
        {settings.status !== "loading" ? (
          <Pressable
            accessibilityRole="button"
            disabled={settings.saving}
            onPress={() => void settings.reload()}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={{ color: theme.colors.foreground, fontSize: 13 }}>
              Reload host choices
            </Text>
          </Pressable>
        ) : null}
        {settings.status === "invalid" ? (
          <Pressable
            accessibilityRole="button"
            disabled={settings.saving}
            onPress={() => void settings.reset()}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={{ color: theme.colors.foreground, fontSize: 13 }}>Reset host choices</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }
  const selected = settings.values.hostIds ?? [host.id];
  const available: readonly PluginHostSummary[] = hosts.some((item) => item.serverId === host.id)
    ? hosts
    : [{ serverId: host.id, label: host.label, status: "online" }, ...hosts];
  const listed = [
    ...available,
    ...selected
      .filter((id) => !available.some((item) => item.serverId === id))
      .map((serverId) => ({ serverId, label: serverId, status: "offline" as const })),
  ];
  return (
    <View style={{ gap: 4 }}>
      <Text
        accessibilityRole="header"
        style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}
      >
        Hosts and accounts
      </Text>
      {listed.map((item) => (
        <View key={item.serverId}>
          {choice(
            `${item.label}${item.status === "online" ? "" : ` (${item.status})`}`,
            selected.includes(item.serverId),
            () => {
              void settings.save(
                {
                  ...settings.values,
                  hostIds: selected.includes(item.serverId)
                    ? selected.filter((id) => id !== item.serverId)
                    : [...selected, item.serverId],
                },
                settings.revision,
              );
            },
            false,
            settings.saving,
          )}
          {selected.includes(item.serverId) ? (
            <>
              <HostLabelInput host={item} theme={theme} />
              <HostAccounts host={item} theme={theme} choice={choice} />
            </>
          ) : null}
        </View>
      ))}
      {settings.saveError ? (
        <Text accessibilityRole="alert" style={{ color: theme.colors.statusWarning, fontSize: 12 }}>
          {settings.saveError}
        </Text>
      ) : null}
    </View>
  );
}

function HostAccounts({
  host,
  theme,
  choice,
}: {
  host: PluginHostSummary;
  theme: PluginHostProps["theme"];
  choice: Choice;
}) {
  const settings = useSettings(hostPreferences);
  const query = useHostUsage(host.serverId, host.status === "online");
  if (settings.status !== "ready") return null;
  if (host.status !== "online")
    return (
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, paddingLeft: 20 }}>
        Reconnect this host to choose accounts.
      </Text>
    );
  const usage = query.data;
  const saved = settings.values.accounts[host.serverId];
  const accounts = usage
    ? [
        ...(["claude", "codex"] as const).flatMap((provider) =>
          usage[provider].map((account) => ({
            key: accountSelectionKey(provider, account.id),
            label: `${provider === "claude" ? "Claude" : "Codex"} · ${account.label}${account.source ? ` (${account.source})` : ""}`,
            checked: saved === undefined || isAccountSelected(saved, provider, account.id),
          })),
        ),
        ...(usage.openrouter
          ? [
              {
                key: accountSelectionKey("openrouter", openRouterAccountId),
                label: "OpenRouter · API key",
                checked:
                  saved === undefined ||
                  saved.includes(accountSelectionKey("openrouter", openRouterAccountId)),
              },
            ]
          : []),
      ]
    : [];
  const selected = accounts.filter((account) => account.checked).map((account) => account.key);
  return (
    <View style={{ paddingLeft: 20, gap: 4 }}>
      {query.isError ? (
        <Text accessibilityRole="alert" style={{ color: theme.colors.statusWarning, fontSize: 12 }}>
          {query.error.message}
        </Text>
      ) : null}
      {query.isPending ? (
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>Loading accounts…</Text>
      ) : null}
      {!query.isPending && !query.isError && accounts.length === 0 ? (
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
          No accounts found. Sign in with OMP, Claude Code or Codex on the host. OpenRouter needs
          this version of Enterprise Usage there.
        </Text>
      ) : null}
      {accounts.map((account) => (
        <View key={account.key}>
          {choice(
            account.label,
            account.checked,
            () => {
              const next = account.checked
                ? selected.filter((key) => key !== account.key)
                : [...selected, account.key];
              void settings.save(
                {
                  ...settings.values,
                  accounts: { ...settings.values.accounts, [host.serverId]: next },
                },
                settings.revision,
              );
            },
            false,
            settings.saving,
          )}
        </View>
      ))}
    </View>
  );
}

function HostLabelInput({
  host,
  theme,
}: {
  host: PluginHostSummary;
  theme: PluginHostProps["theme"];
}) {
  const settings = useSettings(hostPreferences);
  const saved = settings.status === "ready" ? (settings.values.labels[host.serverId] ?? "") : "";
  const [draft, setDraft] = useState(saved);
  useEffect(() => setDraft(saved), [saved]);
  if (settings.status !== "ready") return null;
  const commit = () => {
    const next = draft.trim();
    if (next === saved || settings.saving) return;
    const labels = { ...settings.values.labels };
    if (next) labels[host.serverId] = next;
    else delete labels[host.serverId];
    void settings.save({ ...settings.values, labels }, settings.revision);
  };
  return (
    <TextInput
      accessibilityLabel={`Section label for ${host.label}`}
      value={draft}
      onChangeText={setDraft}
      onBlur={commit}
      onSubmitEditing={commit}
      maxLength={40}
      placeholder={`Label (default: ${host.label})`}
      placeholderTextColor={theme.colors.foregroundMuted}
      style={{
        marginLeft: 20,
        minHeight: 36,
        paddingHorizontal: 8,
        color: theme.colors.foreground,
        fontSize: 13,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: 6,
      }}
    />
  );
}
