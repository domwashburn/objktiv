import type { Link, Model, Obj } from "../model";

export const pathShortcut = /Mac|iPhone|iPad/.test(navigator.platform)
  ? "⌘ ⇧ I"
  : "Ctrl + Shift + I";

export function isPathShortcut(e: KeyboardEvent) {
  return (
    !e.isComposing &&
    !e.altKey &&
    (e.metaKey || e.ctrlKey) &&
    e.shiftKey &&
    (e.code === "KeyI" || e.key.toLowerCase() === "i")
  );
}

type Step = { link: Link; next: string };
const twoWay = (l: Link) => l.direction === "Both" || l.direction === "None";

// Follow incoming and outgoing links separately. Changing direction at a fork
// would pull in siblings that don't pass through the selected record.
export function isolatePath(model: Model, id: string) {
  const objects = new Map(model.objects.map((o) => [o.id, o]));
  const incoming = new Map<string, Step[]>(),
    outgoing = new Map<string, Step[]>();
  function add(from: string, to: string, link: Link) {
    if (!outgoing.has(from)) outgoing.set(from, []);
    if (!incoming.has(to)) incoming.set(to, []);
    outgoing.get(from)!.push({ link, next: to });
    incoming.get(to)!.push({ link, next: from });
  }
  const anchor = model.links.find((l) => l.id === id);
  const start =
    anchor?.direction === "Reverse" ? anchor.target : (anchor?.source ?? id);
  const end =
    anchor?.direction === "Reverse" ? anchor.source : (anchor?.target ?? id);
  const included = new Set<Link>();
  if (anchor) included.add(anchor);
  for (const link of model.links) {
    const { source, target, direction } = link;
    if (!objects.has(source) || !objects.has(target) || source === target)
      continue;
    // A selected relationship identifies one specific crossing, even with
    // parallel links. Neither walk should cross its endpoints again.
    if (
      anchor &&
      ((source === start && target === end) ||
        (source === end && target === start))
    )
      continue;
    if (direction !== "Reverse") add(source, target, link);
    if (direction === "Reverse" || twoWay(link)) add(target, source, link);
  }
  const levels = new Map([
    [start, 0],
    [end, anchor ? 1 : 0],
  ]);
  const queue = [
    { at: end, dir: 1 },
    { at: start, dir: -1 },
  ];
  if (anchor && twoWay(anchor))
    queue.push({ at: start, dir: 1 }, { at: end, dir: -1 });
  const up = new Set(levels.keys()),
    down = new Set(levels.keys());
  // Breadth first gives each card one position, even for cycles and diamonds.
  for (const { at, dir } of queue) {
    const seen = dir === 1 ? down : up;
    for (const { link, next } of (dir === 1 ? outgoing : incoming).get(at) ??
      []) {
      included.add(link);
      if (seen.has(next)) continue;
      seen.add(next);
      if (!levels.has(next)) levels.set(next, levels.get(at)! + dir);
      queue.push({ at: next, dir });
    }
  }
  const rows = new Map<number, Obj[]>();
  for (const [key, level] of levels) {
    const o = objects.get(key);
    if (!o) continue;
    if (!rows.has(level)) rows.set(level, []);
    rows.get(level)!.push(o);
  }
  return {
    objects: [...rows].flatMap(([level, row]) =>
      row.map((o, i) => ({
        ...o,
        x: (i - (row.length - 1) / 2) * 364,
        y: level * 168,
      })),
    ),
    links: [...included],
  };
}
