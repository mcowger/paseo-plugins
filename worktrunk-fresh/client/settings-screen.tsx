import { type PluginSurfaceProps, type SettingsState, useSettings } from "@getpaseo/plugin/client";
import {
  SettingsAction,
  SettingsCard,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
} from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo } from "react";
import { Text } from "react-native";
import { type BaseMode, worktreeSettings } from "../shared/settings";
import {
  BASE_MODE_OPTIONS,
  baseModeOption,
  REPO_CONFIG_HINT,
  REPO_CONFIG_LABEL,
  USER_CONFIG_HINT,
  USER_CONFIG_LABEL,
} from "./options";

type Ready = Extract<SettingsState<typeof worktreeSettings.schema>, { status: "ready" }>;

function WorktreeControls({
  settings,
  theme,
}: {
  settings: Ready;
  theme: PluginSurfaceProps["theme"];
}) {
  const errorStyle = useMemo(() => ({ color: theme.colors.statusDanger }), [theme]);
  const changeBaseMode = useCallback(
    (baseMode: BaseMode) => {
      void settings.save({ ...settings.values, baseMode }, settings.revision);
    },
    [settings],
  );
  const changeUserConfig = useCallback(
    (respectUserConfig: boolean) => {
      void settings.save({ ...settings.values, respectUserConfig }, settings.revision);
    },
    [settings],
  );
  const changeRepoConfig = useCallback(
    (respectRepoConfig: boolean) => {
      void settings.save({ ...settings.values, respectRepoConfig }, settings.revision);
    },
    [settings],
  );
  return (
    <SettingsSection title="Worktrees" info="Used by New workspace unless it overrides them.">
      <SettingsCard>
        <SettingsSelect
          label="Default base"
          hint={baseModeOption(settings.values.baseMode).hint}
          value={settings.values.baseMode}
          options={BASE_MODE_OPTIONS.map(({ value, label }) => ({ value, label }))}
          disabled={settings.saving}
          onValueChange={changeBaseMode}
        />
        <SettingsSwitch
          label={USER_CONFIG_LABEL}
          hint={USER_CONFIG_HINT}
          value={settings.values.respectUserConfig}
          disabled={settings.saving}
          onValueChange={changeUserConfig}
        />
        <SettingsSwitch
          label={REPO_CONFIG_LABEL}
          hint={REPO_CONFIG_HINT}
          value={settings.values.respectRepoConfig}
          disabled={settings.saving}
          onValueChange={changeRepoConfig}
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

export function WorktreeSettings({ theme }: PluginSurfaceProps) {
  const settings = useSettings(worktreeSettings);
  const style = useMemo(() => ({ color: theme.colors.foreground }), [theme]);
  if (settings.status === "loading") return <Text style={style}>Loading settings…</Text>;
  if (settings.status !== "ready")
    return (
      <SettingsSection title="Worktrees">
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
  return <WorktreeControls settings={settings} theme={theme} />;
}
