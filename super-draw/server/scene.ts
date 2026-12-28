import { randomBytes, randomInt } from "node:crypto";

/**
 * Server-side Excalidraw element builder. `convertToExcalidrawElements` cannot run in Node (the
 * package touches `window` on import), so this produces the subset of the format the tools need.
 * Text sizes are approximations; Excalidraw re-measures text when it loads the scene.
 */

export type Point = [number, number];
export interface Binding {
  elementId: string;
  focus?: number;
  gap?: number;
}
export interface BoundElement {
  id: string;
  type: "text" | "arrow";
}
export interface Element {
  // biome-ignore lint/suspicious/noExplicitAny: files carry optional Excalidraw fields that callers read dynamically.
  [key: string]: any;
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  strokeColor?: string;
  backgroundColor?: string;
  strokeStyle?: string;
  strokeWidth?: number;
  roughness?: number;
  opacity?: number;
  roundness?: { type: number } | null;
  groupIds?: string[];
  index?: string | null;
  version?: number;
  isDeleted?: boolean;
  boundElements?: BoundElement[] | null;
  containerId?: string | null;
  text?: string;
  originalText?: string;
  fontSize?: number;
  fontFamily?: number;
  points?: Point[];
  startBinding?: Binding | null;
  endBinding?: Binding | null;
  startArrowhead?: string | null;
  endArrowhead?: string | null;
}
export interface Scene extends Record<string, unknown> {
  elements: Element[];
}

export class SceneError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SceneError";
  }
}

export type ShapeKind = "rectangle" | "ellipse" | "diamond";
export type AlignMode = "left" | "center" | "right" | "top" | "middle" | "bottom";
export type Arrowhead = "arrow" | "triangle" | "bar" | "none";
export type StrokeStyle = "solid" | "dashed" | "dotted";
export type LayerOperation = "front" | "back" | "forward" | "backward";

/** Excalidraw's `fontFamily` ids, by name. */
export const FONT_FAMILIES = {
  excalifont: 5,
  virgil: 1,
  helvetica: 2,
  cascadia: 3,
  nunito: 6,
  "lilita-one": 7,
  "comic-shanns": 8,
  "liberation-sans": 9,
} as const;
export type FontFamily = keyof typeof FONT_FAMILIES;

export interface Style {
  roughness?: number;
  strokeWidth?: number;
  opacity?: number;
  fontFamily?: FontFamily;
  roundness?: "round" | "sharp";
}

const LINE_HEIGHT = 1.25;
const CHAR_WIDTH = 0.6;
const LABEL_PADDING = 16;
const BINDING_GAP = 6;

export function shortId(): string {
  return randomBytes(4).toString("base64url").replace(/[-_]/g, "x").slice(0, 6);
}

export function liveElements(scene: Scene): Element[] {
  return scene.elements.filter((element) => !element.isDeleted);
}

function touch(element: Element): void {
  element.version = (element.version ?? 0) + 1;
  element.versionNonce = randomInt(1, 2 ** 31 - 1);
  element.updated = Date.now();
}

// Fractional indexes (https://github.com/rocicorp/fractional-indexing), append-only subset.
const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
function integerLength(head: string): number {
  return head >= "a" && head <= "z" ? head.charCodeAt(0) - 96 + 1 : 0;
}
function validIndex(index: unknown): index is string {
  if (typeof index !== "string" || index.length < 2) return false;
  const length = integerLength(index.charAt(0));
  if (length === 0 || index.length < length || (index.endsWith("0") && index.length > length))
    return false;
  return [...index.slice(1)].every((char) => DIGITS.includes(char));
}
function indexAfter(last: string | null): string | null {
  if (last === null) return "a0";
  const length = integerLength(last.charAt(0));
  const integer = last.slice(0, length);
  const digits = integer.slice(1).split("");
  let position = digits.length - 1;
  while (position >= 0) {
    const next = DIGITS.indexOf(digits[position] ?? "") + 1;
    if (next < DIGITS.length) {
      digits[position] = DIGITS.charAt(next);
      return integer[0] + digits.join("");
    }
    digits[position] = "0";
    position -= 1;
  }
  // Integer part overflowed: move to the next head with one more digit.
  const head = String.fromCharCode(integer.charCodeAt(0) + 1);
  if (head > "z") return null;
  return head + "0".repeat(integerLength(head) - 1);
}
function nextIndex(scene: Scene): string | null {
  let max: string | null = null;
  for (const element of scene.elements) {
    if (element.index !== undefined && element.index !== null && !validIndex(element.index))
      return null;
    if (typeof element.index === "string" && (max === null || element.index > max))
      max = element.index;
  }
  return indexAfter(max);
}

function baseElement(
  scene: Scene,
  type: string,
  x: number,
  y: number,
  width: number,
  height: number,
): Element {
  return {
    id: shortId(),
    type,
    x,
    y,
    width,
    height,
    angle: 0,
    strokeColor: "#1e1e1e",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 2,
    strokeStyle: "solid",
    roughness: 1,
    opacity: 100,
    groupIds: [],
    frameId: null,
    index: nextIndex(scene),
    roundness: null,
    seed: randomInt(1, 2 ** 31 - 1),
    version: 1,
    versionNonce: randomInt(1, 2 ** 31 - 1),
    isDeleted: false,
    boundElements: null,
    updated: Date.now(),
    link: null,
    locked: false,
  };
}

export function measureText(text: string, fontSize: number): { width: number; height: number } {
  const lines = text.split("\n");
  const longest = Math.max(1, ...lines.map((line) => line.length));
  return {
    width: Math.ceil(longest * fontSize * CHAR_WIDTH),
    height: Math.ceil(lines.length * fontSize * LINE_HEIGHT),
  };
}

function liveById(scene: Scene, id: string | null | undefined): Element | undefined {
  return id ? scene.elements.find((element) => element.id === id && !element.isDeleted) : undefined;
}

function boundTextOf(scene: Scene, element: Element): Element | undefined {
  const reference = element.boundElements?.find((bound) => bound.type === "text");
  return liveById(scene, reference?.id);
}

function addBoundElement(
  element: Element,
  reference: { id: string; type: "text" | "arrow" },
): void {
  element.boundElements = [
    ...(element.boundElements ?? []).filter((bound) => bound.id !== reference.id),
    reference,
  ];
}

function makeText(
  scene: Scene,
  text: string,
  x: number,
  y: number,
  options: { fontSize?: number; color?: string; containerId?: string | null; centered?: boolean },
): Element {
  const fontSize = options.fontSize ?? 20;
  const size = measureText(text, fontSize);
  const element = baseElement(scene, "text", x, y, size.width, size.height);
  Object.assign(element, {
    strokeColor: options.color ?? "#1e1e1e",
    text,
    originalText: text,
    fontSize,
    fontFamily: FONT_FAMILIES.excalifont,
    textAlign: options.centered ? "center" : "left",
    verticalAlign: options.containerId ? "middle" : "top",
    containerId: options.containerId ?? null,
    autoResize: true,
    lineHeight: LINE_HEIGHT,
  });
  return element;
}

/** Centre a bound text element on its container (shape centre, or arrow midpoint). */
function placeBoundText(text: Element, container: Element): void {
  const first = container.points?.[0];
  const last = container.points?.at(-1);
  if (container.type === "arrow" && first && last) {
    text.x = container.x + (first[0] + last[0]) / 2 - text.width / 2;
    text.y = container.y + (first[1] + last[1]) / 2 - text.height / 2;
  } else {
    text.x = container.x + (container.width - text.width) / 2;
    text.y = container.y + (container.height - text.height) / 2;
  }
}

export interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Axis-aligned extent. Lines and arrows have their origin at the first point, not the corner. */
export function boundsOf(elements: readonly Element[]): Bounds {
  const bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  const include = (x: number, y: number) => {
    bounds.left = Math.min(bounds.left, x);
    bounds.top = Math.min(bounds.top, y);
    bounds.right = Math.max(bounds.right, x);
    bounds.bottom = Math.max(bounds.bottom, y);
  };
  for (const element of elements) {
    if (element.points?.length) {
      for (const [x, y] of element.points) include(element.x + x, element.y + y);
    } else {
      include(element.x, element.y);
      include(element.x + element.width, element.y + element.height);
    }
  }
  return bounds;
}

/** An arrow whose geometry is derived from the two elements it connects. */
const isRouted = (element: Element) =>
  element.type === "arrow" && Boolean(element.startBinding && element.endBinding);
const isBoundText = (element: Element) => element.type === "text" && Boolean(element.containerId);

/** Apply style to an element and its label; returns the keys neither of them can carry. */
function applyStyle(element: Element, label: Element | undefined, style: Style): (keyof Style)[] {
  const unsupported: (keyof Style)[] = [];
  const isText = element.type === "text";
  const text = isText ? element : label;
  if (style.opacity !== undefined) {
    element.opacity = style.opacity;
    if (label) label.opacity = style.opacity;
  }
  if (style.strokeWidth !== undefined) {
    if (isText) unsupported.push("strokeWidth");
    else element.strokeWidth = style.strokeWidth;
  }
  if (style.roughness !== undefined) {
    if (isText) unsupported.push("roughness");
    else element.roughness = style.roughness;
  }
  if (style.roundness !== undefined) {
    if (["rectangle", "diamond", "line", "arrow"].includes(element.type)) {
      const type = element.type === "rectangle" ? 3 : 2;
      element.roundness = style.roundness === "round" ? { type } : null;
    } else unsupported.push("roundness");
  }
  if (style.fontFamily !== undefined) {
    if (text) text.fontFamily = FONT_FAMILIES[style.fontFamily];
    else unsupported.push("fontFamily");
  }
  return unsupported;
}

function requireSupported(element: Element, unsupported: (keyof Style)[]): void {
  if (unsupported.length) {
    throw new SceneError(`${unsupported.join(", ")} cannot be set on this ${element.type}`);
  }
}

export interface Placement {
  x?: number;
  y?: number;
}

/** Grid slot to the right of / below existing content so unplaced shapes do not stack. */
function autoPlace(scene: Scene, width: number, height: number): { x: number; y: number } {
  const shapes = liveElements(scene).filter((element) => !isBoundText(element));
  if (shapes.length === 0) return { x: 0, y: 0 };
  const columns = 4;
  const gapX = 80;
  const gapY = 80;
  const { left: minX, top: minY, right: maxX, bottom: maxY } = boundsOf(shapes);
  const count = shapes.filter((element) => element.type !== "arrow").length;
  const cellWidth = 160 + gapX;
  const cellHeight = 100 + gapY;
  const column = count % columns;
  const row = Math.floor(count / columns);
  const x = minX + column * cellWidth;
  const y = minY + row * cellHeight;
  // If the grid slot collides with existing content, fall back to below everything.
  const collides = shapes.some((element) => {
    const box = boundsOf([element]);
    return x < box.right && x + width > box.left && y < box.bottom && y + height > box.top;
  });
  return collides ? { x: minX, y: maxY + gapY } : { x: Math.min(x, Math.max(minX, maxX)), y };
}

export interface ShapeInput extends Placement, Style {
  kind: ShapeKind;
  label?: string;
  width?: number;
  height?: number;
  color?: string;
  background?: string;
  fontSize?: number;
}

export function addShape(scene: Scene, input: ShapeInput): Element {
  const fontSize = input.fontSize ?? 20;
  const labelSize = input.label ? measureText(input.label, fontSize) : null;
  // Diamonds and ellipses have less usable inner room than their bounding box.
  const factor = input.kind === "rectangle" ? 1 : 1.5;
  const minWidth = labelSize ? Math.ceil((labelSize.width + LABEL_PADDING * 2) * factor) : 0;
  const minHeight = labelSize ? Math.ceil((labelSize.height + LABEL_PADDING * 2) * factor) : 0;
  const width = Math.max(input.width ?? 160, minWidth);
  const height = Math.max(input.height ?? 80, minHeight);
  const position =
    input.x !== undefined && input.y !== undefined
      ? { x: input.x, y: input.y }
      : autoPlace(scene, width, height);
  const shape = baseElement(
    scene,
    input.kind,
    input.x ?? position.x,
    input.y ?? position.y,
    width,
    height,
  );
  shape.roundness =
    input.kind === "rectangle" ? { type: 3 } : input.kind === "diamond" ? { type: 2 } : null;
  if (input.color) shape.strokeColor = input.color;
  if (input.background) shape.backgroundColor = input.background;
  scene.elements.push(shape);
  let label: Element | undefined;
  if (input.label) {
    label = makeText(scene, input.label, 0, 0, {
      fontSize,
      color: input.color,
      containerId: shape.id,
      centered: true,
    });
    placeBoundText(label, shape);
    addBoundElement(shape, { id: label.id, type: "text" });
    scene.elements.push(label);
  }
  requireSupported(shape, applyStyle(shape, label, input));
  return shape;
}

export function addText(
  scene: Scene,
  input: Placement & Style & { text: string; fontSize?: number; color?: string },
): Element {
  const size = measureText(input.text, input.fontSize ?? 20);
  const position =
    input.x !== undefined && input.y !== undefined
      ? { x: input.x, y: input.y }
      : autoPlace(scene, size.width, size.height);
  const text = makeText(scene, input.text, input.x ?? position.x, input.y ?? position.y, input);
  requireSupported(text, applyStyle(text, undefined, input));
  scene.elements.push(text);
  return text;
}

export interface PathInput extends Style {
  /** Absolute `[x, y]` coordinates, in drawing order. */
  points: readonly (readonly number[])[];
  closed?: boolean;
  startArrowhead?: Arrowhead;
  endArrowhead?: Arrowhead;
  strokeStyle?: StrokeStyle;
  color?: string;
  background?: string;
}

/** A straight polyline; it becomes a free (unbound) arrow when it has an arrowhead. */
export function addPath(scene: Scene, input: PathInput): Element {
  const absolute = input.points.map((point): Point => {
    const [x, y] = point;
    if (point.length !== 2 || !Number.isFinite(x) || !Number.isFinite(y)) {
      throw new SceneError("Every path point must be a pair of finite numbers [x, y]");
    }
    return [x as number, y as number];
  });
  const distinct = new Set(absolute.map(([x, y]) => `${x},${y}`)).size;
  if (distinct < (input.closed ? 3 : 2)) {
    throw new SceneError(
      input.closed
        ? "A closed path needs three distinct points"
        : "A path needs two distinct points",
    );
  }
  const [originX, originY] = absolute[0] as Point;
  const points = absolute.map(([x, y]): Point => [x - originX, y - originY]);
  const end = points.at(-1) as Point;
  if (input.closed && (end[0] !== 0 || end[1] !== 0)) points.push([0, 0]);
  const head = (value: Arrowhead | undefined) => (value && value !== "none" ? value : null);
  const startArrowhead = head(input.startArrowhead);
  const endArrowhead = head(input.endArrowhead);
  const type = startArrowhead || endArrowhead ? "arrow" : "line";
  const element = baseElement(scene, type, originX, originY, 0, 0);
  Object.assign(element, {
    points,
    lastCommittedPoint: null,
    startBinding: null,
    endBinding: null,
    startArrowhead,
    endArrowhead,
    strokeStyle: input.strokeStyle ?? "solid",
    ...(type === "arrow" ? { elbowed: false } : {}),
  });
  const bounds = boundsOf([element]);
  element.width = bounds.right - bounds.left;
  element.height = bounds.bottom - bounds.top;
  if (input.color) element.strokeColor = input.color;
  if (input.background) element.backgroundColor = input.background;
  requireSupported(element, applyStyle(element, undefined, input));
  scene.elements.push(element);
  return element;
}

/** Resolve an element by id, or by exact (case-insensitive) label/text when unambiguous. */
export function resolveRef(scene: Scene, ref: string): Element {
  const live = liveElements(scene);
  const byId = live.find((element) => element.id === ref);
  if (byId) return byId;
  const wanted = ref.trim().toLowerCase();
  const matches = live.filter(
    (element) =>
      element.type !== "text" && labelOf(scene, element)?.trim().toLowerCase() === wanted,
  );
  const [match] = matches;
  if (match && matches.length === 1) return match;
  if (matches.length > 1)
    throw new SceneError(
      `"${ref}" matches ${matches.length} elements (${matches.map((m) => m.id).join(", ")}); use an id`,
    );
  const texts = live.filter(
    (element) =>
      element.type === "text" &&
      !element.containerId &&
      element.text?.trim().toLowerCase() === wanted,
  );
  const [freeText] = texts;
  if (freeText && texts.length === 1) return freeText;
  throw new SceneError(`No element with id or label "${ref}". Use read_diagram to list ids.`);
}

export function labelOf(scene: Scene, element: Element): string | null {
  if (element.type === "text") return element.text ?? null;
  return boundTextOf(scene, element)?.text ?? null;
}

function groupMembers(scene: Scene, groupId: string): Element[] {
  return liveElements(scene).filter((element) => element.groupIds?.includes(groupId));
}

/** The members of `ref` when it names a group rather than an element. */
export function findGroup(scene: Scene, ref: string): Element[] | null {
  if (liveById(scene, ref)) return null;
  const members = groupMembers(scene, ref);
  return members.length ? members : null;
}

/** An element id, group id or unique label, as the elements it stands for. */
function resolveMembers(scene: Scene, ref: string): Element[] {
  return findGroup(scene, ref) ?? [resolveRef(scene, ref)];
}

/** Bound text and its container are inseparable: include whichever half is missing. */
function withBound(scene: Scene, elements: readonly Element[]): Set<Element> {
  const result = new Set<Element>();
  for (const element of elements) {
    const owner = liveById(scene, element.containerId) ?? element;
    result.add(owner);
    const text = boundTextOf(scene, owner);
    if (text) result.add(text);
    result.add(element);
  }
  return result;
}

const select = (scene: Scene, refs: readonly string[]) =>
  withBound(
    scene,
    refs.flatMap((ref) => resolveMembers(scene, ref)),
  );

/** Point where the ray from the shape's centre towards (tx, ty) leaves the shape. */
function boundaryPoint(shape: Element, tx: number, ty: number, gap: number): Point {
  const cx = shape.x + shape.width / 2;
  const cy = shape.y + shape.height / 2;
  let dx = tx - cx;
  const dy = ty - cy;
  if (dx === 0 && dy === 0) dx = 1;
  const halfWidth = shape.width / 2 + gap;
  const halfHeight = shape.height / 2 + gap;
  let scale: number;
  if (shape.type === "ellipse")
    scale = 1 / Math.sqrt((dx / halfWidth) ** 2 + (dy / halfHeight) ** 2);
  else if (shape.type === "diamond")
    scale = 1 / (Math.abs(dx) / halfWidth + Math.abs(dy) / halfHeight);
  else
    scale = Math.min(
      dx !== 0 ? halfWidth / Math.abs(dx) : Infinity,
      dy !== 0 ? halfHeight / Math.abs(dy) : Infinity,
    );
  return [cx + dx * scale, cy + dy * scale];
}

function isBindable(element: Element): boolean {
  return (
    element.type === "rectangle" ||
    element.type === "ellipse" ||
    element.type === "diamond" ||
    (element.type === "text" && !element.containerId)
  );
}

/** Recompute an arrow's geometry from the two shapes it is bound to. */
function routeArrow(scene: Scene, arrow: Element): void {
  const start = liveById(scene, arrow.startBinding?.elementId);
  const end = liveById(scene, arrow.endBinding?.elementId);
  if (!start || !end) return;
  const startCenter: Point = [start.x + start.width / 2, start.y + start.height / 2];
  const endCenter: Point = [end.x + end.width / 2, end.y + end.height / 2];
  const from = boundaryPoint(start, endCenter[0], endCenter[1], BINDING_GAP);
  const to = boundaryPoint(end, startCenter[0], startCenter[1], BINDING_GAP);
  arrow.x = from[0];
  arrow.y = from[1];
  arrow.points = [
    [0, 0],
    [to[0] - from[0], to[1] - from[1]],
  ];
  arrow.width = Math.abs(to[0] - from[0]);
  arrow.height = Math.abs(to[1] - from[1]);
  touch(arrow);
  const text = boundTextOf(scene, arrow);
  if (text) {
    placeBoundText(text, arrow);
    touch(text);
  }
}

export interface ConnectInput extends Style {
  from: string;
  to: string;
  label?: string;
  color?: string;
  style?: StrokeStyle;
  arrowhead?: Arrowhead;
  bidirectional?: boolean;
}

export function connect(
  scene: Scene,
  input: ConnectInput,
): Element & { startBinding: Binding; endBinding: Binding } {
  const start = resolveRef(scene, input.from);
  const end = resolveRef(scene, input.to);
  if (!isBindable(start) || !isBindable(end))
    throw new SceneError("Arrows can only connect shapes or free text, not other arrows");
  if (start.id === end.id) throw new SceneError("Cannot connect an element to itself");
  const arrow = Object.assign(baseElement(scene, "arrow", 0, 0, 0, 0), {
    startBinding: { elementId: start.id, focus: 0, gap: BINDING_GAP },
    endBinding: { elementId: end.id, focus: 0, gap: BINDING_GAP },
  });
  const head = input.arrowhead === "none" ? null : (input.arrowhead ?? "arrow");
  Object.assign(arrow, {
    roundness: { type: 2 },
    points: [
      [0, 0],
      [1, 1],
    ],
    lastCommittedPoint: null,
    startArrowhead: input.bidirectional ? head : null,
    endArrowhead: head,
    elbowed: false,
    strokeStyle: input.style ?? "solid",
  });
  if (input.color) arrow.strokeColor = input.color;
  scene.elements.push(arrow);
  addBoundElement(start, { id: arrow.id, type: "arrow" });
  addBoundElement(end, { id: arrow.id, type: "arrow" });
  touch(start);
  touch(end);
  let label: Element | undefined;
  if (input.label) {
    label = makeText(scene, input.label, 0, 0, {
      fontSize: 16,
      color: input.color,
      containerId: arrow.id,
      centered: true,
    });
    addBoundElement(arrow, { id: label.id, type: "text" });
    scene.elements.push(label);
  }
  requireSupported(arrow, applyStyle(arrow, label, input));
  routeArrow(scene, arrow);
  return arrow;
}

export interface UpdateInput extends Style {
  id: string;
  label?: string;
  text?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  color?: string;
  background?: string;
  fontSize?: number;
}

/** Re-flow arrows and bound text after shapes moved or resized. */
function reflow(scene: Scene, moved: readonly Element[]): void {
  const ids = new Set(moved.map((element) => element.id));
  for (const element of moved) {
    const text = boundTextOf(scene, element);
    if (text) {
      placeBoundText(text, element);
      touch(text);
    }
  }
  for (const arrow of scene.elements) {
    if (arrow.type !== "arrow" || arrow.isDeleted) continue;
    const { startBinding, endBinding } = arrow;
    if (
      (startBinding && ids.has(startBinding.elementId)) ||
      (endBinding && ids.has(endBinding.elementId))
    ) {
      routeArrow(scene, arrow);
    }
  }
}

/** Elements that can be repositioned directly; labels and connected arrows follow instead. */
const movable = (elements: Iterable<Element>) =>
  [...elements].filter((element) => !isRouted(element) && !isBoundText(element));

function translate(scene: Scene, elements: readonly Element[], dx: number, dy: number): void {
  for (const element of elements) {
    element.x += dx;
    element.y += dy;
    touch(element);
  }
  reflow(scene, elements);
}

function resizeText(text: Element, content: string, fontSize: number): void {
  Object.assign(text, {
    text: content,
    originalText: content,
    fontSize,
    ...measureText(content, fontSize),
  });
}

/** Grow a shape until its label fits. */
function fitLabel(shape: Element, label: Element): void {
  if (shape.type === "arrow" || !label.text) return;
  const factor = shape.type === "rectangle" ? 1 : 1.5;
  shape.width = Math.max(shape.width, Math.ceil((label.width + LABEL_PADDING * 2) * factor));
  shape.height = Math.max(shape.height, Math.ceil((label.height + LABEL_PADDING * 2) * factor));
}

function paint(element: Element, label: Element | undefined, input: UpdateInput): void {
  if (input.color) {
    element.strokeColor = input.color;
    if (label) label.strokeColor = input.color;
  }
  if (input.background && element.type !== "text") element.backgroundColor = input.background;
}

export function updateElement(scene: Scene, input: UpdateInput): Element {
  const element = resolveRef(scene, input.id);
  const container = liveById(scene, element.containerId);
  const moves = input.x !== undefined || input.y !== undefined;
  const resizes = input.width !== undefined || input.height !== undefined;
  if (isRouted(element) && (moves || resizes)) {
    throw new SceneError("Arrows follow the shapes they connect; move the shapes instead");
  }
  if (container && moves) {
    throw new SceneError(`A label follows its container; move ${container.id} instead`);
  }
  if (element.points && resizes) {
    throw new SceneError("Lines and arrows cannot be resized; draw a new path instead");
  }

  let label = element.type === "text" ? undefined : boundTextOf(scene, element);
  if (element.type === "text") {
    const content = input.text ?? input.label;
    if (content !== undefined || input.fontSize !== undefined) {
      resizeText(element, content ?? element.text ?? "", input.fontSize ?? element.fontSize ?? 20);
    }
  } else {
    if (input.label && !label) {
      label = makeText(scene, input.label, 0, 0, {
        fontSize: input.fontSize ?? (element.type === "arrow" ? 16 : 20),
        color: element.strokeColor,
        containerId: element.id,
        centered: true,
      });
      label.groupIds = [...(element.groupIds ?? [])];
      label.opacity = element.opacity;
      addBoundElement(element, { id: label.id, type: "text" });
      scene.elements.push(label);
    }
    if (label && (input.label !== undefined || input.fontSize !== undefined)) {
      resizeText(label, input.label ?? label.text ?? "", input.fontSize ?? label.fontSize ?? 20);
      fitLabel(element, label);
    }
    if (input.width !== undefined) element.width = input.width;
    if (input.height !== undefined) element.height = input.height;
  }
  paint(element, label, input);
  requireSupported(element, applyStyle(element, label, input));
  if (moves) {
    const bounds = boundsOf([element]);
    element.x += (input.x ?? bounds.left) - bounds.left;
    element.y += (input.y ?? bounds.top) - bounds.top;
  }
  touch(element);
  if (label) touch(label);
  if (container) {
    fitLabel(container, element);
    placeBoundText(element, container);
    touch(container);
    reflow(scene, [container]);
  } else {
    reflow(scene, [element]);
  }
  return element;
}

/** Apply one change to every member of a group; x/y position the group's top-left corner. */
export function updateGroup(scene: Scene, input: UpdateInput): Element[] {
  const members = findGroup(scene, input.id);
  if (!members) throw new SceneError(`No group with id "${input.id}"`);
  if (
    input.label !== undefined ||
    input.text !== undefined ||
    input.width !== undefined ||
    input.height !== undefined
  ) {
    throw new SceneError("A group cannot take label, text, width or height; update one element");
  }
  const selected = withBound(scene, members);
  // A style key only fails when no member of the group can carry it.
  const rejected = new Map<keyof Style, number>();
  let owners = 0;
  for (const element of selected) {
    if (isBoundText(element)) continue;
    owners += 1;
    const label = boundTextOf(scene, element);
    const text = element.type === "text" ? element : label;
    if (text && input.fontSize !== undefined) {
      resizeText(text, text.text ?? "", input.fontSize);
      if (label) fitLabel(element, label);
    }
    paint(element, label, input);
    for (const key of applyStyle(element, label, input)) {
      rejected.set(key, (rejected.get(key) ?? 0) + 1);
    }
    touch(element);
    if (label) touch(label);
  }
  const unusable = [...rejected].filter(([, count]) => count === owners).map(([key]) => key);
  if (unusable.length) {
    throw new SceneError(`${unusable.join(", ")} cannot be set on any element of this group`);
  }
  const targets = movable(selected);
  if (input.x !== undefined || input.y !== undefined) {
    if (!targets.length) {
      throw new SceneError("Arrows follow the shapes they connect; move the shapes instead");
    }
    const bounds = boundsOf(targets);
    translate(
      scene,
      targets,
      (input.x ?? bounds.left) - bounds.left,
      (input.y ?? bounds.top) - bounds.top,
    );
  } else {
    reflow(scene, targets);
  }
  return members;
}

/** Nest the referenced elements and groups inside a new group. */
export function groupElements(
  scene: Scene,
  refs: readonly string[],
): { groupId: string; elements: Element[] } {
  const selected = select(scene, refs);
  const owners = [...selected].filter((element) => !isBoundText(element));
  if (owners.length < 2) throw new SceneError("Grouping needs at least two elements");
  const enclosing = new Set<string>();
  for (const id of new Set(owners.flatMap((element) => element.groupIds ?? []))) {
    const contained = groupMembers(scene, id).every((member) => selected.has(member));
    const contains = owners.every((element) => element.groupIds?.includes(id));
    if (contained && contains) throw new SceneError(`These elements are already group ${id}`);
    if (!contained && !contains) {
      throw new SceneError(
        `Selection only partly overlaps group ${id}; include the whole group or stay inside it`,
      );
    }
    if (contains) enclosing.add(id);
  }
  const groupId = shortId();
  for (const element of owners) {
    // Excalidraw orders groupIds from innermost to outermost.
    const groupIds = [...(element.groupIds ?? [])];
    const outer = groupIds.findIndex((id) => enclosing.has(id));
    groupIds.splice(outer < 0 ? groupIds.length : outer, 0, groupId);
    element.groupIds = groupIds;
    touch(element);
    const label = boundTextOf(scene, element);
    if (label) {
      label.groupIds = [...groupIds];
      touch(label);
    }
  }
  return { groupId, elements: owners };
}

/** Dissolve groups by group id, or the outermost group of a referenced element. */
export function ungroupElements(scene: Scene, refs: readonly string[]): string[] {
  const groupIds = new Set(
    refs.map((ref) => {
      if (findGroup(scene, ref)) return ref;
      const outermost = resolveRef(scene, ref).groupIds?.at(-1);
      if (!outermost) throw new SceneError(`"${ref}" is not in a group`);
      return outermost;
    }),
  );
  for (const element of liveElements(scene)) {
    if (!element.groupIds?.some((id) => groupIds.has(id))) continue;
    element.groupIds = element.groupIds.filter((id) => !groupIds.has(id));
    touch(element);
  }
  return [...groupIds];
}

/**
 * Copy elements and groups. Labels come along, arrows connecting two copied elements are copied
 * too, and bindings or groups that are only partly copied are dropped from the copies.
 */
export function duplicateElements(
  scene: Scene,
  refs: readonly string[],
  offset: { x: number; y: number },
): { ids: Map<string, string>; groupIds: Map<string, string> } {
  const selected = select(scene, refs);
  const arrows = liveElements(scene).filter(
    ({ type, startBinding, endBinding }) =>
      type === "arrow" &&
      [startBinding, endBinding].every((binding) => {
        const target = liveById(scene, binding?.elementId);
        return target !== undefined && selected.has(target);
      }),
  );
  for (const element of withBound(scene, arrows)) selected.add(element);
  const sources = scene.elements.filter((element) => selected.has(element));
  const ids = new Map(sources.map((element) => [element.id, shortId()]));
  const groupIds = new Map<string, string>();
  for (const id of new Set(sources.flatMap((element) => element.groupIds ?? []))) {
    if (groupMembers(scene, id).every((member) => selected.has(member))) {
      groupIds.set(id, shortId());
    }
  }
  const rebind = (binding: Binding | null | undefined): Binding | null => {
    const elementId = binding && ids.get(binding.elementId);
    return binding && elementId ? { ...binding, elementId } : null;
  };
  for (const source of sources) {
    const copy = structuredClone(source);
    copy.id = ids.get(source.id) as string;
    copy.x += offset.x;
    copy.y += offset.y;
    copy.index = nextIndex(scene);
    copy.seed = randomInt(1, 2 ** 31 - 1);
    copy.version = 0;
    touch(copy);
    copy.groupIds = (copy.groupIds ?? []).flatMap((id) => groupIds.get(id) ?? []);
    if (copy.containerId) copy.containerId = ids.get(copy.containerId) ?? null;
    if (copy.boundElements) {
      copy.boundElements = copy.boundElements.flatMap((bound) => {
        const id = ids.get(bound.id);
        return id ? [{ ...bound, id }] : [];
      });
    }
    if ("startBinding" in copy) copy.startBinding = rebind(copy.startBinding);
    if ("endBinding" in copy) copy.endBinding = rebind(copy.endBinding);
    scene.elements.push(copy);
  }
  return { ids, groupIds };
}

interface Layer {
  elements: Element[];
  selected: boolean;
}

/** Move each selected layer past the next visible one (a whole foreign group counts as one). */
function raise(layers: Layer[], selectedGroups: Set<string>): void {
  const groupOf = (layer: Layer) =>
    layer.elements[0]?.groupIds?.findLast((id) => !selectedGroups.has(id));
  for (let index = layers.length - 2; index >= 0; index--) {
    const layer = layers[index];
    if (!layer?.selected) continue;
    let target = index + 1;
    let next = layers[target];
    while (next && !next.selected && next.elements[0]?.isDeleted) next = layers[++target];
    if (!next || next.selected) continue;
    const group = groupOf(next);
    while (group) {
      const following = layers[target + 1];
      if (!following || following.selected || groupOf(following) !== group) break;
      target += 1;
    }
    layers.splice(index, 1);
    layers.splice(target, 0, layer);
  }
}

/** Change stacking order, keeping labels directly above their containers. */
export function reorderElements(
  scene: Scene,
  refs: readonly string[],
  operation: LayerOperation,
): Element[] {
  const selected = select(scene, refs);
  const byOwner = new Map<string, Layer>();
  const labels: Element[] = [];
  let ordered: Layer[] = [];
  for (const element of scene.elements) {
    if (isBoundText(element) && liveById(scene, element.containerId)) {
      labels.push(element);
      continue;
    }
    const layer = { elements: [element], selected: selected.has(element) };
    byOwner.set(element.id, layer);
    ordered.push(layer);
  }
  for (const label of labels) byOwner.get(label.containerId as string)?.elements.push(label);
  const chosen = ordered.filter((layer) => layer.selected);
  const others = ordered.filter((layer) => !layer.selected);
  if (operation === "front") ordered = [...others, ...chosen];
  else if (operation === "back") ordered = [...chosen, ...others];
  else {
    const selectedGroups = new Set(
      chosen.flatMap((layer) => layer.elements.flatMap((element) => element.groupIds ?? [])),
    );
    if (operation === "backward") ordered.reverse();
    raise(ordered, selectedGroups);
    if (operation === "backward") ordered.reverse();
  }
  scene.elements = ordered.flatMap((layer) => layer.elements);
  // Excalidraw orders by fractional index, so renumber whatever no longer matches.
  let last: string | null = null;
  for (const element of scene.elements) {
    const index = indexAfter(last);
    if (element.index !== index) {
      element.index = index;
      touch(element);
    }
    last = index;
  }
  return [...selected];
}

export function deleteElements(scene: Scene, refs: string[]): string[] {
  const targets = refs.flatMap((ref) => resolveMembers(scene, ref));
  const removed = new Set<string>();
  function remove(element: Element): void {
    if (removed.has(element.id)) return;
    removed.add(element.id);
    element.isDeleted = true;
    touch(element);
    // Bound text goes with its container; arrows bound to a deleted shape go too.
    for (const bound of element.boundElements ?? []) {
      const dependent = liveById(scene, bound.id);
      if (dependent) remove(dependent);
    }
    const owners = [
      element.containerId,
      element.startBinding?.elementId,
      element.endBinding?.elementId,
    ];
    for (const id of owners) {
      const owner = liveById(scene, id);
      if (!owner) continue;
      owner.boundElements = (owner.boundElements ?? []).filter((bound) => bound.id !== element.id);
      touch(owner);
    }
  }
  for (const target of targets) remove(target);
  return [...removed];
}

/** Align and optionally distribute; a group ref moves as one rigid unit. */
export function alignElements(
  scene: Scene,
  refs: string[],
  mode: AlignMode,
  distribute?: "horizontal" | "vertical",
): Element[] {
  const claimed = new Set<Element>();
  const units = refs.flatMap((ref) => {
    const elements = movable(withBound(scene, resolveMembers(scene, ref)));
    if (!elements.length) return [];
    for (const element of elements) {
      if (claimed.has(element)) throw new SceneError(`"${ref}" overlaps another aligned item`);
      claimed.add(element);
    }
    const { left, top, right, bottom } = boundsOf(elements);
    const origin = { x: left, y: top };
    return [{ elements, origin, x: left, y: top, width: right - left, height: bottom - top }];
  });
  if (units.length < 2) throw new SceneError("Align needs at least two non-arrow elements");
  const left = Math.min(...units.map((u) => u.x));
  const right = Math.max(...units.map((u) => u.x + u.width));
  const top = Math.min(...units.map((u) => u.y));
  const bottom = Math.max(...units.map((u) => u.y + u.height));
  for (const unit of units) {
    if (mode === "left") unit.x = left;
    else if (mode === "right") unit.x = right - unit.width;
    else if (mode === "center") unit.x = (left + right) / 2 - unit.width / 2;
    else if (mode === "top") unit.y = top;
    else if (mode === "bottom") unit.y = bottom - unit.height;
    else unit.y = (top + bottom) / 2 - unit.height / 2;
  }
  if (distribute) {
    const axis = distribute === "horizontal" ? "x" : "y";
    const size = distribute === "horizontal" ? "width" : "height";
    const sorted = [...units].sort((a, b) => a[axis] - b[axis]);
    const start = Math.min(...sorted.map((u) => u[axis]));
    const last = sorted.at(-1) as (typeof units)[number];
    const total = sorted.reduce((sum, u) => sum + u[size], 0);
    const gap = (last[axis] + last[size] - start - total) / (sorted.length - 1);
    let cursor = start;
    for (const unit of sorted) {
      unit[axis] = cursor;
      cursor += unit[size] + gap;
    }
  }
  for (const unit of units) {
    translate(scene, unit.elements, unit.x - unit.origin.x, unit.y - unit.origin.y);
  }
  return units.flatMap((unit) => unit.elements);
}

const round = (value: number) => Math.round(value);

const groupSuffix = (element: Element) =>
  element.groupIds?.length ? ` groups=${element.groupIds.join("<")}` : "";

/** Compact text summary for small models: one line per element, ids first. */
export function summarize(scene: Scene): string {
  const live = liveElements(scene);
  const shapes = live.filter((e) => e.type !== "arrow" && !isBoundText(e));
  const arrows = live.filter((e) => e.type === "arrow");
  if (live.length === 0) return "Empty diagram. Use add_elements or add_shape / add_text to start.";
  const lines: string[] = [`${shapes.length} shapes/texts, ${arrows.length} arrows`];
  for (const element of shapes) {
    const label = labelOf(scene, element);
    const color =
      element.backgroundColor && element.backgroundColor !== "transparent"
        ? ` bg=${element.backgroundColor}`
        : "";
    const { left, top } = boundsOf([element]);
    lines.push(
      `${element.id} ${element.type}${label ? ` "${label.replace(/\n/g, "\\n")}"` : ""} at (${round(left)},${round(top)}) ${round(element.width)}x${round(element.height)}${color}${groupSuffix(element)}`,
    );
  }
  const endpoint = (binding: Binding | null | undefined) => {
    if (!binding) return "free";
    const target = scene.elements.find((e) => e.id === binding.elementId);
    return `${binding.elementId}(${target ? (labelOf(scene, target) ?? target.id) : "?"})`;
  };
  for (const arrow of arrows) {
    const label = labelOf(scene, arrow);
    lines.push(
      `${arrow.id} arrow ${endpoint(arrow.startBinding)} -> ${endpoint(arrow.endBinding)}${label ? ` "${label}"` : ""}${groupSuffix(arrow)}`,
    );
  }
  const box = live.filter((e) => e.type !== "arrow");
  if (box.length) {
    const bounds = boundsOf(box);
    lines.push(
      `bounds: x ${round(bounds.left)}..${round(bounds.right)}, y ${round(bounds.top)}..${round(bounds.bottom)}`,
    );
  }
  return lines.join("\n");
}
