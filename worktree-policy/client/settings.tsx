import { type PluginSurfaceProps, usePaseo, useSettings } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsSection, SettingsSelect } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { Text } from "react-native";
import { MODE_OPTIONS, type Mode, policySettings } from "../shared/policy";

const INHERIT = "inherit";

export function PolicySettings({ theme, host }: PluginSurfaceProps) {
  const paseo = usePaseo();
  const settings = useSettings(policySettings);
  const projects = useQuery({
    queryKey: ["worktree-policy", "projects", host.id],
    queryFn: async () => (await paseo.projects.list()).projects,
  });
  const muted = { color: theme.colors.foregroundMuted };

  if (settings.status === "loading" || projects.isPending) {
    return <Text style={muted}>Loading…</Text>;
  }
  if (settings.status !== "ready") return <Text style={muted}>{settings.error}</Text>;
  if (projects.isError) return <Text style={muted}>{projects.error.message}</Text>;

  const { values, revision, saving, saveError, save } = settings;

  const setProject = (projectId: string, value: string) => {
    const { [projectId]: _previous, ...others } = values.projects;
    const next = value === INHERIT ? others : { ...others, [projectId]: value as Mode };
    void save({ ...values, projects: next }, revision);
  };

  return (
    <>
      {saveError ? <Text style={muted}>{saveError}</Text> : null}
      <SettingsSection title="All projects">
        <SettingsCard>
          <SettingsSelect
            label="Fallback"
            value={values.fallback}
            options={MODE_OPTIONS}
            disabled={saving}
            onValueChange={(value) => void save({ ...values, fallback: value as Mode }, revision)}
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Projects">
        <SettingsCard>
          {projects.data
            .filter((project) => project.projectKind === "git")
            .map((project) => (
              <SettingsSelect
                key={project.projectId}
                label={project.projectCustomName ?? project.projectDisplayName}
                value={values.projects[project.projectId] ?? INHERIT}
                options={[{ value: INHERIT, label: "Use fallback" }, ...MODE_OPTIONS]}
                disabled={saving}
                onValueChange={(value) => setProject(project.projectId, value)}
              />
            ))}
        </SettingsCard>
      </SettingsSection>
    </>
  );
}
