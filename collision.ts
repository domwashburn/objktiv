import { quadtree } from "d3-quadtree";
import type { Obj } from "./model";
import { sectionAt, type Frame } from "./sections";

export const cardWidth = 284;
// Preserve saved coordinates and insert the two additional headings as view space.
export const structureHeight = 2 * 26;
// Expansion is view state. Never write measured heights to the model.
type CanvasObject = Obj & { extraHeight?: number };
export const cardHeight = (o: CanvasObject, compact: boolean) =>
  compact ? 76 : o.collapsed ? 52 : 190 + (o.extraHeight ?? 0);
type Point = { x: number; y: number };

// Index the top left corners. Rectangular tests keep short cards closer than
// a circular collision force would, without letting wide cards intersect.
export function separate(
  objects: Obj[],
  frames: Frame[],
  compact: boolean,
  last?: string,
) {
  const tree = quadtree<Obj>()
    .x((o) => o.x)
    .y((o) => o.y);
  const sections = new Map(frames.map((f) => [f.name, f]));
  const gapX = cardWidth + 32,
    gapY = compact ? 40 : 44;
  const maxHeight = objects.reduce(
    (h, o) => Math.max(h, cardHeight(o, compact)),
    0,
  );
  const positions = new Map<string, Obj>();
  const ordered = objects
    .slice()
    .sort(
      (a, b) =>
        Number(a.id === last) - Number(b.id === last) || a.y - b.y || a.x - b.x,
    );
  for (const o of ordered) {
    const height = cardHeight(o, compact);
    const frame = sections.get(o.section);
    function overlaps({ x, y }: Point) {
      const hits: Obj[] = [];
      tree.visit((node, left, top, right, bottom) => {
        if (
          left >= x + gapX ||
          right <= x - gapX ||
          top >= y + height + gapY ||
          bottom <= y - maxHeight - gapY
        )
          return true;
        if (!node.length) {
          const b = node.data;
          if (
            Math.abs(b.x - x) < gapX &&
            b.y < y + height + gapY &&
            b.y + cardHeight(b, compact) + gapY > y
          )
            hits.push(b);
        }
        return false;
      });
      return hits;
    }
    const blockers = overlaps(o);
    let result = o;
    if (blockers.length) {
      // Try the nearest open side first, preferring slots inside the same section.
      const candidates = blockers.flatMap((b) => [
        { x: o.x, y: b.y + cardHeight(b, compact) + gapY },
        { x: o.x, y: b.y - height - gapY },
        { x: b.x + gapX, y: o.y },
        { x: b.x - gapX, y: o.y },
      ]);
      const score = ({ x, y }: Point) =>
        Math.hypot(x - o.x, y - o.y) +
        (frame &&
        (x < frame.x + 10 ||
          y < frame.y + 48 ||
          x + cardWidth > frame.x + frame.width - 10 ||
          y + height > frame.y + frame.height - 10)
          ? 10000
          : 0);
      let free = candidates
        .sort((a, b) => score(a) - score(b))
        .find((p) => !overlaps(p).length);
      if (!free) {
        let hits = blockers,
          y = o.y;
        while (hits.length) {
          y = Math.ceil(
            Math.max(...hits.map((b) => b.y + cardHeight(b, compact) + gapY)),
          );
          hits = overlaps({ x: o.x, y });
        }
        free = { x: o.x, y };
      }
      result = { ...o, ...free };
    }
    positions.set(o.id, result);
    tree.add(result);
  }
  return objects.map((o) => positions.get(o.id)!);
}

// Snap to column centers, row tops or port centers using a screen-space tolerance.
export function snap(objects: Obj[], id: string, point: Point, zoom: number) {
  const moving = objects.find((o) => o.id === id);
  if (!moving) return point;
  const compact = zoom < 0.55,
    height = cardHeight(moving, compact);
  const threshold = Math.min(18, 7 / zoom);
  let dx = threshold,
    dy = threshold;
  for (const other of objects) {
    if (other === moving) continue;
    const x = other.x - point.x,
      y = other.y - point.y;
    if (Math.abs(x) < Math.abs(dx)) dx = x;
    const middle = y + (cardHeight(other, compact) - height) / 2;
    if (Math.abs(middle) < Math.abs(dy)) dy = middle;
    if (Math.abs(y) < Math.abs(dy)) dy = y;
  }
  return {
    x: point.x + (dx === threshold ? 0 : dx),
    y: point.y + (dy === threshold ? 0 : dy),
  };
}

// Saved frames reserve the space the user laid out. Grow the visible bounds
// around the final card positions, including any collision displacement.
export function containCards(
  frames: Frame[],
  cards: CanvasObject[],
  compact: boolean,
) {
  const bounds = new Map(frames.map((f) => [f.name, { ...f }]));
  for (const o of cards) {
    const f = bounds.get(o.section);
    if (!f) continue;
    const right = Math.max(f.x + f.width, o.x + cardWidth + 30);
    const bottom = Math.max(f.y + f.height, o.y + cardHeight(o, compact) + 30);
    f.x = Math.min(f.x, o.x - 30);
    f.y = Math.min(f.y, o.y - 58);
    f.width = right - f.x;
    f.height = bottom - f.y;
  }
  return [...bounds.values()];
}

// Use the frame before the drag, never the growing preview. A clear drop
// into another section wins. Otherwise tolerate overhang near the edge.
export function dragSection(
  frames: Frame[],
  o: CanvasObject,
  position: Point,
  compact: boolean,
) {
  const { x, y } = position;
  const height = cardHeight(o, compact);
  const cx = x + cardWidth / 2,
    cy = y + height / 2;
  const parent = frames.find((f) => f.name === o.section);
  if (!parent) return sectionAt(frames, cx, cy);
  if (sectionAt([parent], cx, cy)) return parent.name;
  const target = sectionAt(frames, cx, cy);
  if (target) return target;
  const overlapX = Math.max(
    0,
    Math.min(x + cardWidth, parent.x + parent.width) - Math.max(x, parent.x),
  );
  const overlapY = Math.max(
    0,
    Math.min(y + height, parent.y + parent.height) - Math.max(y, parent.y),
  );
  return overlapX * overlapY >= cardWidth * height * 0.25 ? parent.name : "";
}

// Insert space below an expanded row once, even when several cards in it
// are open. The inverse keeps these temporary offsets out of saved positions.
export function expandedLayout(
  objects: Obj[],
  frames: Frame[],
  compact: boolean,
  heights: Map<string, number>,
) {
  function rowGaps(skip?: string) {
    const rows = new Map<number, number>();
    for (const o of objects) {
      const extra = structureHeight + (heights.get(o.id) ?? 0);
      if (compact || o.collapsed || !extra || o.id === skip) continue;
      const bottom = o.y + cardHeight(o, false);
      rows.set(bottom, Math.max(rows.get(bottom) ?? 0, extra));
    }
    return [...rows].sort(([a], [b]) => a - b);
  }
  const gaps = rowGaps();
  function displayY(y: number) {
    let offset = 0;
    for (const [at, size] of gaps) {
      if (at > y) break;
      offset += size;
    }
    return y + offset;
  }
  function savedY(y: number, moving?: string) {
    // A card cannot be below its own expansion after it moves.
    const offsets = moving ? rowGaps(moving) : gaps;
    for (const [at, size] of offsets) {
      if (at > y) break;
      y = Math.max(at, y - size);
    }
    return y;
  }
  const cards = !gaps.length
    ? objects
    : objects.map((o) => ({
        ...o,
        y: displayY(o.y),
        extraHeight: structureHeight + (heights.get(o.id) ?? 0),
      }));
  // Fold the bottom margin with a collapsed last row. Keep any explicit
  // extra space from a manual resize, and leave empty sections intact.
  function frameBases(saved: Frame[]) {
    const floors = new Map(saved.map((f) => [f.name, { ...f }]));
    for (const o of objects) {
      if (!compact && !o.collapsed) continue;
      const floor = floors.get(o.section);
      if (!floor || Math.abs(floor.y + floor.height - (o.y + 220)) > 0.01)
        continue;
      floor.height -= 190 - cardHeight(o, compact);
    }
    return [...floors.values()].map((f) => ({ ...f, y: displayY(f.y) }));
  }
  return {
    savedY,
    cards,
    frameBases,
    frames: containCards(frameBases(frames), cards, compact),
  };
}
