# Worktree Policy (prototype)

Sets the New workspace screen's isolation per project.

Configure it under **Settings → Plugins → Worktree Policy**.

If the daemon must not run without this policy, run `paseo plugin require worktree-policy`
after installation. The daemon won't start or stay running if the plugin fails to load.

| Mode | New workspace screen | On create |
|---|---|---|
| Default to local / worktree | Preselected; you can change it | Not enforced |
| Never use a worktree | Local preselected | Worktree requests are rejected |
| Always use a worktree | Worktree preselected | Local requests become a new worktree; an existing worktree is kept |

The enforced modes also apply to workspaces created by the CLI and agents.
Plugins cannot hide or lock Paseo's isolation picker.
