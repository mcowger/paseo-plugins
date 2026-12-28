# Super Draw

Super Draw adds an Excalidraw editor and agent diagram tools to each workspace. You and your agents edit the same files, with live merging in the panel.

This is an independently maintained hard fork of [lerenn/paseo-excalidraw](https://github.com/lerenn/paseo-excalidraw). Its plugin ID and MCP server key are `super-draw`. It requires Paseo 0.23.0 or later.

## Start drawing

Open a workspace, add a tab, and choose **Super Draw**. Create a file such as `docs/architecture.excalidraw`, then ask a new agent to draw or refine it.

Claude, Codex, OpenCode, Copilot, and OMP agents created after the plugin is enabled receive the tools automatically. Pi requires opt-in through **Agent tools** in the plugin’s settings. Existing agents retain their saved configuration.

## Agent features

- Place shapes, text, and paths at explicit coordinates in one atomic batch.
- Group and ungroup editable components.
- Duplicate components with offsets and remapped internal references.
- Set roughness, stroke width, opacity, fonts, and corners during creation or refinement.
- Change layer order and draw paths from point lists.
- Render editable files or inspect saved PNG whiteboards through `view_diagram`.

Editable-file previews use headless Chromium on the daemon host. Install the Playwright browser if it is unavailable. Image interpretation requires a vision-capable model and a runtime that forwards MCP images.

## Files and safety

Files stay inside the workspace or agent project, including through symbolic links. The local MCP endpoint uses signed project-scoped URLs. Plugins run with your user’s access, so review code and dependencies before installing.

The editor runs in desktop and web apps. Mobile displays a notice while agents can still work on diagrams. Standard `.excalidraw`, `.excalidraw.svg`, and `.excalidraw.png` formats are preserved. Agent mutations target JSON files. Image diagrams remain editable through the panel.

See the [README](https://github.com/mcowger/paseo-plugins/tree/main/super-draw#readme) for installation, browser setup, collaboration limits, and development commands.
