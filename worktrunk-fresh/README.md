# Worktrunk fresh

Routes Paseo worktree creation, archive removal, and restore through [Worktrunk](https://worktrunk.dev) (`wt`), and lets you choose how a new worktree's base is refreshed.

## Base modes

A new worktree branches from the project's base branch. Choose how that base is refreshed:

- **Latest:** `git fetch <remote> <branch>`, then branch from the fetched remote-tracking ref.
- **Remote:** branch from the remote-tracking ref as last fetched. No fetch.
- **Local:** branch from the local branch as it is.

The local branch is never fast-forwarded or otherwise changed. If a mode cannot be honored (no remote, a local-only branch, or a fetch failure), the plugin logs a warning without secrets and falls back to a usable ref. A fetch failure falls back to the stale remote ref, then to the local branch. Creation never fails over this.

Change-request checkouts, fork checkouts, and branch checkouts ignore the base mode.

## Config policy

| Setting | On | Off |
| --- | --- | --- |
| Respect user wt config | wt's own worktree-path template decides placement | Plugin passes `--config <empty file>` and `wt switch --path` with Paseo's path |
| Respect repo wt config | Repo hooks run unattended (`--yes`) | `--no-hooks` |

Fork checkouts always run with `--no-hooks` and never `--yes`.

**Caveat:** with *Respect repo wt config* off, `--no-hooks` also skips your user hooks. Worktrunk cannot separate the two.

## Settings and New workspace

- **Settings → Worktrees** sets the defaults for base mode and both config switches. Changes save immediately. The Command Center item "Configure worktrees" opens the same screen.
- The **Worktrunk** field on the New workspace setup (worktree isolation only) shows a summary when its overrides differ from Settings. Its modal sets the three overrides for that workspace. Overrides equal to the default are not stored. The base-mode control is hidden when the base is a change request.

## Requirements

- Paseo `>= 0.18.0`
- `wt` on the daemon's `PATH`, or `WORKTRUNK_BIN` set in the daemon environment
- Tested with Worktrunk `wt` 0.83.0

If `wt` is missing, the plugin warns once and Paseo falls back to its built-in git worktree handling.

## Install

```bash
paseo plugin install /absolute/path/to/paseo-plugins/worktrunk-fresh
```

Development checks, from the plugin directory:

```bash
npm install
npm run typecheck
npm run lint
npm test
```
