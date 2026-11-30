import { type PluginSurfaceProps, type SettingsState, useSettings } from "@getpaseo/plugin/client";
import {
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsSection,
  SettingsSelect,
} from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo, useState } from "react";
import { Text } from "react-native";
import { draftFromSettings, type FrpDraft, settingsFromDraft } from "../shared/draft";
import { frpSettings } from "../shared/settings";

type Ready = Extract<SettingsState<typeof frpSettings.schema>, { status: "ready" }>;

const SCHEME_OPTIONS = [
  { label: "https", value: "https" },
  { label: "http", value: "http" },
] as const;

function FrpControls({ settings, theme }: { settings: Ready; theme: PluginSurfaceProps["theme"] }) {
  const [draft, setDraft] = useState<FrpDraft>(() => draftFromSettings(settings.values));
  const errorStyle = useMemo(() => ({ color: theme.colors.statusDanger }), [theme]);
  const result = useMemo(() => settingsFromDraft(draft), [draft]);
  const errors = "errors" in result ? result.errors : {};
  const dirty =
    "values" in result && JSON.stringify(result.values) !== JSON.stringify(settings.values);

  const setField = useCallback(
    <K extends keyof FrpDraft>(key: K) =>
      (value: FrpDraft[K]) =>
        setDraft((current) => ({ ...current, [key]: value })),
    [],
  );
  const save = useCallback(() => {
    if ("values" in result) void settings.save(result.values, settings.revision);
  }, [result, settings]);

  return (
    <SettingsSection
      title="frp tunnel"
      info="Connects frpc to your frps server. Each exposure gets a random subdomain of the subdomain host."
    >
      <SettingsCard>
        <SettingsInput
          label="Server address"
          hint="frps host that frpc connects to."
          initialValue={draft.serverAddr}
          placeholder="frp.example.com"
          disabled={settings.saving}
          onChangeText={setField("serverAddr")}
        />
        <SettingsInput
          label="Server port"
          hint="frps bindPort. Defaults to 7000."
          initialValue={draft.serverPort}
          placeholder="7000"
          error={errors.serverPort}
          disabled={settings.saving}
          onChangeText={setField("serverPort")}
        />
        <SettingsInput
          label="Auth token"
          hint="Must match auth.token on frps. Stored unencrypted in plugin settings."
          initialValue={draft.authToken}
          secureTextEntry
          disabled={settings.saving}
          onChangeText={setField("authToken")}
        />
        <SettingsInput
          label="Subdomain host"
          hint="frps subdomainHost. Public URLs are <random>.<this host>."
          initialValue={draft.subdomainHost}
          placeholder="tunnel.example.com"
          disabled={settings.saving}
          onChangeText={setField("subdomainHost")}
        />
        <SettingsInput
          label="Hostname template"
          hint="e.g. {project}-{branch}. Variables: {project} {branch} {worktree} {service} {random}. Blank: random. Without {random} the URL is guessable."
          initialValue={draft.subdomainTemplate}
          placeholder="{project}-{branch}"
          error={errors.subdomainTemplate}
          disabled={settings.saving}
          onChangeText={setField("subdomainTemplate")}
        />
        <SettingsSelect
          label="Public scheme"
          hint="Use https when TLS terminates in front of frps."
          value={draft.publicScheme}
          options={SCHEME_OPTIONS}
          disabled={settings.saving}
          onValueChange={setField("publicScheme")}
        />
        <SettingsInput
          label="Public port"
          hint="Only when it is not 443 (https) or 80 (http)."
          initialValue={draft.publicPort}
          error={errors.publicPort}
          disabled={settings.saving}
          onChangeText={setField("publicPort")}
        />
        <SettingsInput
          label="frpc binary"
          hint="Defaults to frpc on PATH."
          initialValue={draft.binaryPath}
          placeholder="frpc"
          disabled={settings.saving}
          onChangeText={setField("binaryPath")}
        />
        <SettingsAction
          label="Apply changes"
          actionLabel={settings.saving ? "Saving…" : "Save"}
          disabled={!dirty || settings.saving}
          onPress={save}
        />
      </SettingsCard>
      {settings.saveError ? (
        <Text accessibilityRole="alert" style={errorStyle}>
          {settings.saveError}
        </Text>
      ) : null}
    </SettingsSection>
  );
}

export function FrpSettings({ theme }: PluginSurfaceProps) {
  const settings = useSettings(frpSettings);
  const style = useMemo(() => ({ color: theme.colors.foreground }), [theme]);
  if (settings.status === "loading") return <Text style={style}>Loading settings…</Text>;
  if (settings.status !== "ready")
    return (
      <SettingsSection title="frp tunnel">
        <Text style={style}>{settings.error}</Text>
        <SettingsAction label="Try again" actionLabel="Reload" onPress={settings.reload} />
        {settings.status === "invalid" ? (
          <SettingsAction
            label="Restore default settings"
            actionLabel="Reset"
            onPress={settings.reset}
          />
        ) : null}
      </SettingsSection>
    );
  return <FrpControls settings={settings} theme={theme} />;
}
