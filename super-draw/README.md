# Super Draw

View and edit [Excalidraw](https://excalidraw.com) diagrams inside [Paseo](https://paseo.sh), together with your coding agents.

Super Draw is an independently maintained hard fork of [lerenn/paseo-excalidraw](https://github.com/lerenn/paseo-excalidraw), imported from commit `a4c68dd25bc3d476efb3f8c77e3b1f349d964c9b`. The upstream MIT license and attribution are preserved in [LICENSE](LICENSE). Its plugin ID and MCP server key are `super-draw`. Diagram files retain the standard Excalidraw format.

Requires **Paseo 0.23.0 or later**. The editor runs in the desktop and web apps. Mobile shows an explanatory notice, and agents can still edit diagrams.

## Install

Plugins run with your user’s access on the daemon host. Review this repository and its dependencies before installing.

From this checkout, run the following command.

```bash
paseo plugin install "$PWD/super-draw"
```

For a Git installation, use this repository’s plugin subdirectory.

```bash
paseo plugin install https://github.com/mcowger/paseo-plugins.git --path super-draw
```

Open a workspace, add a tab, and choose **Super Draw**, or run **Open Super Draw diagrams** from the Command Center.

New **Claude, Codex, OpenCode, Copilot, and OMP** agents receive diagram tools automatically. Pi remains opt-in through the plugin’s **Agent tools** settings, because support depends on its installed runtime. Existing agents keep their saved configuration. Create a new agent to receive the fork’s tools. An installed upstream `excalidraw` plugin and its settings remain separate.

## Diagram tools

| Tool | Purpose |
| --- | --- |
| `list_diagrams` | Find diagrams in the project |
| `read_diagram` | Read element IDs, labels, positions, and groups |
| `view_diagram` | Render editable JSON or read a saved PNG as an MCP image |
| `create_diagram` | Create an editable file |
| `add_elements` | Place up to 100 items at explicit coordinates in one atomic edit |
| `add_shape`, `add_text`, `connect` | Add individual components and bound arrows |
| `update`, `delete`, `align` | Refine existing content |
| `group_elements`, `ungroup_elements` | Create nested groups and dissolve them without deleting content |
| `duplicate_elements` | Copy elements or groups with `offsetX` and `offsetY`, returning old-to-new ID pairs |
| `reorder_elements` | Change layer order using `front`, `back`, `forward`, or `backward` |
| `add_path` | Draw a line, polyline, or closed path from absolute point coordinates |
| `build_diagram` | Build a flowchart with automatic layout |

`update`, `delete`, `align`, `duplicate_elements`, and `reorder_elements` accept group IDs. Updating a group’s `x` and `y` moves its top-left corner. Duplication includes bound labels and arrows connecting copied elements, and remaps internal element and group IDs. Nested groups remain editable.

Shapes and connectors accept `roughness`, `strokeWidth`, `opacity`, and `roundness` (`round` or `sharp`). Text and shape labels accept `fontFamily`, including `excalifont`, `virgil`, `helvetica`, `cascadia`, `nunito`, `lilita-one`, `comic-shanns`, and `liberation-sans`. Use `update` to refine existing styles. `add_elements` also accepts `kind: "path"` with a `points` array, so one batch can create a complete component.

### Precise batch placement

Call `add_elements` on an existing editable diagram. It saves once and returns IDs in input order. Any invalid item leaves the file unchanged. Bound shape labels remain editable text.

```json
{
  "path": "docs/flow.excalidraw",
  "elements": [
    { "kind": "rectangle", "label": "API", "x": 0, "y": 0, "background": "blue" },
    { "kind": "text", "text": "Public endpoint", "x": 0, "y": 100 }
  ]
}
```

### Repeat an editable component

Call `group_elements` with the component’s element IDs. Then call `duplicate_elements` with that group ID to create another copy without resending its definition.

```json
{
  "path": "docs/flow.excalidraw",
  "ids": ["GROUP_ID"],
  "offsetX": 320,
  "offsetY": 0
}
```

For a chart line, call `add_path` with points in drawing order. Set `closed` to join the final point back to the start, or add arrowheads through `startArrowhead` and `endArrowhead`.

```json
{
  "path": "docs/flow.excalidraw",
  "points": [[0, 200], [80, 140], [160, 170], [240, 60]],
  "color": "blue",
  "strokeWidth": 3,
  "roughness": 0
}
```

### Visual previews

`view_diagram` returns an MCP PNG image for an editable `.excalidraw` file or an existing `.excalidraw.png` whiteboard. Editable previews use the bundled offline Excalidraw renderer in headless Chromium on the daemon host. Install its browser once on that host if Chromium is unavailable.

```bash
cd super-draw
npx playwright@1.64.1 install --with-deps chromium-headless-shell
```

The renderer finds browsers in Playwright’s cache or standard system locations. Set `SUPER_DRAW_CHROMIUM_PATH` on the daemon to select an executable explicitly. It communicates over Chromium’s private DevTools pipe and blocks outbound network access. Preview generation leaves the diagram file unchanged. Resource limits reject oversized scenes and images. A vision-capable model and an agent runtime that forwards MCP image blocks are needed to inspect the result. Text-only models can use `read_diagram`.

For Pi’s built-in MCP codemode, forward returned images through its image helper.

```js
const result = await tools.mcp__super_draw__view_diagram({
  path: "docs/flow.excalidraw",
});
for (const block of result.content ?? []) {
  if (block.type === "image") image(block);
  else if (block.type === "text") text(block.text);
}
```

Image interpretation, including handwriting recognition, depends on the model. This plugin does not provide an OCR service.

## Files and collaboration

| Format | Panel | Agent tools |
| --- | --- | --- |
| `.excalidraw` | Create, edit, live merge | List, read, edit, render preview |
| `.excalidraw.svg` | Create, edit, live merge | List and read embedded scene |
| `.excalidraw.png` | Create, edit, live merge | List, read embedded scene, view saved image |

All file access is confined to the agent’s project or the panel’s workspace. Symlinks that escape it are rejected. Per-file locks and atomic renames serialize writes. Concurrent panel saves use content versions and Excalidraw reconciliation. Image exports contain live elements without deletion tombstones, so concurrent image edits can resurrect a deletion. Use JSON for agent-edited diagrams.

The editor is an offline, sandboxed iframe with inlined scripts, CSS, and fonts. It is isolated from the React Native client bundle. CJK text uses system fonts. File changes appear through periodic version checks.

The agent MCP endpoint listens on loopback and uses signed, project-scoped URLs. Its port and secret persist in `$PASEO_HOME/plugin-data/super-draw/mcp.json` with restrictive permissions. If its saved port is unavailable after restart, a new port is selected and existing agents need new tool configuration. Diagram data is sent to the agent’s configured model provider when the agent reads it.

## Development

```bash
cd super-draw
npm ci
npm run build
npm run lint
npm run typecheck
npm test
npm run test:browser
paseo plugin reload super-draw
paseo plugin logs super-draw
```

`server/runtime.gen.ts` is committed so installs with development dependencies and lifecycle scripts disabled can load the editor. Rebuild it after changing the iframe sources. Tests check that generated output matches its sources. `runtime-src/fonts.gen.ts` is an intermediate generated file.

## License

MIT. See [LICENSE](LICENSE). Excalidraw is MIT licensed and bundled in the offline editor.
