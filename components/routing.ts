import { cardHeight, cardWidth } from "../collision";
import type { Obj } from "../model";

export function ports(a: Obj, b: Obj, compact: boolean) {
  const down = b.y - a.y - cardHeight(a, compact);
  const up = a.y - b.y - cardHeight(b, compact);
  const gap = Math.abs(a.x - b.x) - cardWidth;
  if (gap >= 0 && Math.max(up, down) < 40)
    return a.x < b.x ? ["right", "left"] : ["left", "right"];
  return up > down ? ["in", "out"] : ["out", "in"];
}

type Point = [number, number];
type Rect = { l: number; t: number; r: number; b: number };
// Only needed when no single clear lane connects both ports. Search the
// obstacle boundaries, charging extra distance for each change of direction.
function detour(
  start: Point,
  end: Point,
  boxes: Rect[],
  clear: (path: Point[]) => boolean,
) {
  const axis = (a: number[]) => [...new Set(a)].sort((a, b) => a - b);
  const xs = axis([
    start[0],
    end[0],
    ...boxes.flatMap((b) => [b.l - 6, b.r + 6]),
  ]);
  const ys = axis([
    start[1],
    end[1],
    ...boxes.flatMap((b) => [b.t - 6, b.b + 6]),
  ]);
  type Step = {
    x: number;
    y: number;
    cost: number;
    score: number;
    vertical: boolean;
    prev?: Step;
  };
  const queue: Step[] = [
    {
      x: xs.indexOf(start[0]),
      y: ys.indexOf(start[1]),
      cost: 0,
      score: 0,
      vertical: true,
    },
  ];
  const best = new Map<number, number>();
  while (queue.length) {
    const prev = queue.pop()!;
    const here: Point = [xs[prev.x], ys[prev.y]];
    if (here[0] === end[0] && here[1] === end[1]) {
      const path: Point[] = [];
      for (let s: Step | undefined = prev; s; s = s.prev)
        path.push([xs[s.x], ys[s.y]]);
      return path.reverse();
    }
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const x = prev.x + dx,
        y = prev.y + dy,
        vertical = dy !== 0;
      const to: Point = [xs[x], ys[y]];
      if (to[0] === undefined || to[1] === undefined || !clear([here, to]))
        continue;
      const cost =
        prev.cost +
        Math.abs(to[0] - here[0]) +
        Math.abs(to[1] - here[1]) +
        (prev.vertical === vertical ? 0 : 64);
      const id = (y * xs.length + x) * 2 + Number(vertical);
      if ((best.get(id) ?? Infinity) <= cost) continue;
      best.set(id, cost);
      const score = cost + Math.abs(to[0] - end[0]) + Math.abs(to[1] - end[1]);
      let a = 0,
        b = queue.length;
      while (a < b) {
        const mid = (a + b) >> 1;
        if (queue[mid].score > score) a = mid + 1;
        else b = mid;
      }
      queue.splice(a, 0, { x, y, vertical, cost, score, prev });
    }
  }
}

// Lines are indexed in travel coordinates so vertical and horizontal runs
// can be compared without sampling the rounded SVG curves.
type Segment = { vertical: boolean; at: number; low: number; high: number };
function segments(points: Point[]) {
  const runs: Segment[] = [];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = points[i - 1],
      [c, d] = points[i];
    if (a === c && b === d) continue;
    const vertical = a === c;
    const first = vertical ? b : a,
      last = vertical ? d : c;
    runs.push({
      vertical,
      at: vertical ? a : b,
      low: Math.min(first, last),
      high: Math.max(first, last),
    });
  }
  return runs;
}
function interference(points: Point[], occupied: Segment[], side: boolean) {
  let penalty = 0;
  for (const line of segments(points)) {
    for (const other of occupied) {
      if (line.vertical === (side ? !other.vertical : other.vertical)) {
        const overlap =
          Math.min(line.high, other.high) - Math.max(line.low, other.low);
        if (overlap > 0 && Math.abs(line.at - other.at) < 7)
          penalty += 2 + overlap / 100;
      } else if (
        line.low <= other.at &&
        other.at <= line.high &&
        other.low <= line.at &&
        line.at <= other.high
      )
        penalty++;
    }
  }
  return penalty;
}

// Route in a downward coordinate system. Transpose for side ports and
// reverse the final points for upward or leftward links.
export function route(
  start: Point,
  end: Point,
  obs: Obj[],
  offset: number,
  compact: boolean,
  side: boolean,
  occupied: Segment[] = [],
) {
  const transpose = ([x, y]: Point): Point => (side ? [y, x] : [x, y]);
  const reverse = transpose(start)[1] > transpose(end)[1];
  const [x, y] = transpose(reverse ? end : start),
    [u, v] = transpose(reverse ? start : end);
  const lead = Math.min(17, Math.max(0, (v - y) / 3));
  const room = Math.max(0, (v - y) / 2 - 14);
  const mid = (y + v) / 2 + Math.max(-room, Math.min(offset, room));
  const boxes = obs.map((o) => {
    const [l, t] = transpose([o.x, o.y]),
      [r, b] = transpose([o.x + cardWidth, o.y + cardHeight(o, compact)]);
    return { l: l - 6, t: t - 6, r: r + 6, b: b + 6 };
  });
  const clear = (points: Point[]) =>
    points.every(([X, Y], i) => {
      if (!i) return true;
      const [U, V] = points[i - 1];
      return !boxes.some(
        (o) =>
          Math.max(X, U) > o.l &&
          Math.min(X, U) < o.r &&
          Math.max(Y, V) > o.t &&
          Math.min(Y, V) < o.b,
      );
    });
  let pts: Point[] = [
    [x, y],
    [x, mid],
    [u, mid],
    [u, v],
  ];
  if (!clear(pts)) {
    // Slide the crossbar within the available gap before adding any bends.
    const rows = [...new Set(boxes.flatMap((b) => [b.t - 10, b.b + 10]))]
      .filter((t) => t >= y + lead && t <= v - lead)
      .sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid));
    for (const row of rows) {
      const path: Point[] = [
        [x, y],
        [x, row],
        [u, row],
        [u, v],
      ];
      if (clear(path)) {
        pts = path;
        break;
      }
    }
  }
  if (!clear(pts)) {
    const lanes = [...new Set(boxes.flatMap((b) => [b.l - 12, b.r + 12]))].sort(
      (a, b) =>
        Math.abs(a - x) + Math.abs(a - u) - Math.abs(b - x) - Math.abs(b - u),
    );
    for (const lane of lanes) {
      const path: Point[] = [
        [x, y],
        [x, y + lead],
        [lane, y + lead],
        [lane, v - lead],
        [u, v - lead],
        [u, v],
      ];
      if (clear(path)) {
        pts = path;
        break;
      }
    }
  }
  if (!clear(pts)) {
    const inner = detour([x, y + lead], [u, v - lead], boxes, clear);
    if (inner) pts = [[x, y], ...inner, [u, v]];
  }
  // Keep the shortest clear route unless another track eliminates a crossing
  // or a shared run. Bound the alternatives for interactive layouts.
  if (occupied.length && clear(pts) && interference(pts, occupied, side) > 0) {
    const cost = (p: Point[]) =>
      interference(p, occupied, side) * 240 +
      (p.length - 4) * 24 +
      p
        .slice(1)
        .reduce(
          (sum, [a, b], i) =>
            sum + Math.abs(a - p[i][0]) + Math.abs(b - p[i][1]),
          0,
        );
    let best = cost(pts);
    const consider = (path: Point[]) => {
      if (!clear(path)) return;
      const score = cost(path);
      if (score < best) {
        best = score;
        pts = path;
      }
    };
    const rows = new Set([
      ...[8, 16, 24, 40, 64].flatMap((gap) => [mid - gap, mid + gap]),
      y + lead,
      v - lead,
    ]);
    for (const t of rows) {
      if (t >= y + lead && t <= v - lead)
        consider([
          [x, y],
          [x, t],
          [u, t],
          [u, v],
        ]);
    }
    // A long detour may rejoin the target lane before a shorter link
    // crosses the channel. Slide its two elbows independently.
    if (pts.length === 6) {
      const lane = pts[2][0];
      const rails = [
        ...new Set(boxes.flatMap((b) => [b.t - 10, b.b + 10])),
      ].filter((t) => t > y + lead && t < v - lead);
      for (const row of rails) {
        if (row < pts[3][1])
          consider([[x, y], [x, row], [lane, row], ...pts.slice(3)]);
        if (row > pts[2][1])
          consider([...pts.slice(0, 3), [lane, row], [u, row], [u, v]]);
      }
    }
    if (interference(pts, occupied, side)) {
      const lanes = [...new Set(boxes.flatMap((o) => [o.l - 10, o.r + 10]))]
        .sort(
          (a, b) =>
            Math.abs(a - x) +
            Math.abs(a - u) -
            Math.abs(b - x) -
            Math.abs(b - u),
        )
        .slice(0, 16);
      for (const lane of lanes) {
        for (const [first, last] of [
          [y + lead, v - lead],
          [y + lead + 8, v - lead - 8],
          [y + lead, mid],
          [mid, v - lead],
        ]) {
          if (first >= last) continue;
          consider([
            [x, y],
            [x, first],
            [lane, first],
            [lane, last],
            [u, last],
            [u, v],
          ]);
        }
      }
    }
  }
  if (reverse) pts.reverse();
  pts = pts
    .map(transpose)
    .filter(([x, y], i, a) => !i || x !== a[i - 1][0] || y !== a[i - 1][1])
    .filter(
      ([x, y], i, a) =>
        !i ||
        i === a.length - 1 ||
        !(
          (a[i - 1][0] === x && a[i + 1][0] === x) ||
          (a[i - 1][1] === y && a[i + 1][1] === y)
        ),
    );
  let labelX = (start[0] + end[0]) / 2,
    labelY = (start[1] + end[1]) / 2,
    longest = 0;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = pts[i - 1],
      [c, d] = pts[i];
    const length = Math.hypot(a - c, b - d);
    if (length > longest) {
      longest = length;
      labelX = (a + c) / 2;
      labelY = (b + d) / 2;
    }
  }
  return { path: curve(pts), labelX, labelY, points: pts };
}

// Staggered destinations give neighboring elbows different midpoints.
// Align the tangent lines before resolving the nested corner radii.
function alignTurns(
  edges: Endpoint[],
  paths: Map<string, ReturnType<typeof wirePath>>,
  objects: Obj[],
  compact: boolean,
) {
  type Turn = {
    id: string;
    points: Point[];
    axis: 0 | 1;
    inset: number;
    sign: number;
  };
  const groups = new Map<string, Turn[]>();
  const faces = new Map<string, Map<number, Turn[]>>();
  for (const e of edges) {
    for (const start of [true, false]) {
      const face = start ? e.sourceHandle : e.targetHandle;
      const pts = paths.get(e.id)!.points;
      if (pts.length < 4) continue;
      const points = start ? pts : pts.slice().reverse();
      const [port, bend, next] = points;
      const axis = face === "left" || face === "right" ? 0 : 1;
      const across = 1 - axis;
      const turn = Math.sign(next[across] - bend[across]);
      if (!turn) continue;
      const sign = Math.sign(bend[axis] - port[axis]);
      const key = JSON.stringify([start ? e.source : e.target, face, turn]);
      if (!groups.has(key)) groups.set(key, []);
      const faceKey = JSON.stringify([start ? e.source : e.target, face]);
      if (!faces.has(faceKey)) faces.set(faceKey, new Map());
      faces.get(faceKey)!.set(turn, groups.get(key)!);
      groups.get(key)!.push({
        id: e.id,
        points,
        axis,
        sign,
        inset: turn * port[across],
      });
    }
  }
  const depth = (turn: Turn) => turn.sign * turn.points[1][turn.axis];
  const aligned = new Set<Point>();
  // The two innermost ports at a fork turn in opposite directions.
  // Their exit tracks should be level, with mirrored quarter circles.
  const bundles = [...groups.values()];
  for (const turns of bundles) turns.sort((a, b) => b.inset - a.inset);
  const forks: Turn[][] = [];
  for (const face of faces.values()) {
    const left = face.get(-1)?.at(-1),
      right = face.get(1)?.at(-1);
    if (left && right && Math.abs(left.inset + right.inset) <= 14.01)
      forks.push([left, right]);
  }
  const mirrors: [Point, Point][] = [];
  for (const turns of [...bundles, ...forks]) {
    const fork = forks.includes(turns);
    for (let i = 1; i < turns.length; i++) {
      const inner = turns[i - 1],
        outer = turns[i];
      const gap = fork ? 0 : inner.inset - outer.inset;
      const shift = depth(inner) + gap - depth(outer);
      // A long branch can turn hundreds of units later than its neighbor.
      // Bound alignment by clear space along the route, not distance moved.
      if (gap > 14.01) continue;
      const lock = () => {
        if (fork) mirrors.push([inner.points[1], outer.points[1]]);
        for (const { points } of [inner, outer]) {
          aligned.add(points[1]);
          aligned.add(points[2]);
        }
      };
      if (Math.abs(shift) < 0.001) {
        lock();
        continue;
      }
      // Avoid moving an elbow across another line or into a card.
      for (const [turn, delta] of [
        [outer, shift],
        [inner, -shift],
      ] as const) {
        const { points, axis, sign } = turn;
        if (aligned.has(points[1]) || aligned.has(points[2])) continue;
        const value = points[1][axis] + delta * sign;
        if (
          sign * (value - points[0][axis]) < 18 ||
          sign * (points[3][axis] - value) < 18
        )
          continue;
        const before = points.slice(0, 4);
        const after = before.map((p) => [...p] as Point);
        after[1][axis] = after[2][axis] = value;
        const blocked = segments(after).some((run) =>
          objects.some((o) => {
            const x = o.x,
              y = o.y,
              r = x + cardWidth,
              b = y + cardHeight(o, compact);
            return run.vertical
              ? run.at > x - 6 &&
                  run.at < r + 6 &&
                  run.high > y - 6 &&
                  run.low < b + 6
              : run.at > y - 6 &&
                  run.at < b + 6 &&
                  run.high > x - 6 &&
                  run.low < r + 6;
          }),
        );
        if (blocked) continue;
        const occupied: Segment[] = [];
        for (const [id, wire] of paths)
          if (id !== turn.id) occupied.push(...segments(wire.points));
        if (
          interference(after, occupied, false) >
          interference(before, occupied, false)
        )
          continue;
        points[1][axis] = points[2][axis] = value;
        lock();
        break;
      }
    }
  }
  return mirrors;
}

// A lane one pitch farther from the inside corner needs a radius one
// pitch larger. Group by the diagonal on which the arc centers must lie.
function concentricTurns(
  paths: Map<string, ReturnType<typeof wirePath>>,
  mirrors: [Point, Point][],
) {
  const bundles = new Map<
    Point,
    { members: Corner[]; min: number; max: number }
  >();
  type Corner = { distance: number; limit: number; point: Point };
  const diagonals = new Map<string, Corner[]>();
  const radii = new Map<Point, number>();
  for (const { points } of paths.values()) {
    for (let i = 1; i < points.length - 1; i++) {
      const point = points[i];
      const [x, y] = point,
        [a, b] = points[i - 1],
        [c, d] = points[i + 1];
      const sx = Math.sign(a - x + (c - x)),
        sy = Math.sign(b - y + (d - y));
      if (!sx || !sy) continue;
      const key = [sx, sy, Math.round((sx * x - sy * y) * 100)].join(":");
      if (!diagonals.has(key)) diagonals.set(key, []);
      diagonals.get(key)!.push({ distance: -sx * x, limit: 0, point });
    }
  }
  // Short S-bends need asymmetric radii. Reserve the outer lanes' extra
  // radius first, then split the remaining length between the two elbows.
  const extra = new Map<Point, number>();
  for (const corners of diagonals.values()) {
    corners.sort((a, b) => a.distance - b.distance);
    let origin = corners[0].distance;
    corners.forEach((c, i) => {
      if (i && c.distance - corners[i - 1].distance > 14.01)
        origin = c.distance;
      extra.set(c.point, c.distance - origin);
    });
  }
  const limits = new Map<Point, number>();
  for (const { points } of paths.values()) {
    for (let i = 1; i < points.length - 1; i++)
      limits.set(points[i], turnLimit(points, i, extra));
  }
  for (const corners of diagonals.values()) {
    for (const c of corners) c.limit = limits.get(c.point)!;
    for (let first = 0; first < corners.length;) {
      let last = first + 1;
      const origin = corners[first].distance;
      let inner = Math.min(16, corners[first].limit);
      while (last < corners.length) {
        const next = corners[last];
        const pitch = next.distance - corners[last - 1].distance;
        const available = next.limit - (next.distance - origin);
        if (pitch > 14.01 || available < 1) break;
        inner = Math.min(inner, available);
        last++;
      }
      // Resolve the containing corner first, then subtract each lane's inset.
      const outside = corners[last - 1].distance;
      const radius = inner + (outside - origin);
      const members = corners.slice(first, last);
      bundles.set(members.at(-1)!.point, {
        members,
        min: outside - origin + Math.min(6, inner),
        max: Math.min(...members.map((c) => c.limit + outside - c.distance)),
      });
      for (let i = first; i < last; i++) {
        const corner = corners[i];
        radii.set(corner.point, radius - (outside - corner.distance));
      }
      first = last;
    }
  }
  for (const [left, right] of mirrors) {
    const a = bundles.get(left),
      b = bundles.get(right);
    if (!a || !b) continue;
    const min = Math.max(a.min, b.min),
      max = Math.min(a.max, b.max);
    if (max < min) continue;
    const radius = Math.min(max, Math.max(min, 24));
    for (const { members } of [a, b]) {
      const outside = members.at(-1)!.distance;
      for (const corner of members)
        radii.set(corner.point, radius - (outside - corner.distance));
    }
  }
  for (const wire of paths.values()) wire.path = curve(wire.points, radii);
}

function turnLimit(points: Point[], i: number, extra?: Map<Point, number>) {
  const [x, y] = points[i];
  const room = (j: number) => {
    const [a, b] = points[j];
    const length = Math.hypot(x - a, y - b);
    // Adjacent elbows share the straight segment between them.
    if (j === 0 || j === points.length - 1)
      return Math.max(0, length - Math.min(11, length / 2));
    const here = extra?.get(points[i]) ?? 0,
      there = extra?.get(points[j]) ?? 0;
    const min = Math.min(5, length / 2);
    return Math.max(min, Math.min(length - min, (length + here - there) / 2));
  };
  return Math.min(room(i - 1), room(i + 1));
}

function curve(points: Point[], radii?: Map<Point, number>) {
  let path = "M" + points[0];
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i],
      [a, b] = points[i - 1],
      [c, d] = points[i + 1];
    const r = radii?.get(points[i]) ?? Math.min(16, turnLimit(points, i));
    const sweep = (x - a) * (d - y) - (y - b) * (c - x) > 0 ? 1 : 0;
    if (!r) {
      path += " L" + points[i];
      continue;
    }
    path +=
      " L" +
      [x + Math.sign(a - x) * r, y + Math.sign(b - y) * r] +
      " A" +
      r +
      "," +
      r +
      " 0 0 " +
      sweep +
      " " +
      [x + Math.sign(c - x) * r, y + Math.sign(d - y) * r];
  }
  return path + " L" + points.at(-1);
}

type Endpoint = {
  label?: string;
  source: string;
  target: string;
  sourceHandle: string;
  targetHandle: string;
  id: string;
};
export type Slot = {
  offset: number;
  spacing: number;
  lane: number;
  first: boolean;
  span: number;
};
type Assignment = { start?: Slot; end?: Slot };

// Both incoming and outgoing links compete for the same physical space.
// Sorting by the far card's location keeps the fan in geographical order.
export function assignPorts(
  edges: Endpoint[],
  objects: Map<string, Obj>,
  compact: boolean,
  approaches = new Map<string, number>(),
) {
  const groups = new Map<
    string,
    {
      size: number;
      entries: {
        id: string;
        end: "start" | "end";
        across: number;
        distance: number;
      }[];
    }
  >();
  const result = new Map<string, Assignment>();
  for (const e of edges) {
    result.set(e.id, {});
    for (const end of ["start", "end"] as const) {
      const isStart = end === "start",
        face = isStart ? e.sourceHandle : e.targetHandle;
      const here = objects.get(isStart ? e.source : e.target)!,
        there = objects.get(isStart ? e.target : e.source)!;
      const side = face === "left" || face === "right";
      const key = here.id + ":" + face;
      if (!groups.has(key))
        groups.set(key, {
          size: side ? cardHeight(here, compact) : cardWidth,
          entries: [],
        });
      const across = side
        ? there.y +
          cardHeight(there, compact) / 2 -
          here.y -
          cardHeight(here, compact) / 2
        : there.x - here.x;
      groups.get(key)!.entries.push({
        id: e.id,
        end,
        across: approaches.get(end + ":" + e.id) ?? across,
        distance: side
          ? Math.abs(there.x - here.x)
          : Math.abs(there.y - here.y),
      });
    }
  }
  for (const { size, entries } of groups.values()) {
    const n = entries.length;
    if (n < 2) continue;
    entries.sort(
      (a, b) =>
        a.across - b.across ||
        a.distance - b.distance ||
        a.id.localeCompare(b.id),
    );
    const spacing = Math.min(14, (size - 32) / (n - 1));
    const span = spacing * (n - 1);
    // Order each side of a fan independently. A left turn and a right
    // turn can share a row, but parallel turns need a full port pitch.
    const left = entries.filter((e) => e.across < 0).length;
    const right = entries.filter((e) => e.across > 0).length;
    entries.forEach(({ id, end, across }, i) => {
      const rank = i - (n - 1) / 2;
      result.get(id)![end] = {
        offset: rank * spacing,
        spacing,
        lane:
          spacing *
          (across < 0
            ? i - (left - 1) / 2
            : across > 0
              ? n - 1 - i - (right - 1) / 2
              : 0),
        first: i === 0,
        span,
      };
    });
  }
  // Center repeated links on the same axis even when one end also
  // serves extra branches (for example three ports feeding two).
  for (const group of groups.values()) {
    const { entries, size } = group;
    if (entries.length < 2) continue;
    const shifts = entries
      .map(({ id, end, across }) => {
        const pair = result.get(id)!;
        const here = pair[end]!,
          there = pair[end === "start" ? "end" : "start"];
        if (!there || there.span <= here.span) return NaN;
        return across + there.offset - here.offset;
      })
      .filter(Number.isFinite);
    if (
      !shifts.length ||
      shifts.some((d) => Math.abs(d - shifts[0]) > 0.5) ||
      Math.abs(shifts[0]) > 14
    )
      continue;
    for (const { id, end } of entries) {
      const slot = result.get(id)![end]!;
      slot.offset +=
        Math.sign(shifts[0]) *
        Math.min(Math.abs(shifts[0]), Math.max(0, (size - 32 - slot.span) / 2));
    }
  }
  return result;
}
function anchor(o: Obj, face: string, compact: boolean): Point {
  const h = cardHeight(o, compact);
  switch (face) {
    case "left":
      return [o.x - 6.5, o.y + h / 2];
    case "right":
      return [o.x + cardWidth + 6.5, o.y + h / 2];
    case "in":
      return [o.x + cardWidth / 2, o.y - 6.5];
    default:
      return [o.x + cardWidth / 2, o.y + h + 6.5];
  }
}

export function wirePath(
  from: Point,
  to: Point,
  slots: Assignment,
  objects: Obj[],
  compact: boolean,
  side: boolean,
  occupied: Segment[] = [],
) {
  const axis = side ? 1 : 0;
  from[axis] += slots.start?.offset ?? 0;
  to[axis] += slots.end?.offset ?? 0;
  if (Math.abs(from[axis] - to[axis]) <= (side ? 10 : 38)) {
    if (!slots.end) to[axis] = from[axis];
    else if (!slots.start) from[axis] = to[axis];
  }
  const outgoing = slots.start?.lane ?? 0,
    incoming = -(slots.end?.lane ?? 0);
  // Shared endpoints can describe the same shift twice.
  const lane = Math.abs(outgoing) >= Math.abs(incoming) ? outgoing : incoming;
  const forward = side ? from[0] < to[0] : from[1] < to[1];
  return {
    ...route(
      from,
      to,
      objects,
      forward ? lane : -lane,
      compact,
      side,
      occupied,
    ),
    from,
    to,
  };
}

export function planWires(
  edges: Endpoint[],
  byId: Map<string, Obj>,
  compact: boolean,
  showLabels = !compact,
) {
  const objects = [...byId.values()];
  const length = (e: Endpoint) => {
    const a = byId.get(e.source)!,
      b = byId.get(e.target)!;
    const dx = Math.abs(a.x - b.x),
      dy = Math.abs(a.y - b.y);
    return e.sourceHandle === "left" || e.sourceHandle === "right"
      ? dx + dy * 0.1
      : dy + dx * 0.1;
  };
  const ordered = edges
    .slice()
    .sort((a, b) => length(a) - length(b) || a.id.localeCompare(b.id));
  const approaches = new Map<string, number>();
  const paths = new Map<string, ReturnType<typeof wirePath>>();
  // The lead-in of a long detour can be on the opposite side from its source.
  // Order ports by the actual approach before reserving tracks for the final pass.
  let slots = assignPorts(edges, byId, compact);
  for (let pass = 0; pass < 2; pass++) {
    if (pass && approaches.size)
      slots = assignPorts(edges, byId, compact, approaches);
    const occupied: Segment[] = [];
    for (const e of ordered) {
      const assignment = slots.get(e.id)!;
      if (!pass && !assignment.start && !assignment.end) continue;
      const side = e.sourceHandle === "left" || e.sourceHandle === "right";
      const start = anchor(byId.get(e.source)!, e.sourceHandle, compact);
      const end = anchor(byId.get(e.target)!, e.targetHandle, compact);
      const path = wirePath(
        start,
        end,
        assignment,
        objects,
        compact,
        side,
        occupied,
      );
      if (!pass) {
        const axis = side ? 1 : 0;
        if (path.points.length >= 6) {
          approaches.set(
            "start:" + e.id,
            path.points[2][axis] -
              start[axis] +
              (assignment.start?.offset ?? 0),
          );
          approaches.set(
            "end:" + e.id,
            path.points.at(-3)![axis] -
              end[axis] +
              (assignment.end?.offset ?? 0),
          );
        }
      } else {
        paths.set(e.id, path);
        occupied.push(...segments(path.points));
      }
    }
  }
  const mirrors = alignTurns(edges, paths, objects, compact);
  concentricTurns(paths, mirrors);
  if (showLabels) placeLabels(ordered, paths, objects, compact);
  return { slots, paths };
}

// Reserve label space on straight runs. Prefer the middle of the run but
// move along it when another route, label or card would be obscured.
function placeLabels(
  edges: Endpoint[],
  paths: Map<string, ReturnType<typeof wirePath>>,
  objects: Obj[],
  compact: boolean,
) {
  const reserved: Rect[] = objects.map((o) => ({
    l: o.x - 4,
    r: o.x + cardWidth + 4,
    t: o.y - 4,
    b: o.y + cardHeight(o, compact) + 4,
  }));
  const runs = [...paths].flatMap(([id, path]) =>
    segments(path.points).map((line) => ({ id, ...line })),
  );
  for (const { id, label } of edges) {
    if (!label) continue;
    const path = paths.get(id)!;
    const half = Math.min(75, 15 + label.length * 3.7);
    let best = Infinity,
      chosen: Rect | undefined;
    for (const line of segments(path.points).sort(
      (a, b) => b.high - b.low - (a.high - a.low),
    )) {
      const margin = (line.vertical ? 13 : half) + 12;
      const center = (line.low + line.high) / 2;
      const room = Math.max(0, center - line.low - margin);
      for (const delta of [0, 0.5, -0.5, 1, -1]) {
        const along = center + room * delta;
        const x = line.vertical ? line.at : along,
          y = line.vertical ? along : line.at;
        const rect = { l: x - half - 3, r: x + half + 3, t: y - 15, b: y + 15 };
        let cost = delta === 0 ? 0 : Math.abs(delta) * 10;
        if (!room) cost += 40;
        if (
          reserved.some(
            (o) => o.l < rect.r && o.r > rect.l && o.t < rect.b && o.b > rect.t,
          )
        )
          cost += 500;
        for (const other of runs) {
          if (other.id === id) continue;
          const [l, r, t, b] = other.vertical
            ? [rect.l, rect.r, rect.t, rect.b]
            : [rect.t, rect.b, rect.l, rect.r];
          if (other.at > l && other.at < r && other.high > t && other.low < b)
            cost += 70;
        }
        if (cost < best) {
          best = cost;
          chosen = rect;
          path.labelX = x;
          path.labelY = y;
        }
        if (!cost || !room) break;
      }
      if (!best) break;
    }
    if (chosen) reserved.push(chosen);
  }
}
