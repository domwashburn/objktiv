import { useEffect, useRef, useState } from "react";
import { ArrowRight, GripVertical, Waypoints } from "lucide-react";
import type { Context } from "../main";
import s from "./SidebarDrag.module.scss";

type Point = { x: number; y: number };
type Gesture = {
  pointer: number;
  start: Point;
  source: HTMLElement;
  id: string;
  kind: "link" | "section" | "object";
  active: boolean;
};
type Drop = {
  node: HTMLElement;
  section: string;
  target?: string;
  edge: "before" | "after" | "inside" | "link";
};
type Guide = {
  point: Point;
  railRight?: number;
  title: string;
  destination?: string;
  path?: string;
  start?: Point;
  end?: Point;
};
type Props = {
  c: Context;
  reorder: (from: string, to: string, after: boolean) => void;
  move: (id: string, section: string, target?: string, after?: boolean) => void;
};
function pick(g: Gesture, point: Point): Drop | undefined {
  const hit = document.elementFromPoint(point.x, point.y);
  if (g.kind === "link") {
    const node = hit?.closest<HTMLElement>("[data-connect-id]");
    const target = node?.dataset.connectId;
    if (node && target && target !== g.id)
      return { node, target, section: "", edge: "link" };
    return;
  }
  const list = hit?.closest<HTMLElement>("[data-sidebar-list]");
  if (!list) return;
  const groups = Array.from(
    list.querySelectorAll<HTMLElement>("[data-group-name]"),
  );
  const group =
    groups.find((x) => point.y < x.getBoundingClientRect().bottom) ??
    groups.at(-1);
  if (!group) return;
  const section = group.dataset.groupName!;
  if (g.kind === "section") {
    if (section === g.id) return;
    const rect = group.getBoundingClientRect();
    const header =
      group
        .querySelector<HTMLElement>("[data-group-header]")
        ?.getBoundingClientRect() ?? rect;
    const after =
      !!section &&
      point.y >
        (point.y <= header.bottom
          ? header.top + header.height / 2
          : rect.top + rect.height / 2);
    return { node: group, section, edge: after ? "after" : "before" };
  }
  const node = hit?.closest<HTMLElement>("[data-connect-id]");
  const target = node?.dataset.connectId;
  if (node && target) {
    if (target === g.id) return;
    const rect = node.getBoundingClientRect();
    return {
      node,
      target,
      section,
      edge: point.y > rect.top + rect.height / 2 ? "after" : "before",
    };
  }
  return { node: group, section, edge: "inside" };
}

// Start the wire at a card edge, or bend it around the text of two rail rows.
function cable(
  source: HTMLElement,
  target: HTMLElement | undefined,
  point: Point,
) {
  const a = source.getBoundingClientRect(),
    b = target?.getBoundingClientRect();
  const rail = source.hasAttribute("data-rail-item");
  const both = rail && (!target || target.hasAttribute("data-rail-item"));
  const right =
    both || (b ? b.left + b.width / 2 : point.x) >= a.left + a.width / 2;
  const start = {
    x: right ? a.right - 6 : a.left + 6,
    y: a.top + a.height / 2,
  };
  const end = b
    ? { x: both || !right ? b.right - 6 : b.left + 6, y: b.top + b.height / 2 }
    : point;
  const dx =
    Math.min(
      180,
      Math.max(
        34,
        Math.abs(end.x - start.x) * 0.48,
        Math.abs(end.y - start.y) * 0.28,
      ),
    ) * (right ? 1 : -1);
  const path =
    "M" +
    start.x +
    " " +
    start.y +
    " C" +
    (start.x + dx) +
    " " +
    start.y +
    " " +
    (end.x + (both ? dx : -dx)) +
    " " +
    end.y +
    " " +
    end.x +
    " " +
    end.y;
  return { path, start, end };
}

export function SidebarDrag(props: Props) {
  const latest = useRef(props);
  latest.current = props;
  const [guide, show] = useState<Guide>();
  useEffect(() => {
    let g: Gesture | undefined;
    let drop: Drop | undefined;
    let suppress = false;
    let scroll = 0;
    function reset() {
      cancelAnimationFrame(scroll);
      if (g) {
        delete g.source.dataset.dragging;
        if (g.source.hasPointerCapture(g.pointer))
          g.source.releasePointerCapture(g.pointer);
      }
      if (drop) delete drop.node.dataset.drop;
      g = undefined;
      drop = undefined;
      show(undefined);
    }
    function down(e: PointerEvent) {
      suppress = false;
      if (
        e.button !== 0 ||
        !e.isPrimary ||
        e.pointerType === "touch" ||
        !(e.target instanceof Element) ||
        e.target.closest("input,textarea,select,dialog,[contenteditable=true]")
      )
        return;
      const linking = e.metaKey || e.ctrlKey;
      const source = e.target.closest<HTMLElement>(
        linking ? "[data-connect-id]" : "[data-move-section],[data-rail-item]",
      );
      if (!source) return;
      const id = source.dataset.connectId || source.dataset.moveSection;
      if (!id) return;
      if (linking) {
        e.preventDefault();
        e.stopPropagation();
      }
      source.setPointerCapture(e.pointerId);
      g = {
        pointer: e.pointerId,
        source,
        id,
        kind: linking
          ? "link"
          : source.hasAttribute("data-move-section")
            ? "section"
            : "object",
        start: { x: e.clientX, y: e.clientY },
        active: false,
      };
    }
    function draw(point: Point) {
      if (!g) return;
      const { c } = latest.current;
      if (drop) delete drop.node.dataset.drop;
      drop = pick(g, point);
      if (drop) drop.node.dataset.drop = drop.edge;
      const objectName = (id: string) =>
        c.m.objects.find((o) => o.id === id)?.name || "Untitled";
      show({
        point,
        railRight: g.source.closest("aside")?.getBoundingClientRect().right,
        title: g.kind === "section" ? g.id : objectName(g.id),
        destination:
          g.kind === "link"
            ? drop?.target
              ? objectName(drop.target)
              : "Drop on an object"
            : (drop?.section ?? undefined) === ""
              ? "Unassigned"
              : drop?.section,
        ...(g.kind === "link" ? cable(g.source, drop?.node, point) : {}),
      });
      cancelAnimationFrame(scroll);
      const list = document.querySelector<HTMLElement>("[data-sidebar-list]");
      const box = list?.getBoundingClientRect();
      if (
        !list ||
        !box ||
        point.x < box.left ||
        point.x > box.right ||
        point.y < box.top ||
        point.y > box.bottom
      )
        return;
      const step =
        point.y < box.top + 30 ? -8 : point.y > box.bottom - 30 ? 8 : 0;
      if (step)
        scroll = requestAnimationFrame(() => {
          const prev = list.scrollTop;
          list.scrollTop += step;
          if (list.scrollTop !== prev) draw(point);
        });
    }
    function move(e: PointerEvent) {
      if (!g || e.pointerId !== g.pointer) return;
      if (
        !g.active &&
        Math.hypot(e.clientX - g.start.x, e.clientY - g.start.y) < 5
      )
        return;
      g.active = true;
      suppress = true;
      g.source.dataset.dragging = g.kind;
      e.preventDefault();
      e.stopPropagation();
      draw({ x: e.clientX, y: e.clientY });
    }
    function up(e: PointerEvent) {
      if (!g || g.pointer !== e.pointerId) return;
      const { active, kind, id } = g;
      const dest = active ? pick(g, { x: e.clientX, y: e.clientY }) : undefined;
      if (kind === "link") suppress = true;
      reset();
      if (!dest) return;
      const { c, reorder, move } = latest.current;
      if (kind === "link" && dest.target) c.connect(id, dest.target);
      else if (kind === "section")
        reorder(id, dest.section, dest.edge === "after");
      else if (kind === "object")
        move(id, dest.section, dest.target, dest.edge === "after");
    }
    function intercept(e: MouseEvent) {
      if (suppress && e.detail) {
        e.preventDefault();
        e.stopPropagation();
        suppress = false;
      }
    }
    function escape(e: KeyboardEvent) {
      if (g && e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        suppress = true;
        reset();
      }
    }
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", reset, true);
    window.addEventListener("blur", reset);
    window.addEventListener("keydown", escape, true);
    window.addEventListener("click", intercept, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", reset, true);
      window.removeEventListener("blur", reset);
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("click", intercept, true);
      reset();
    };
  }, []);
  if (!guide) return null;
  const { point, path, start, end, destination } = guide;
  return (
    <div className={s.overlay} aria-hidden>
      {path && start && end && (
        <svg width="100%" height="100%">
          <path d={path} fill="none" stroke="#13142e55" strokeWidth="6" />
          <path d={path} fill="none" stroke="#28e5ec" strokeWidth="3" />
          {[start, end].map(({ x, y }, i) => (
            <circle
              key={i}
              cx={x}
              cy={y}
              r={i ? 6 : 4}
              fill="#151931"
              stroke="#28e5ec"
              strokeWidth="2.5"
            />
          ))}
        </svg>
      )}
      <div
        className={s.label}
        style={{
          left: Math.min(
            Math.max(point.x + 20, (guide.railRight ?? 0) + 32),
            innerWidth - 300,
          ),
          top: point.y > innerHeight - 66 ? point.y - 50 : point.y + 20,
        }}
      >
        {path ? <Waypoints /> : <GripVertical />}
        <span>{guide.title}</span>
        {destination && (
          <>
            <ArrowRight />
            <span>{destination}</span>
          </>
        )}
      </div>
    </div>
  );
}
