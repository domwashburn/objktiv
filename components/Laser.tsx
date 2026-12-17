import { useLayoutEffect, useRef } from "react";
import { useStore } from "@xyflow/react";
import { PointerMotion } from "./pointerMotion";
import {
  useActivity,
  type Activity,
  type Point,
  type Motion,
} from "../activity";
import { createTrail } from "./laserTrail";
import s from "./Live.module.scss";

const lifetime = 125;
type Sample = Point & { time: number };
type Beam = {
  tip: Point;
  path: Sample[];
  last: number;
  track?: PointerMotion;
  transform?: number[];
  target: Point;
  dot?: HTMLElement;
};

function animate(host: HTMLDivElement) {
  const beams = new Map<string, Beam>();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let renderer: ReturnType<typeof createTrail> | undefined;
  let frame = 0;
  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function positionAt({ track, transform, target }: Beam, now: number) {
    if (!track || !transform || reduced.matches) return target;
    const [x, y, z] = transform;
    const { point, done } = track.read(now);
    if (!done) schedule();
    return { x: x + z * point.x, y: y + z * point.y };
  }
  function draw() {
    frame = 0;
    const now = performance.now();
    const width = host.clientWidth,
      height = host.clientHeight;
    if (!width || !height) return;
    renderer?.begin(width, height);
    for (const beam of beams.values()) {
      const { dot, tip, path } = beam;
      const position = positionAt(beam, now);
      const next = { ...position, time: now };
      if (dot)
        dot.style.transform =
          "translate3d(" + next.x + "px," + next.y + "px,0)";

      while (path.length && now - path[0].time >= lifetime) path.shift();
      if (!reduced.matches && (tip.x !== next.x || tip.y !== next.y)) {
        if (!path.length) path.push({ ...tip, time: now });
        path.push(next);
      }
      beam.tip = next;
      if (path.length < 2) continue;
      if (!renderer) {
        renderer = createTrail(host);
        renderer.begin(width, height);
      }
      // Round joins at display resolution. Use midpoint quadratic curves
      // so adjacent pieces have the same tangent, including at low frame rates.
      let from: Point = path[0];
      for (let i = 1; i < path.length; i++) {
        const b = path[i],
          c = path[i + 1];
        const strength = Math.max(0, 1 - (now - path[i - 1].time) / lifetime);
        if (!c) {
          renderer.line(from, b, strength);
          break;
        }
        const to = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
        const a = from;
        const steps = Math.min(
          6,
          Math.ceil(
            Math.sqrt(Math.hypot(a.x - 2 * b.x + to.x, a.y - 2 * b.y + to.y)),
          ) || 1,
        );
        for (let j = 1; j <= steps; j++) {
          const t = j / steps,
            u = 1 - t;
          const point = {
            x: u * u * a.x + 2 * t * u * b.x + t * t * to.x,
            y: u * u * a.y + 2 * t * u * b.y + t * t * to.y,
          };
          renderer.line(from, point, strength);
          from = point;
        }
      }
    }
  }
  function move(
    key: string,
    target: Point,
    dot?: HTMLElement,
    motion?: Motion,
    transform?: number[],
  ) {
    let beam = beams.get(key);
    const now = performance.now();
    if (
      beam &&
      beam.dot === dot &&
      beam.target.x === target.x &&
      beam.target.y === target.y &&
      !motion &&
      !beam.track
    )
      return;
    if (
      !beam ||
      beam.dot !== dot ||
      now - beam.last > 250 ||
      Math.hypot(target.x - beam.tip.x, target.y - beam.tip.y) > 480
    ) {
      beam = { target, tip: target, dot, last: now, path: [] };
      beams.set(key, beam);
    }
    beam.last = now;
    beam.target = target;
    beam.transform = transform;
    if (motion && !reduced.matches) {
      beam.track ??= new PointerMotion();
      beam.track.push(motion, now, transform![2]);
    } else if (
      !transform ||
      reduced.matches ||
      !beam.track?.finish(
        {
          x: (target.x - transform[0]) / transform[2],
          y: (target.y - transform[1]) / transform[2],
        },
        now,
      )
    )
      beam.track = undefined;
    // The tip can move immediately without waiting for the trail pass.
    if (dot && key !== "local") {
      const p = positionAt(beam, now);
      dot.style.transform = "translate3d(" + p.x + "px," + p.y + "px,0)";
    }
    schedule();
  }
  return {
    move,
    remove(key: string) {
      const dot = beams.get(key)?.dot;
      if (dot) dot.style.transform = "";
      if (beams.delete(key)) schedule();
    },
    keys: () => beams.keys(),
    dispose() {
      cancelAnimationFrame(frame);
      renderer?.dispose();
    },
  };
}

export function LaserLayer({
  active,
  channel,
}: {
  active: boolean;
  channel?: Activity;
}) {
  const host = useRef<HTMLDivElement>(null);
  const remote = useRef<HTMLDivElement>(null);
  const animator = useRef<ReturnType<typeof animate>>(undefined);
  const peers = useActivity(channel, "lasers");
  const [x, y, zoom] = useStore((st) => st.transform);
  useLayoutEffect(() => {
    const instance = (animator.current = animate(host.current!));
    return () => instance.dispose();
  }, []);
  useLayoutEffect(() => {
    const instance = animator.current!;
    for (const key of instance.keys()) {
      if (key === "local" ? !active : !peers.some((p) => p.key === key))
        instance.remove(key);
    }
    peers.forEach((p, i) =>
      instance.move(
        p.key,
        { x: x + p.cursor!.x * zoom, y: y + p.cursor!.y * zoom },
        remote.current!.children[i] as HTMLElement,
        p.motion,
        [x, y, zoom],
      ),
    );
  });
  return (
    <>
      {active && (
        <div
          className={s.surface}
          data-laser-surface=""
          onPointerMove={(e) => {
            const dot = e.currentTarget.firstElementChild as HTMLElement;
            if (e.pointerType === "mouse") dot.style.transform = "";
            animator.current!.move(
              "local",
              { x: e.nativeEvent.offsetX, y: e.nativeEvent.offsetY },
              e.pointerType === "mouse" ? undefined : dot,
            );
          }}
          onPointerLeave={() => animator.current!.remove("local")}
        >
          <div className={s.dot} />
        </div>
      )}
      <div ref={host} className={s.trails} />
      <div ref={remote} className={s.beam}>
        {peers.map((p) => (
          <div key={p.key} data-laser={p.email} className={s.dot} />
        ))}
      </div>
    </>
  );
}
