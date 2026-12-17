import { useRef, useLayoutEffect } from "react";
import { EdgeLabelRenderer, useStore, useStoreApi } from "@xyflow/react";
import { PointerMotion } from "./pointerMotion";
import { useActivity, type Activity, type Peer, type Point } from "../activity";
import { identityColor, identityInk } from "../identity";
import type { Context } from "../main";
import { cardWidth, cardHeight } from "../collision";
import type { Obj, Model } from "../model";
import { resizeFrame } from "../sections";
import s from "./Live.module.scss";

export function framePreview(model: Model, peers: Peer[]) {
  for (const { action: a } of peers) {
    if (a?.kind !== "frame") continue;
    const saved = model.frames.find((f) => f.name === a.id);
    if (!saved) continue;
    const f = { ...saved, x: a.x, y: a.y, width: a.width, height: a.height };
    if (a.resize) model = resizeFrame(model, f, a.compact);
    else
      model = {
        ...model,
        frames: model.frames.map((t) => (t === saved ? f : t)),
        objects: model.objects.map((o) =>
          o.section === a.id
            ? { ...o, x: o.x + a.x - saved.x, y: o.y + a.y - saved.y }
            : o,
        ),
      };
  }
  return model;
}
function Cursor({
  channel,
  peer,
  source,
  zoom,
  color,
}: {
  channel: Activity;
  peer: Peer;
  source?: Obj;
  zoom: number;
  color: string;
}) {
  const { email, key } = peer;
  const node = useRef<HTMLDivElement>(null);
  const line = useRef<SVGLineElement>(null);
  const store = useStoreApi();
  useLayoutEffect(() => {
    const cursor = node.current!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let track: PointerMotion | undefined;
    let frame = 0,
      fade = 0;
    function place(p: Point) {
      if (line.current) {
        line.current.setAttribute("x2", String(p.x));
        line.current.setAttribute("y2", String(p.y));
      }
      channel.position(key, p);
      cursor.style.translate = p.x + "px " + p.y + "px";
    }
    function draw() {
      frame = 0;
      if (!track) return;
      const { point, done } = track.read(performance.now());
      place(point);
      if (!done) frame = requestAnimationFrame(draw);
    }
    const stop = channel.track(key, ({ cursor: position, pointerMotion }) => {
      if (!position) return;
      clearTimeout(fade);
      cursor.style.opacity = "1";
      fade = window.setTimeout(() => (cursor.style.opacity = "0"), 3850);
      if (pointerMotion && !reduced.matches) {
        track ??= new PointerMotion();
        track.push(
          pointerMotion,
          performance.now(),
          store.getState().transform[2],
        );
      } else if (
        reduced.matches ||
        !track?.finish(position, performance.now())
      ) {
        track = undefined;
        place(position);
        return;
      }
      if (!frame) draw();
    });
    return () => {
      stop();
      clearTimeout(fade);
      cancelAnimationFrame(frame);
    };
  }, [channel, key, store]);
  return (
    <>
      {source && peer.cursor && (
        <svg className={s.line}>
          <line
            ref={line}
            x1={source.x + cardWidth / 2}
            y1={source.y + cardHeight(source, zoom < 0.55) / 2}
            x2={peer.cursor.x}
            y2={peer.cursor.y}
            stroke={color}
            strokeWidth={2 / zoom}
            strokeDasharray="6 4"
          />
        </svg>
      )}
      <div
        ref={node}
        className={s.cursor}
        data-cursor={email}
        style={{ scale: 1 / zoom }}
      >
        <svg viewBox="0 0 20 24">
          <path
            d="M2 2L17 15L10 15L6 21Z"
            fill={color}
            stroke="white"
            strokeLinejoin="round"
          />
        </svg>
        <span style={{ background: color, color: identityInk(color) }}>
          {email.split("@")[0]}
        </span>
      </div>
    </>
  );
}
export function Cursors({ c, byId }: { c: Context; byId: Map<string, Obj> }) {
  const zoom = useStore((st) => st.transform[2]);
  const peers = useActivity(c.room?.activity, "cursors");
  return (
    <EdgeLabelRenderer>
      {peers.map((p) => {
        const color = c.live.colors?.[p.email] ?? identityColor(p.email);
        const { action: a, cursor } = p;
        const o = a && byId.get(a.id);
        const link = a && c.m.links.find((l) => l.id === a.id);
        const anchor = o ?? (link && byId.get(link.source));
        const selected = p.selected && byId.get(p.selected);
        const label = p.email.split("@")[0];
        return (
          <div key={p.key} className={s.peer} style={{ color }}>
            {a?.kind === "create" && !o && (
              <div
                className={s.ghost}
                data-draft={p.email}
                style={{ left: a.x, top: a.y, width: cardWidth }}
              >
                <small>{label} adding an object</small>
                <strong>{a.name || "Untitled"}</strong>
                {a.definition}
              </div>
            )}
            {selected && !a && (
              <span
                data-selection={p.email}
                className={s.editing}
                style={{
                  left: selected.x,
                  top: selected.y,
                  transform: "scale(" + 1 / zoom + ") translateY(-110%)",
                  background: color,
                  color: identityInk(color),
                }}
              >
                {label}
              </span>
            )}
            {a && anchor && (a.kind === "record" || a.kind === "text") && (
              <span
                className={s.editing}
                style={{
                  left: anchor.x,
                  top: anchor.y,
                  transform: "scale(" + 1 / zoom + ") translateY(-110%)",
                  background: color,
                  color: identityInk(color),
                }}
              >
                {label} editing{a.kind === "text" ? " " + a.field : ""}
                {a.kind === "text" && !["name", "definition"].includes(a.field)
                  ? " · " + a.text
                  : ""}
              </span>
            )}
            {cursor && !p.laser && c.room && (
              <Cursor
                channel={c.room.activity}
                peer={p}
                source={a?.kind === "connect" ? o : undefined}
                zoom={zoom}
                color={color}
              />
            )}
          </div>
        );
      })}
    </EdgeLabelRenderer>
  );
}
