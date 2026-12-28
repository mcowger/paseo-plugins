import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { versionOf } from "./files";
import { MAX_IMAGE_BYTES, MAX_PREVIEW_ELEMENTS, readDiagramImage } from "./images";
import { renderScenePng } from "./preview";

vi.mock("./preview", () => ({ renderScenePng: vi.fn() }));

let root: string;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(tmpdir(), "super-draw-image-"));
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.mocked(renderScenePng).mockReset();
  await fs.rm(root, { recursive: true, force: true });
});

const scene = (count: number) =>
  JSON.stringify({ type: "excalidraw", elements: Array.from({ length: count }, () => ({})) });

describe("image reads", () => {
  it("rejects oversized files before reading or base64 encoding their contents", async () => {
    const file = path.join(root, "large.excalidraw.png");
    await fs.writeFile(file, "");
    await fs.truncate(file, MAX_IMAGE_BYTES + 1);
    const read = vi.spyOn(fs, "readFile");
    await expect(readDiagramImage(root, "large.excalidraw.png")).rejects.toThrow("limit 4 MiB");
    expect(read).not.toHaveBeenCalled();
  });

  it("returns a rendered preview of an editable file without modifying it", async () => {
    const file = path.join(root, "a.excalidraw");
    await fs.writeFile(file, scene(1));
    vi.mocked(renderScenePng).mockResolvedValue("cG5n");
    await expect(readDiagramImage(root, "a.excalidraw")).resolves.toEqual({
      content: "cG5n",
      encoding: "base64",
      version: versionOf(scene(1)),
    });
    expect(await fs.readFile(file, "utf8")).toBe(scene(1));
  });

  it("rejects oversized rendered image payloads", async () => {
    await fs.writeFile(path.join(root, "a.excalidraw"), scene(1));
    vi.mocked(renderScenePng).mockResolvedValue(
      Buffer.alloc(MAX_IMAGE_BYTES + 1).toString("base64"),
    );
    await expect(readDiagramImage(root, "a.excalidraw")).rejects.toThrow("larger than 4 MiB");
  });

  it("does not start a browser for invalid or oversized scenes", async () => {
    await fs.writeFile(path.join(root, "bad.excalidraw"), "{}");
    await fs.writeFile(path.join(root, "many.excalidraw"), scene(MAX_PREVIEW_ELEMENTS + 1));
    await expect(readDiagramImage(root, "bad.excalidraw")).rejects.toThrow("not an Excalidraw");
    await expect(readDiagramImage(root, "many.excalidraw")).rejects.toThrow("Too many elements");
    expect(renderScenePng).not.toHaveBeenCalled();
  });
});
