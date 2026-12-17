import { strict as assert } from "node:assert";
import { PointerMotion } from "../components/pointerMotion.ts";

// Speed up, slow down and reverse on both axes. A uniform sweep or circle
// won't catch bursts of frames at packet boundaries.
const sample = (t) => [
  t,
  120 * Math.sin(t / 160) + 45 * Math.sin(t / 64),
  85 * Math.sin(t / 97) - 25 * Math.cos(t / 44),
  0,
];
const jitter = [0, 7, -12, 15, 2, 0, 6, -4, -5, 24, 2];
const packets = [];
let points = [],
  next = 0;
for (let sent = 0; sent <= 7200; sent += 72) {
  while (next <= sent) {
    points.push(sample(next));
    next += 16;
  }
  packets.push({
    arrival: sent + 65 + jitter[packets.length % jitter.length],
    motion: { sent, points },
  });
  points = [points.at(-1)];
}
const track = new PointerMotion();
const positions = [];
let i = 0;
for (let t = 80; t < 7200; t += 1000 / 60) {
  while (packets[i].arrival <= t) {
    const { motion, arrival } = packets[i++];
    track.push(motion, arrival, 1);
  }
  const { point } = track.read(t);
  if (t > 350) positions.push(point);
}
const acceleration = positions
  .slice(2)
  .map((p, j) =>
    Math.hypot(
      p.x - 2 * positions[j + 1].x + positions[j].x,
      p.y - 2 * positions[j + 1].y + positions[j].y,
    ),
  )
  .sort((a, b) => a - b);
const p95 = acceleration[Math.floor(acceleration.length * 0.95)];
const steps = positions
  .slice(1)
  .map((p, j) => Math.hypot(p.x - positions[j].x, p.y - positions[j].y));
const frozen = steps.filter((d) => d < 0.1).length;
console.log(
  "Variable-speed pointer, p95 change in frame displacement",
  p95.toFixed(1),
  "px, stationary frames",
  frozen,
  "of",
  steps.length,
);
assert.ok(p95 < 12);
assert.ok(frozen < steps.length * 0.05);
// A missing stop packet must not leave a projected point or an animation
// running forever. An older, reordered sample must not rewind the pointer.
const endpoint = packets[i - 1].motion.points.at(-1);
track.push(packets[i - 2].motion, 7250, 1);
track.read(7520);
const { point, done } = track.read(7800);
assert.ok(done);
assert.equal(point.x, endpoint[1]);
assert.equal(point.y, endpoint[2]);
