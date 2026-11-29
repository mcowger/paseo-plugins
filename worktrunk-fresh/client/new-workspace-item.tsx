import { useNewWorkspace, useSettings } from "@getpaseo/plugin/client";
import {
  Action,
  Icon,
  Modal,
  SettingsCard,
  SettingsSelect,
  SettingsSwitch,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useCallback, useState } from "react";
import {
  type BaseMode,
  policyFromMetadata,
  type WorktreePolicy,
  worktreeSettings,
} from "../shared/settings";
import {
  BASE_MODE_OPTIONS,
  baseModeOption,
  baseModeOverride,
  type MetadataPatch,
  overrideSummary,
  REPO_CONFIG_HINT,
  REPO_CONFIG_LABEL,
  repoConfigOverride,
  USER_CONFIG_HINT,
  USER_CONFIG_LABEL,
  userConfigOverride,
} from "./options";

const baseModeOptions = BASE_MODE_OPTIONS.map(({ value, label }) => ({ value, label }));

/**
 * One compact "Worktrunk" field on the New workspace setup. Its title carries the summary of the
 * overrides that differ from Settings; the overrides themselves are edited in a modal, since
 * new-workspace items have no popover. Renders nothing for a local (non-worktree) workspace.
 */
export function WorktrunkNewWorkspaceItem() {
  const newWorkspace = useNewWorkspace();
  const settings = useSettings(worktreeSettings);
  const toast = useToast();
  const [open, setOpen] = useState(false);

  const applyPatch = useCallback(
    (patch: MetadataPatch) => {
      newWorkspace
        .setMetadata(patch)
        .catch((error: unknown) =>
          toast.error(error instanceof Error ? error.message : String(error)),
        );
    },
    [newWorkspace, toast],
  );
  const changeBaseMode = useCallback(
    (value: BaseMode) => {
      if (settings.status === "ready") applyPatch(baseModeOverride(value, settings.values));
    },
    [applyPatch, settings],
  );
  const changeUserConfig = useCallback(
    (value: boolean) => {
      if (settings.status === "ready") applyPatch(userConfigOverride(value, settings.values));
    },
    [applyPatch, settings],
  );
  const changeRepoConfig = useCallback(
    (value: boolean) => {
      if (settings.status === "ready") applyPatch(repoConfigOverride(value, settings.values));
    },
    [applyPatch, settings],
  );

  if (newWorkspace.isolation !== "worktree" || settings.status !== "ready") return null;

  const defaults: WorktreePolicy = settings.values;
  const policy = policyFromMetadata(newWorkspace.metadata, defaults);
  const baseModeApplies = newWorkspace.baseRef?.type !== "change-request";
  const summary = overrideSummary(policy, defaults, baseModeApplies);
  const title = summary.length > 0 ? `Worktrunk: ${summary.join(", ")}` : "Worktrunk";

  return (
    <>
      <Action title={title} icon="GitBranch" onPress={() => setOpen(true)} />
      <Modal title="Worktrunk" icon={<Icon name="GitBranch" />} open={open} onOpenChange={setOpen}>
        <Modal.Content>
          <SettingsCard>
            {baseModeApplies ? (
              <SettingsSelect
                label="Base"
                hint={`${baseModeOption(policy.baseMode).hint} Ignored when checking out an existing branch.`}
                value={policy.baseMode}
                options={baseModeOptions}
                onValueChange={changeBaseMode}
              />
            ) : null}
            <SettingsSwitch
              label={USER_CONFIG_LABEL}
              hint={USER_CONFIG_HINT}
              value={policy.respectUserConfig}
              onValueChange={changeUserConfig}
            />
            <SettingsSwitch
              label={REPO_CONFIG_LABEL}
              hint={REPO_CONFIG_HINT}
              value={policy.respectRepoConfig}
              onValueChange={changeRepoConfig}
            />
          </SettingsCard>
        </Modal.Content>
      </Modal>
    </>
  );
}
