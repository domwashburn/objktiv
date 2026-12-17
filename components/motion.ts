import type { Camera, Motion, Sample } from "../activity";

// Monotone cubic Hermite interpolation rounds turns without carrying the
// pointer beyond a reversal. Tangents use the actual sender sample times.
function slope(left: number, right: number) {
  return left * right <= 0 ? 0 : (2 * left * right) / (left + right);
}
export function interpolate(points: Sample[], time: number): Camera {
  let i = 0;
  while (i < points.length - 2 && points[i + 1][0] < time) i++;
  const a = points[i],
    b = points[i + 1];
  if (!b) return { x: a[1], y: a[2], zoom: a[3] };
  const before = points[i - 1],
    after = points[i + 2];
  const dt = b[0] - a[0],
    t = Math.min(1, Math.max(0, (time - a[0]) / dt));
  function component(k: number) {
    const delta = (b[k] - a[k]) / dt;
    const m = before
      ? slope((a[k] - before[k]) / (a[0] - before[0]), delta)
      : delta;
    const n = after
      ? slope(delta, (after[k] - b[k]) / (after[0] - b[0]))
      : delta;
    return (
      a[k] +
      (b[k] - a[k]) * t * t * (3 - 2 * t) +
      dt * t * (1 - t) * ((1 - t) * m - t * n)
    );
  }
  return { x: component(1), y: component(2), zoom: component(3) };
}

// Map the presenter's monotonic clock into the local frame clock. A small
// playback window absorbs network jitter without building up a queue.
export class MotionPath {
  private points: Sample[] = [];
  private offset = 0;
  private sent = -1;
  private time = -Infinity;
  push(packet: Motion, now: number) {
    if (packet.sent <= this.sent) return;
    const offset = now - packet.sent;
    if (
      this.sent < 0 ||
      packet.sent - this.sent > 250 ||
      Math.abs(offset - this.offset) > 160
    ) {
      this.offset = offset;
      this.points = [];
      this.time = -Infinity;
    } else this.offset = Math.min(offset, this.offset + 0.5);
    this.sent = packet.sent;
    for (const p of packet.points)
      if (!this.points.length || p[0] > this.points[this.points.length - 1][0])
        this.points.push(p);
    this.points = this.points.slice(-24);
  }
  read(now: number, scale = 1) {
    const last = this.points.length - 1;
    const [end, x, y, zoom] = this.points[last];
    this.time = Math.max(this.time, now - this.offset - 51);
    const ahead = this.time - end;
    const point = interpolate(this.points, this.time);
    // Bridge a late frame only when speed and direction are consistent.
    // Limit any projection to 20 ms and 10 screen pixels. If motion stops,
    // settle back to the exact endpoint without a new network message.
    if (last >= 2 && ahead > 0 && ahead < 50 && this.sent - end < 22) {
      const [t0, x0, y0, z0] = this.points[last - 2],
        [t1, x1, y1, z1] = this.points[last - 1];
      const vx = (x - x1) / (end - t1),
        vy = (y - y1) / (end - t1);
      const speed = Math.hypot(vx, vy);
      const dvx = vx - (x1 - x0) / (t1 - t0),
        dvy = vy - (y1 - y0) / (t1 - t0);
      const delta = Math.hypot(dvx, dvy);
      if (speed > 0 && delta < speed * 0.55 && zoom === z1 && z1 === z0) {
        const dt =
          Math.min(20, ahead, 10 / (speed * (zoom || scale))) *
          Math.min(1, (50 - ahead) / 30);
        // A quadratic through the last three samples keeps a curved
        // gesture turning through the gap instead of projecting a chord.
        const curve = Math.min(1, (dt + end - t1) / (end - t0));
        const dx = (vx + dvx * curve) * dt,
          dy = (vy + dvy * curve) * dt;
        const limit = Math.min(1, 10 / (Math.hypot(dx, dy) * (zoom || scale)));
        point.x += dx * limit;
        point.y += dy * limit;
        return { point, done: false };
      }
    }
    return { point, done: ahead >= 0 };
  }
}
