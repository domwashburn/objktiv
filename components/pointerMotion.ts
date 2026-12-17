import type { Motion, Point, Sample } from "../activity";
import { interpolate } from "./motion.ts";

// Play the original timestamps just behind the newest packet. This covers
// most of a batch interval, leaving a short, bounded gap to predict.
const playback = 62;
const correction = 54;
// Fit the curve once per packet, in sender time. Reject noisy estimates
// on sudden changes of direction or speed.
function fit(points: Sample[], scale: number) {
  const last = points.length - 1;
  const [t, x, y] = points[last];
  if (!last) return;
  // Ignore very short intervals: coordinate rounding dominates the velocity.
  let i = last - 1;
  while (i > 0 && t - points[i][0] < 14) i--;
  const [t1, x1, y1] = points[i];
  if (t - t1 > 110 || t - t1 < 6) return;
  const vx = (x - x1) / (t - t1),
    vy = (y - y1) / (t - t1);
  const speed = Math.hypot(vx, vy);
  if (speed * scale < 0.05) return;
  // If a bend is too sharp for a reliable arc, coast for at most one frame.
  const coast = {
    omega: 0,
    vx,
    vy,
    span: t - t1,
    steady: false,
    lead: Math.min(18, 9 / (speed * scale)),
  };
  if (!i) return coast;
  let j = i - 1;
  while (j > 0 && t1 - points[j][0] < 14) j--;
  const [t0, x0, y0] = points[j];
  if (t - t0 > 160) return coast;
  const ux = (x1 - x0) / (t1 - t0),
    uy = (y1 - y0) / (t1 - t0);
  const prior = Math.hypot(ux, uy);
  const turn = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  if (Math.abs(turn) > 0.85 || Math.abs(speed - prior) > 0.4 * speed)
    return coast;
  // The two chord directions are measured at their time midpoints.
  // Integrate that turning rate only briefly and only on consistent sweeps.
  const omega = Math.abs(turn) < 0.04 ? 0 : (2 * turn) / (t - t0);
  const steady =
    !omega && speed * scale < 0.65 && Math.abs(prior - speed) < speed * 0.14;
  return {
    ...coast,
    omega,
    steady,
    lead: steady
      ? Math.min(78, 32 / (speed * scale))
      : Math.min(42, 37 / (speed * scale)),
  };
}

function project(
  curve: NonNullable<ReturnType<typeof fit>>,
  end: Sample,
  dt: number,
) {
  const [, x, y] = end;
  const { omega, vx, vy, span } = curve;
  const angle = (omega * (dt + span)) / 2;
  const distance = omega
    ? (span * Math.sin((omega * dt) / 2)) / Math.sin((omega * span) / 2)
    : dt;
  return {
    x: x + distance * (vx * Math.cos(angle) - vy * Math.sin(angle)),
    y: y + distance * (vx * Math.sin(angle) + vy * Math.cos(angle)),
  };
}

export class PointerMotion {
  private points: Sample[] = [];
  private sent = -1;
  private offset = 0;
  private curve?: ReturnType<typeof fit>;
  private time = 0;
  private clock = 0;
  private delay = playback;
  private shown?: Point;
  private error?: Point & { at: number };
  private stopped = false;

  push(packet: Motion, now: number, scale: number) {
    if (packet.sent <= this.sent) return;
    const offset = now - packet.sent;
    const reset =
      this.sent < 0 ||
      packet.sent - this.sent > 300 ||
      Math.abs(offset - this.offset) > 200;
    const wasAhead = this.time > (this.points.at(-1)?.[0] ?? Infinity);
    if (reset) {
      this.points = [];
      this.offset = offset;
      this.clock = now;
      this.delay = playback;
      this.time = Math.max(packet.points[0][0], packet.sent - playback);
      this.error = undefined;
    } else this.offset = Math.min(offset, this.offset + 1);
    this.sent = packet.sent;
    for (const p of packet.points)
      if (!this.points.length || p[0] > this.points.at(-1)![0])
        this.points.push(p);
    this.points = this.points.slice(-16);
    const end = this.points.at(-1)![0];
    this.stopped = this.sent - end > 26;
    this.curve = this.stopped ? undefined : fit(this.points, scale);
    if (!reset && wasAhead) {
      // Replace the prediction with the real path at the same instant. Ease
      // only the small spatial error instead of accelerating the whole path.
      this.time = Math.min(this.time, end);
      this.correct(now);
    }
  }

  finish(target: Point, now: number) {
    const end = this.points.at(-1);
    if (
      !end ||
      Math.abs(end[1] - target.x) > 1e-6 ||
      Math.abs(end[2] - target.y) > 1e-6
    )
      return false;
    this.stopped = true;
    this.curve = undefined;
    if (this.time > end[0]) {
      this.time = end[0];
      this.correct(now);
    }
    return true;
  }

  private correct(now: number) {
    if (!this.shown) return;
    const exact = interpolate(this.points, this.time);
    this.error = {
      x: this.shown.x - exact.x,
      y: this.shown.y - exact.y,
      at: now,
    };
  }

  read(now: number) {
    const last = this.points.at(-1)!;
    const elapsed = Math.max(0, now - this.clock);
    this.clock = now;
    if (!this.stopped && now - this.offset - this.sent > 210)
      this.finish({ x: last[1], y: last[2] }, now);
    // A steady sweep is safe to show sooner. Change the delay gradually
    // so moving into or out of a turn cannot cause a visible jump.
    const desired = this.curve?.steady ? 24 : playback;
    this.delay += Math.min(
      elapsed * 0.17,
      Math.max(-elapsed * 0.17, desired - this.delay),
    );
    const target = now - this.offset - this.delay;
    // Let an overdue batch catch up gradually. Never rewind the playhead or
    // turn a single late message into a burst of fast frames.
    const limit = last[0] + (this.curve?.lead ?? 0);
    this.time = Math.min(
      limit,
      Math.max(
        this.time,
        target - 80,
        Math.min(target, this.time + elapsed * 1.25),
      ),
    );
    const point =
      this.curve && this.time > last[0]
        ? project(this.curve, last, this.time - last[0])
        : interpolate(this.points, this.time);
    if (this.error) {
      const remaining = Math.max(0, 1 - (now - this.error.at) / correction);
      point.x += this.error.x * remaining * remaining;
      point.y += this.error.y * remaining * remaining;
      if (!remaining) this.error = undefined;
    }
    this.shown = point;
    return { point, done: !this.error && !this.curve && this.time >= last[0] };
  }
}
