import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Element } from "./scene";
import { tools } from "./tools";

let root: string;
beforeEach(async () => {
  root = mkdtempSync(path.join(tmpdir(), "sd-tools-"));
  await call("create_diagram", { path: "d" });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** Validate and run a tool the way the MCP server does. */
async function call(name: string, args: Record<string, unknown>): Promise<string> {
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) throw new Error(`no tool ${name}`);
  return (await tool.run(tool.schema.parse(args), { root })) as string;
}
const source = () => readFileSync(path.join(root, "d.excalidraw"), "utf8");
const elements = (): Element[] => JSON.parse(source()).elements;

const box = { kind: "rectangle", x: 0, y: 0 };
const addTwo = async () => {
  const result = await call("add_elements", {
    path: "d",
    elements: [
      { ...box, label: "A", roughness: 2, opacity: 50, fontFamily: "cascadia", roundness: "sharp" },
      {
        kind: "path",
        points: [
          [0, 200],
          [50, 250],
        ],
        strokeWidth: 6,
      },
    ],
  });
  return result.split(": ")[1]?.split(", ") ?? [];
};

describe("diagram tools", () => {
  it("applies styles to batched shapes, labels and paths", async () => {
    const [shapeId, pathId] = await addTwo();
    const all = elements();
    expect(all.find((e) => e.id === shapeId)).toMatchObject({
      roughness: 2,
      opacity: 50,
      roundness: null,
    });
    expect(all.find((e) => e.containerId === shapeId)).toMatchObject({
      opacity: 50,
      fontFamily: 3,
    });
    expect(all.find((e) => e.id === pathId)).toMatchObject({ type: "line", strokeWidth: 6 });
  });

  it("groups, duplicates and deletes through group ids", async () => {
    const ids = await addTwo();
    const grouped = await call("group_elements", { path: "d", ids });
    const groupId = /group (\w+):/.exec(grouped)?.[1] ?? "";
    const duplicated = await call("duplicate_elements", { path: "d", ids: [groupId] });
    const copyId = new RegExp(`Groups: ${groupId}=(\\w+)`).exec(duplicated)?.[1] ?? "";
    expect(await call("update", { path: "d", id: copyId, x: 500 })).toContain(copyId);
    await call("delete", { path: "d", ids: [groupId] });
    const live = elements().filter((e) => !e.isDeleted);
    expect(live).toHaveLength(3);
    expect(live.every((e) => e.groupIds?.[0] === copyId)).toBe(true);
    expect(Math.min(...live.filter((e) => !e.containerId).map((e) => e.x))).toBe(500);
  });

  it.each([
    [
      "add_elements",
      {
        elements: [
          box,
          {
            kind: "path",
            points: [
              [1, 1],
              [1, 1],
            ],
          },
        ],
      },
    ],
    ["add_elements", { elements: [box, { ...box, kind: "ellipse", roundness: "round" }] }],
    ["group_elements", { ids: ["A", "missing"] }],
    ["duplicate_elements", { ids: ["A", "missing"] }],
    ["reorder_elements", { ids: ["A", "missing"], operation: "front" }],
    ["delete", { ids: ["A", "missing"] }],
    ["ungroup_elements", { ids: ["A"] }],
    ["update", { id: "A", x: 90, fontSize: 40, roundness: "round", text: "x", label: "New" }],
  ])("leaves the file untouched when %s fails (%#)", async (name, args) => {
    await addTwo();
    const before = source();
    // The last case is made to fail by a bad color, after the other fields were parsed.
    const input = name === "update" ? { ...args, color: "nope" } : args;
    await expect(call(name, { path: "d", ...input })).rejects.toThrow();
    expect(source()).toBe(before);
  });

  it.each([
    { roughness: 3 },
    { strokeWidth: 0 },
    { opacity: 101 },
    { fontFamily: "papyrus" },
    { roundness: "very" },
  ])("rejects the out-of-range style %o", async (style) => {
    await expect(call("add_shape", { path: "d", kind: "rectangle", ...style })).rejects.toThrow();
    expect(elements()).toEqual([]);
  });
});
