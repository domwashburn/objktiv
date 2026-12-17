import type { Peer } from "../activity";
import { changes, applyChanges } from "../changes";
import { ViewportPortal, useStore } from "@xyflow/react";
import {
  memo,
  useEffect,
  useRef,
  useState,
  useMemo,
  type PointerEvent,
} from "react";
import { Plus } from "lucide-react";
import { type Model } from "../model";
import { minHeight, minWidth, resizeFrame, type Frame } from "../sections";
import type { Context } from "../main";
import { Rename } from "./Rename";
import { containCards } from "../collision";
import s from "./ui.module.scss";

type Gesture = {
  start: Model;
  f: Frame;
  x: number;
  y: number;
  edge: string;
  draft?: Model;
};
export const Frames = memo(function Frames({
  preview,
  c,
  frames,
  destination,
  peers,
  hand,
}: {
  preview: (m?: Model) => void;
  c: Context;
  frames: Frame[];
  destination?: string;
  peers: Peer[];
  hand: boolean;
}) {
  const zoom = useStore((st) => st.transform[2]);
  const [active, setActive] = useState("");
  const [renaming, rename] = useState<string>();
  const gesture = useRef<Gesture | null>(null);
  function down(e: PointerEvent, f: Frame, edge: string) {
    if (hand || e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setActive(f.name);
    c.select("");
    const saved = c.m.frames.find((frame) => frame.name === f.name)!;
    gesture.current = {
      start: c.m,
      f: edge === "move" ? saved : containCards([saved], c.m.objects, false)[0],
      x: e.clientX,
      y: e.clientY,
      edge,
    };
  }
  function move(e: PointerEvent) {
    const g = gesture.current;
    if (!g) return;
    const { start, f, edge } = g;
    const dx = (e.clientX - g.x) / zoom,
      dy = (e.clientY - g.y) / zoom;
    if (!g.draft && Math.hypot(dx, dy) * zoom < 3) return;
    if (edge === "move") {
      g.draft = {
        ...start,
        frames: start.frames.map((t) =>
          t === f ? { ...f, x: f.x + dx, y: f.y + dy } : t,
        ),
        objects: start.objects.map((o) =>
          o.section === f.name ? { ...o, x: o.x + dx, y: o.y + dy } : o,
        ),
      };
    } else {
      const width = Math.max(
        minWidth,
        f.width + (edge.includes("w") ? -dx : edge.includes("e") ? dx : 0),
      );
      const height = Math.max(
        minHeight,
        f.height + (edge.includes("n") ? -dy : edge.includes("s") ? dy : 0),
      );
      g.draft = resizeFrame(
        start,
        {
          ...f,
          width,
          height,
          x: f.x + (edge.includes("w") ? f.width - width : 0),
          y: f.y + (edge.includes("n") ? f.height - height : 0),
        },
        zoom < 0.55,
      );
    }
    preview(g.draft);
    const next = g.draft.frames.find((t) => t.name === f.name)!;
    c.room?.activity.update({
      action: {
        kind: "frame",
        id: f.name,
        x: next.x,
        y: next.y,
        width: next.width,
        height: next.height,
        resize: edge !== "move",
        edge: edge !== "move" ? edge : undefined,
        compact: zoom < 0.55,
      },
    });
  }
  function finish(save: boolean) {
    const start = gesture.current?.start;
    const draft = gesture.current?.draft;
    gesture.current = null;
    if (!draft) return;
    preview(undefined);
    c.room?.activity.update({ action: undefined });
    if (save && start) {
      try {
        c.update(
          start === c.m ? draft : applyChanges(c.m, changes(start, draft)),
        );
      } catch {
        c.notify("This section changed during the drag. Try again.");
      }
    }
  }
  useEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape" && gesture.current) {
        event.preventDefault();
        finish(false);
      }
    };
    document.addEventListener("keydown", cancel);
    return () => document.removeEventListener("keydown", cancel);
  }, [c.room]);
  const counts = useMemo(() => {
    const totals = new Map<string, number>();
    for (const o of c.m.objects)
      totals.set(o.section, (totals.get(o.section) ?? 0) + 1);
    return totals;
  }, [c.m.objects]);
  const scale = Math.min(2.25, Math.max(0.75, 1 / zoom));
  return (
    <ViewportPortal>
      {frames.map((f) => {
        const text = peers.find(
          (p) =>
            p.action?.kind === "text" &&
            p.action.id === f.name &&
            p.action.field === "section",
        )?.action;
        const color = c.sectionColor(f.name);
        const count = counts.get(f.name) ?? 0;
        return (
          <div
            key={f.name}
            data-section={f.name}
            data-destination={destination === f.name || undefined}
            className={
              s.frame +
              " nopan nodrag " +
              (active === f.name ? s.highlight : "")
            }
            style={
              {
                left: f.x,
                top: f.y,
                width: f.width,
                height: f.height,
                "--tone": color,
              } as React.CSSProperties
            }
            onPointerMove={move}
            onLostPointerCapture={() => finish(false)}
            onPointerUp={() => finish(true)}
            onPointerCancel={() => finish(false)}
          >
            <div
              className={s.grip}
              style={{
                pointerEvents: hand ? "none" : "auto",
                width: (f.width - 18) / scale,
                transform: "scale(" + scale + ")",
              }}
              onPointerDown={(e) => down(e, f, "move")}
              onDoubleClick={() => {
                if (!c.readOnly) rename(f.name);
              }}
              title={
                c.readOnly ? undefined : "Drag section • Double-click to rename"
              }
            >
              <b />
              {renaming === f.name ? (
                <Rename
                  label="Section name"
                  value={f.name}
                  validate={(v) =>
                    v !== f.name && c.m.sections.includes(v)
                      ? "Section already exists"
                      : undefined
                  }
                  close={() => rename(undefined)}
                  save={(v) => c.section(f.name, v)}
                />
              ) : (
                <>
                  <strong>{text?.kind === "text" ? text.text : f.name}</strong>
                  <span>{count}</span>
                </>
              )}
              {!c.readOnly && zoom > 0.5 && (
                <button
                  title={"Add to " + f.name}
                  onPointerDown={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onClick={() => c.add(undefined, undefined, f.name)}
                >
                  <Plus />
                </button>
              )}
            </div>
            {!hand &&
              ["n", "s", "w", "e", "ne", "se", "nw", "sw"].map((edge) => (
                <div
                  key={edge}
                  data-resize={edge}
                  title={"Resize " + f.name}
                  className={s.resize}
                  style={{
                    cursor: edge + "-resize",
                    width: edge === "n" || edge === "s" ? "96%" : 12 * scale,
                    height: edge === "w" || edge === "e" ? "94%" : 12 * scale,
                    left: edge.includes("w")
                      ? 0
                      : edge.includes("e")
                        ? "100%"
                        : "50%",
                    top: edge.includes("n")
                      ? 0
                      : edge.includes("s")
                        ? "100%"
                        : "50%",
                  }}
                  onPointerDown={(e) => down(e, f, edge)}
                />
              ))}
          </div>
        );
      })}
    </ViewportPortal>
  );
});
