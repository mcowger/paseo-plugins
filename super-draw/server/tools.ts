import path from "node:path";
import { z } from "zod";
import { diagramFormat, withDiagramExtension } from "../shared/formats";
import { backgroundColor, strokeColor } from "./colors";
import { createDiagram, listDiagrams, mutateDiagram, readDiagramScene } from "./files";
import { readDiagramImage } from "./images";
import { PathError } from "./paths";
import {
  addPath,
  addShape,
  addText,
  alignElements,
  boundsOf,
  connect,
  deleteElements,
  duplicateElements,
  type Element,
  FONT_FAMILIES,
  type FontFamily,
  findGroup,
  groupElements,
  labelOf,
  liveElements,
  measureText,
  reorderElements,
  type Scene,
  summarize,
  ungroupElements,
  updateElement,
  updateGroup,
} from "./scene";

/** What a tool runs against: the agent's working directory. Paths never leave it. */
export interface ToolContext {
  root: string;
}

export type ToolContent =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: "image/png" };

export interface Tool<Schema extends z.ZodObject = z.ZodObject> {
  name: string;
  description: string;
  schema: Schema;
  run(args: z.output<Schema>, context: ToolContext): Promise<string | ToolContent[]>;
}

function define<Schema extends z.ZodObject>(tool: Tool<Schema>): Tool {
  return tool as unknown as Tool;
}

const diagramPath = z
  .string()
  .min(1)
  .describe(
    'Diagram file, relative to the project, e.g. "docs/architecture.excalidraw" (".excalidraw" is added if missing). Files ending in .excalidraw.svg or .excalidraw.png can be listed and read but only edited by the user in the Paseo panel.',
  );
const colorField = z
  .string()
  .optional()
  .describe(
    'Stroke/text color: a name (red, blue, green, orange, purple, gray, black) or hex like "#1971c2"',
  );
const backgroundField = z
  .string()
  .optional()
  .describe(
    "Fill color: a name (red, blue, green, yellow, orange, purple, gray, transparent) or hex",
  );
const paintStroke = (value: string | undefined) => (value ? strokeColor(value) : undefined);
const paintFill = (value: string | undefined) => (value ? backgroundColor(value) : undefined);

const opacityField = z.number().min(0).max(100).optional().describe("0 (invisible) to 100");
const fontFamilyField = z
  .enum(Object.keys(FONT_FAMILIES) as [FontFamily, ...FontFamily[]])
  .optional()
  .describe('Font of text and labels; default "excalifont" (hand-drawn)');
const strokeStyleFields = {
  roughness: z
    .number()
    .int()
    .min(0)
    .max(2)
    .optional()
    .describe("0 clean, 1 hand-drawn (default), 2 sketchy"),
  strokeWidth: z.number().positive().max(20).optional().describe("Default 2"),
  roundness: z
    .enum(["round", "sharp"])
    .optional()
    .describe("Corners of rectangles and diamonds, or curve of lines and arrows"),
};
const styleFields = { ...strokeStyleFields, opacity: opacityField, fontFamily: fontFamilyField };
const lineStyle = z.enum(["solid", "dashed", "dotted"]).optional();
const arrowhead = z.enum(["arrow", "triangle", "bar", "none"]).optional();
const shapeFields = {
  kind: z.enum(["rectangle", "ellipse", "diamond"]),
  label: z.string().max(500).optional().describe("Text shown inside the shape"),
  width: z.number().positive().max(5000).optional(),
  height: z.number().positive().max(5000).optional(),
  color: colorField,
  background: backgroundField,
  ...styleFields,
};
const textFields = {
  text: z.string().min(1).max(2000),
  fontSize: z.number().min(8).max(100).optional().describe("Default 20"),
  color: colorField,
  opacity: opacityField,
  fontFamily: fontFamilyField,
};
const coordinate = z.number().min(-1_000_000).max(1_000_000);
const pathFields = {
  points: z
    .array(z.array(coordinate).length(2))
    .min(2)
    .max(1000)
    .describe("Absolute [x, y] points in drawing order"),
  closed: z.boolean().optional().describe("Join the last point to the first (allows a fill)"),
  startArrowhead: arrowhead,
  endArrowhead: arrowhead.describe("Any arrowhead makes the path an arrow"),
  strokeStyle: lineStyle,
  color: colorField,
  background: backgroundField,
  ...strokeStyleFields,
  opacity: opacityField,
};
const coordinates = { x: z.number(), y: z.number() };
const batchElement = z.discriminatedUnion("kind", [
  z.strictObject({ ...shapeFields, ...coordinates }),
  z.strictObject({ kind: z.literal("text"), ...textFields, ...coordinates }),
  z.strictObject({ kind: z.literal("path"), ...pathFields }),
]);
const position = {
  x: z.number().optional().describe("Left edge. Omit x and y to place automatically in free space"),
  y: z.number().optional().describe("Top edge"),
};
const refs = z
  .array(z.string().min(1))
  .min(1)
  .max(100)
  .describe("Element ids, group ids or unique labels");

/** Accept relative paths, or absolute paths that are inside the project. */
export function normalizeDiagramPath(root: string, input: string): string {
  let relative = input.trim();
  if (path.isAbsolute(relative)) {
    const inside = path.relative(root, relative);
    if (inside === ".." || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) {
      throw new PathError("Path is outside the project");
    }
    relative = inside;
  }
  return withDiagramExtension(relative);
}

async function edit(
  context: ToolContext,
  rawPath: string,
  change: (scene: Scene) => string,
): Promise<string> {
  const relative = normalizeDiagramPath(context.root, rawPath);
  const { result } = await mutateDiagram(context.root, relative, (scene) => {
    scene.elements = Array.isArray(scene.elements) ? scene.elements : [];
    return change(scene as Scene);
  });
  return result;
}

const describeShape = (scene: Scene, element: Element) => {
  const label = labelOf(scene, element);
  const { left, top } = boundsOf([element]);
  return `${element.id} ${element.type}${label ? ` "${label}"` : ""} at (${Math.round(left)},${Math.round(top)}) ${Math.round(element.width)}x${Math.round(element.height)}`;
};

export const tools: Tool[] = [
  define({
    name: "list_diagrams",
    description:
      "List the Excalidraw diagrams (.excalidraw, .excalidraw.svg, .excalidraw.png files) in the project, newest first.",
    schema: z.object({}),
    async run(_args, context) {
      const { files, truncated } = await listDiagrams(context.root);
      if (files.length === 0) return "No diagrams yet. Use create_diagram.";
      return [
        ...files.map((file) => `${file.path} (${Math.max(1, Math.round(file.size / 1024))} KB)`),
        truncated ? "…more not shown" : "",
      ]
        .filter(Boolean)
        .join("\n");
    },
  }),
  define({
    name: "read_diagram",
    description:
      "Compact structural summary: element ids, labels, positions, sizes, arrows and group ids (innermost first). Does not interpret freehand strokes or handwriting; use view_diagram for visual understanding.",
    schema: z.object({ path: diagramPath }),
    async run({ path: file }, context) {
      const scene = await readDiagramScene(context.root, normalizeDiagramPath(context.root, file));
      return summarize(JSON.parse(scene) as Scene);
    },
  }),
  define({
    name: "view_diagram",
    description:
      "View a diagram as an image: renders a preview of an editable .excalidraw file, or returns a saved .excalidraw.png whiteboard including freehand strokes. Interpretation of handwriting depends on the model and is not guaranteed. Requires a vision-capable model. With Pi built-in MCP/codemode, forward each returned image block with image(block), not text(result). SVG diagrams are summary-only; use read_diagram for those. Does not modify files.",
    schema: z.object({ path: diagramPath }),
    async run({ path: file }, context) {
      const relative = normalizeDiagramPath(context.root, file);
      const image = await readDiagramImage(context.root, relative);
      return [
        {
          type: "text",
          text: `${diagramFormat(relative) === "png" ? "Saved whiteboard" : "Rendered preview of"}: ${relative} (version ${image.version}). Interpret the image; handwriting may be ambiguous. Ask the user rather than guessing unclear details.`,
        },
        { type: "image", data: image.content, mimeType: "image/png" },
      ];
    },
  }),
  define({
    name: "create_diagram",
    description:
      "Create a new empty diagram file. Fails if it already exists. Prefer the plain .excalidraw format: agents can edit it, while .excalidraw.svg / .excalidraw.png can only be edited in the panel.",
    schema: z.object({ path: diagramPath }),
    async run({ path: file }, context) {
      const created = await createDiagram(context.root, normalizeDiagramPath(context.root, file));
      return `Created ${created.path}. Add content with add_elements, add_shape, add_text or build_diagram.`;
    },
  }),
  define({
    name: "add_shape",
    description:
      "Add a rectangle, ellipse or diamond, optionally with a centered text label. Returns its id.",
    schema: z.object({
      path: diagramPath,
      ...shapeFields,
      ...position,
    }),
    async run(args, context) {
      return edit(context, args.path, (scene) => {
        const shape = addShape(scene, {
          ...args,
          color: paintStroke(args.color),
          background: paintFill(args.background),
        });
        return `Added ${describeShape(scene, shape)}`;
      });
    },
  }),
  define({
    name: "add_text",
    description: "Add free-standing text (not inside a shape). Returns its id.",
    schema: z.object({
      path: diagramPath,
      ...textFields,
      ...position,
    }),
    async run(args, context) {
      return edit(context, args.path, (scene) => {
        const text = addText(scene, { ...args, color: paintStroke(args.color) });
        return `Added ${describeShape(scene, text)}`;
      });
    },
  }),
  define({
    name: "add_elements",
    description:
      'Place 1–100 shapes, standalone texts and paths at explicit coordinates in one atomic edit (kind "path" takes absolute points). Returns IDs in input order.',
    schema: z.object({ path: diagramPath, elements: z.array(batchElement).min(1).max(100) }),
    async run(args, context) {
      return edit(context, args.path, (scene) => {
        const ids = args.elements.map((item) => {
          const color = paintStroke(item.color);
          if (item.kind === "text") return addText(scene, { ...item, color }).id;
          const background = paintFill(item.background);
          if (item.kind === "path") return addPath(scene, { ...item, color, background }).id;
          return addShape(scene, { ...item, kind: item.kind, color, background }).id;
        });
        return `Added ${ids.length} elements (IDs in input order): ${ids.join(", ")}`;
      });
    },
  }),
  define({
    name: "add_path",
    description:
      "Draw a line or polyline through absolute points; optionally closed, filled or with arrowheads. Use connect for arrows that stay attached to shapes. Returns its id.",
    schema: z.object({ path: diagramPath, ...pathFields }),
    async run({ path: file, ...args }, context) {
      return edit(context, file, (scene) => {
        const element = addPath(scene, {
          ...args,
          color: paintStroke(args.color),
          background: paintFill(args.background),
        });
        return `Added ${describeShape(scene, element)}`;
      });
    },
  }),
  define({
    name: "connect",
    description:
      "Draw an arrow between two shapes. `from` and `to` are element ids, or an exact label if it is unique. The arrow stays attached when the shapes move.",
    schema: z.object({
      path: diagramPath,
      from: z.string().min(1),
      to: z.string().min(1),
      label: z.string().max(200).optional().describe("Text on the arrow"),
      style: lineStyle,
      arrowhead: arrowhead.describe('Default "arrow" at the end'),
      bidirectional: z.boolean().optional().describe("Also put an arrowhead at the start"),
      color: colorField,
      ...styleFields,
    }),
    async run(args, context) {
      return edit(context, args.path, (scene) => {
        const arrow = connect(scene, { ...args, color: paintStroke(args.color) });
        return `Added arrow ${arrow.id}: ${arrow.startBinding.elementId} -> ${arrow.endBinding.elementId}`;
      });
    },
  }),
  define({
    name: "update",
    description:
      "Change an element or a whole group: label (or text), position, size, colors, style. Only the fields you pass change. For a group id, x/y move the group's top-left corner and label/text/width/height are not allowed. Connected arrows follow their shapes, so move the shapes.",
    schema: z.object({
      path: diagramPath,
      id: z.string().min(1).describe("Element id, group id or unique label"),
      label: z
        .string()
        .max(500)
        .optional()
        .describe("New label for a shape or arrow; for free text use `text`"),
      text: z.string().max(2000).optional().describe("New content of a free text element"),
      ...position,
      width: z.number().positive().max(5000).optional(),
      height: z.number().positive().max(5000).optional(),
      fontSize: z.number().min(8).max(100).optional(),
      color: colorField,
      background: backgroundField,
      ...styleFields,
    }),
    async run(args, context) {
      return edit(context, args.path, (scene) => {
        const input = {
          ...args,
          color: paintStroke(args.color),
          background: paintFill(args.background),
        };
        if (findGroup(scene, args.id)) {
          const members = updateGroup(scene, input);
          return `Updated group ${args.id} (${members.length} elements)`;
        }
        return `Updated ${describeShape(scene, updateElement(scene, input))}`;
      });
    },
  }),
  define({
    name: "delete",
    description:
      "Delete elements or whole groups by id (or unique label). Their labels and any arrows attached to them are deleted too.",
    schema: z.object({ path: diagramPath, ids: refs }),
    async run(args, context) {
      return edit(context, args.path, (scene) => {
        const removed = deleteElements(scene, args.ids);
        return `Deleted ${removed.length} element(s): ${removed.join(", ")}`;
      });
    },
  }),
  define({
    name: "align",
    description:
      "Align shapes to a common edge or center, and optionally space them evenly. A group id moves as one unit. Attached arrows are re-routed.",
    schema: z.object({
      path: diagramPath,
      ids: z.array(z.string().min(1)).min(2).max(100),
      mode: z.enum(["left", "center", "right", "top", "middle", "bottom"]),
      distribute: z
        .enum(["horizontal", "vertical"])
        .optional()
        .describe("Also space the shapes evenly along this axis"),
    }),
    async run(args, context) {
      return edit(context, args.path, (scene) => {
        const moved = alignElements(scene, args.ids, args.mode, args.distribute);
        return `Aligned ${moved.length} element(s) (${args.mode}${args.distribute ? `, distributed ${args.distribute}` : ""})`;
      });
    },
  }),
  define({
    name: "group_elements",
    description:
      "Group elements and/or existing groups (nesting them) into a new group. Returns the group id, which update, delete, align, duplicate_elements and reorder_elements accept.",
    schema: z.object({ path: diagramPath, ids: refs }),
    async run(args, context) {
      return edit(context, args.path, (scene) => {
        const { groupId, elements } = groupElements(scene, args.ids);
        return `Created group ${groupId}: ${elements.map((element) => element.id).join(", ")}`;
      });
    },
  }),
  define({
    name: "ungroup_elements",
    description:
      "Dissolve groups without deleting anything. Pass group ids, or an element id to remove its outermost group. Inner groups stay.",
    schema: z.object({ path: diagramPath, ids: refs }),
    async run(args, context) {
      return edit(
        context,
        args.path,
        (scene) => `Ungrouped ${ungroupElements(scene, args.ids).join(", ")}`,
      );
    },
  }),
  define({
    name: "duplicate_elements",
    description:
      "Copy elements or groups with an offset. Labels, nested groups and arrows between copied elements are preserved. Returns old=new id pairs.",
    schema: z.object({
      path: diagramPath,
      ids: refs,
      offsetX: coordinate.optional().describe("Default 20"),
      offsetY: coordinate.optional().describe("Default 20"),
    }),
    async run(args, context) {
      return edit(context, args.path, (scene) => {
        const offset = { x: args.offsetX ?? 20, y: args.offsetY ?? 20 };
        const copies = duplicateElements(scene, args.ids, offset);
        const pairs = (map: Map<string, string>) =>
          [...map].map(([from, to]) => `${from}=${to}`).join(", ");
        const groups = copies.groupIds.size ? `. Groups: ${pairs(copies.groupIds)}` : "";
        return `Duplicated ${copies.ids.size} element(s): ${pairs(copies.ids)}${groups}`;
      });
    },
  }),
  define({
    name: "reorder_elements",
    description:
      "Change stacking order of elements or groups: bring to front, send to back, or move one layer forward/backward. Labels stay with their containers.",
    schema: z.object({
      path: diagramPath,
      ids: refs,
      operation: z.enum(["front", "back", "forward", "backward"]),
    }),
    async run(args, context) {
      return edit(context, args.path, (scene) => {
        const moved = reorderElements(scene, args.ids, args.operation);
        return `Moved ${moved.length} element(s) ${args.operation}`;
      });
    },
  }),
  define({
    name: "build_diagram",
    description:
      "Add many shapes and arrows in one call, laid out automatically left to right by their connections. Efficient for a whole flowchart or architecture diagram. Refer to nodes by their `key` in edges.",
    schema: z.object({
      path: diagramPath,
      nodes: z
        .array(
          z.object({
            key: z.string().min(1).describe("Short name used in edges"),
            label: z.string().max(500).optional().describe("Defaults to the key"),
            kind: z.enum(["rectangle", "ellipse", "diamond"]).optional(),
            color: colorField,
            background: backgroundField,
            ...styleFields,
          }),
        )
        .min(1)
        .max(60),
      edges: z
        .array(
          z.object({
            from: z.string(),
            to: z.string(),
            label: z.string().max(200).optional(),
            ...styleFields,
          }),
        )
        .max(200)
        .optional(),
    }),
    async run(args, context) {
      return edit(context, args.path, (scene) => {
        const keys = new Set(args.nodes.map((node) => node.key));
        if (keys.size !== args.nodes.length) throw new PathError("Node keys must be unique");
        for (const edge of args.edges ?? []) {
          if (!keys.has(edge.from) || !keys.has(edge.to))
            throw new PathError(`Edge ${edge.from} -> ${edge.to} refers to an unknown node key`);
        }
        // Layered layout: column = longest path from a root, row = order within the column.
        const depth = new Map<string, number>(args.nodes.map((node) => [node.key, 0]));
        for (let pass = 0; pass < args.nodes.length; pass++) {
          let changed = false;
          for (const edge of args.edges ?? []) {
            const next = (depth.get(edge.from) ?? 0) + 1;
            if (next > (depth.get(edge.to) ?? 0) && next < args.nodes.length) {
              depth.set(edge.to, next);
              changed = true;
            }
          }
          if (!changed) break;
        }
        const live = liveElements(scene).filter((element) => element.type !== "arrow");
        const originY = live.length
          ? Math.max(...live.map((element) => element.y + element.height)) + 100
          : 0;
        // Column pitch = widest node in the column + a gap wide enough for the longest edge label
        // leaving it, so labels never cover their arrows.
        const nodeWidth = (node: (typeof args.nodes)[number]) =>
          Math.max(
            160,
            measureText(node.label ?? node.key, 20).width +
              32 * (node.kind === "rectangle" || !node.kind ? 1 : 1.5),
          );
        const columnWidth = new Map<number, number>();
        for (const node of args.nodes) {
          const column = depth.get(node.key) ?? 0;
          columnWidth.set(column, Math.max(columnWidth.get(column) ?? 0, nodeWidth(node)));
        }
        const gapAfter = new Map<number, number>();
        for (const edge of args.edges ?? []) {
          const column = depth.get(edge.from) ?? 0;
          const label = edge.label ? measureText(edge.label, 16).width + 60 : 0;
          gapAfter.set(column, Math.max(gapAfter.get(column) ?? 0, label, 100));
        }
        const columnX = new Map<number, number>();
        let cursor = 0;
        for (const column of [...columnWidth.keys()].sort((a, b) => a - b)) {
          columnX.set(column, cursor);
          cursor += (columnWidth.get(column) ?? 160) + (gapAfter.get(column) ?? 100);
        }
        const rows = new Map<number, number>();
        const ids = new Map<string, string>();
        const lines: string[] = [];
        for (const node of args.nodes) {
          const column = depth.get(node.key) ?? 0;
          const row = rows.get(column) ?? 0;
          rows.set(column, row + 1);
          const shape = addShape(scene, {
            ...node,
            kind: node.kind ?? "rectangle",
            label: node.label ?? node.key,
            x: columnX.get(column) ?? 0,
            y: originY + row * 140,
            color: paintStroke(node.color),
            background: paintFill(node.background),
          });
          ids.set(node.key, shape.id);
          lines.push(`${node.key} = ${shape.id}`);
        }
        for (const edge of args.edges ?? []) {
          const from = ids.get(edge.from) as string;
          connect(scene, { ...edge, from, to: ids.get(edge.to) as string });
        }
        return `Added ${args.nodes.length} shapes and ${(args.edges ?? []).length} arrows. Ids: ${lines.join(", ")}`;
      });
    },
  }),
];
