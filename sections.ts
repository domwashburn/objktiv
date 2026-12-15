import type { Model, Obj } from "./model";
export type Frame = {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
};
import { minWidth, minHeight } from "./modelSchema";
export { minWidth, minHeight };
export function sectionAt(frames: Frame[], x: number, y: number) {
  return (
    frames
      .filter(
        (f) =>
          x >= f.x && y >= f.y && x <= f.x + f.width && y <= f.y + f.height,
      )
      .sort((a, b) => a.width * a.height - b.width * b.height)[0]?.name ?? ""
  );
}
export function resizeFrame(m: Model, f: Frame, compact = false): Model {
  const frames = m.frames.map((t) => (t.name === f.name ? f : t));
  return {
    ...m,
    frames,
    objects: m.objects.map((o) => {
      const x = o.x + 142,
        y = o.y + (compact ? 38 : o.collapsed ? 26 : 95);
      if (sectionAt([f], x, y)) return { ...o, section: f.name };
      return o.section === f.name
        ? { ...o, section: sectionAt(frames, x, y) }
        : o;
    }),
  };
}
export function frameFor(name: string, objects: Obj[]): Frame {
  const members = objects.filter((o) => o.section === name);
  const x = Math.min(...members.map((o) => o.x)) - 30,
    y = Math.min(...members.map((o) => o.y)) - 58;
  return {
    name,
    x,
    y,
    width: Math.max(...members.map((o) => o.x)) + 314 - x,
    height: Math.max(...members.map((o) => o.y)) + 220 - y,
  };
}

// An edge flush with the normal card padding follows its outermost member.
// Preserve custom sizing independently on each axis. A lone card still
// needs a stationary frame to drag out of, as does an empty section.
export function framesAfterMove(m: Model, id: string, placed?: Obj): Frame[] {
  const from = m.objects.find((o) => o.id === id);
  if (!from?.section) return m.frames;
  const others = m.objects.filter(
    (o) => o.section === from.section && o.id !== id,
  );
  if (!others.length) return m.frames;
  const before = frameFor(from.section, [...others, from]);
  if (placed?.section === from.section) others.push(placed);
  const after = frameFor(from.section, others);
  return m.frames.map((f) => {
    if (f.name !== from.section) return f;
    const fitX =
      Math.abs(f.x - before.x) < 1 && Math.abs(f.width - before.width) < 1;
    const fitY =
      Math.abs(f.y - before.y) < 1 && Math.abs(f.height - before.height) < 1;
    return {
      ...f,
      ...(fitX ? { x: after.x, width: after.width } : {}),
      ...(fitY ? { y: after.y, height: after.height } : {}),
    };
  });
}
export function restoreFrames(m: Model): Model {
  const frames: Frame[] = [];
  for (const name of m.sections) {
    const saved = m.frames?.find((f) => f.name === name);
    if (
      saved &&
      [saved.x, saved.y, saved.height, saved.width].every(Number.isFinite) &&
      saved.width >= minWidth &&
      saved.height >= minHeight
    )
      frames.push(saved);
    else if (m.objects.some((o) => o.section === name))
      frames.push(frameFor(name, m.objects));
    else
      frames.push({
        name,
        x: Math.max(
          0,
          ...frames.map((f) => f.x + f.width + 60),
          ...m.objects.map((o) => o.x + 370),
        ),
        y: 0,
        width: minWidth,
        height: minHeight,
      });
  }
  return { ...m, frames };
}
// Explicit sidebar/table assignments fill the next free slot and extend the frame as needed.
export function place(m: Model, id: string, section: string): Model {
  const from = m.objects.find((o) => o.id === id);
  const frames =
    from && from.section !== section ? framesAfterMove(m, id) : m.frames;
  const frame = frames.find((f) => f.name === section);
  let x = frame
      ? frame.x + 30
      : Math.max(0, ...frames.map((f) => f.x + f.width + 70)),
    y = frame ? frame.y + 58 : 0;
  const busy = () =>
    m.objects.some(
      (o) => o.id !== id && Math.abs(o.x - x) < 305 && Math.abs(o.y - y) < 215,
    );
  while (busy()) {
    if (frame && x + 340 + 314 <= frame.x + frame.width) x += 340;
    else {
      y += 260;
      if (frame) x = frame.x + 30;
    }
  }
  return {
    ...m,
    objects: m.objects.map((o) => (o.id === id ? { ...o, section, x, y } : o)),
    frames: frames.map((f) =>
      f === frame ? { ...f, height: Math.max(f.height, y + 220 - f.y) } : f,
    ),
  };
}

export function arrange(m: Model, levels: Map<string, number>): Model {
  if (!m.sections.length) return m;
  const sections = [
    ...m.sections,
    ...(m.objects.some((o) => !o.section) ? [""] : []),
  ];
  const groups = sections.map((name) => {
    const members = m.objects.filter((o) => o.section === name);
    const ranks = [...new Set(members.map((o) => levels.get(o.id)!))].sort(
      (a, b) => a - b,
    );
    const rows = ranks.map((rank) =>
      members.filter((o) => levels.get(o.id) === rank),
    );
    const width =
      minWidth + 360 * (Math.max(1, ...rows.map((row) => row.length)) - 1);
    return {
      name,
      rows,
      width,
      height: minHeight + 280 * Math.max(0, rows.length - 1),
      rank: ranks[0] ?? Infinity,
    };
  });
  const frames: Frame[] = [],
    positions = new Map<string, { x: number; y: number }>();
  let y = -58;
  for (const rank of [...new Set(groups.map((g) => g.rank))].sort(
    (a, b) => a - b,
  )) {
    const band = groups.filter((g) => g.rank === rank);
    let x = 522 - (band.reduce((sum, g) => sum + g.width + 56, 0) - 56) / 2;
    for (const { name, width, height, rows } of band) {
      if (name) frames.push({ name, width, height, x, y });
      rows.forEach((row, i) =>
        row.forEach((o, j) =>
          positions.set(o.id, {
            x: x + width / 2 - 142 + 360 * (j - (row.length - 1) / 2),
            y: y + 58 + i * 280,
          }),
        ),
      );
      x += width + 56;
    }
    y += Math.max(...band.map((g) => g.height)) + 98;
  }
  return {
    ...m,
    frames,
    objects: m.objects.map((o) => ({ ...o, ...positions.get(o.id) })),
  };
}

// Sidebar order and the Sections table describe the same sequence. The
// canvas retains its coordinates until the user explicitly arranges it.
export function moveSection(
  m: Model,
  from: string,
  to: string,
  after: boolean,
): Model {
  if (!from || from === to || !m.sections.includes(from)) return m;
  const sections = m.sections.filter((s) => s !== from);
  const i = to ? sections.indexOf(to) : sections.length;
  if (i < 0) return m;
  sections.splice(i + Number(after), 0, from);
  if (sections.every((s, j) => s === m.sections[j])) return m;
  const tables = m.tables!;
  const metadata = new Map(tables.sections.map((s) => [s.name, s]));
  return {
    ...m,
    sections,
    tables: {
      ...tables,
      sections: sections.map((name, order) => ({
        ...metadata.get(name)!,
        order,
      })),
    },
  };
}

export function moveObject(
  m: Model,
  id: string,
  section: string,
  target?: string,
  after = false,
): Model {
  const source = m.objects.find((o) => o.id === id);
  if (!source || id === target || (section && !m.sections.includes(section)))
    return m;
  const next = source.section === section ? m : place(m, id, section);
  if (!target && next === m) return m;
  const objects = next.objects.filter((o) => o.id !== id);
  const index = target
    ? objects.findIndex((o) => o.id === target && o.section === section)
    : objects.length;
  if (index < 0) return m;
  objects.splice(
    index + Number(after),
    0,
    next.objects.find((o) => o.id === id)!,
  );
  return objects.every((o, i) => o === m.objects[i]) ? m : { ...next, objects };
}
