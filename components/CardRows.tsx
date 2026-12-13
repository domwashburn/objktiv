import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { GripVertical } from "lucide-react";
import s from "./CardSections.module.scss";

type Drag = {
  pointer: number;
  from: number;
  to: number;
  start: number;
  height: number;
  delta: number;
};

function shift({ from, to, delta, height }: Drag, index: number) {
  if (index === from) return delta;
  if (index > from && index <= to) return -height;
  if (index < from && index >= to) return height;
  return 0;
}

export function CardRows<T extends { id: string; name: string }>({
  title,
  rows,
  reorder,
  children,
}: {
  title: string;
  rows: T[];
  reorder: (rows: T[]) => void;
  children: (row: T) => ReactNode;
}) {
  const list = useRef<HTMLUListElement>(null);
  const count = useRef(rows.length);
  const [drag, setDrag] = useState<Drag>();
  const frame = useRef(0);
  useLayoutEffect(() => {
    const el = list.current!;
    if (rows.length > count.current) el.scrollTop = el.scrollHeight;
    count.current = rows.length;
    return () => cancelAnimationFrame(frame.current);
  }, [rows.length]);

  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= rows.length) return;
    const next = [...rows];
    next.splice(to, 0, ...next.splice(from, 1));
    reorder(next);
  }
  function cancel() {
    cancelAnimationFrame(frame.current);
    setDrag(undefined);
  }
  // Measure in the list's untransformed coordinates, even on a zoomed canvas.
  // Only commit once, on release, so a whole drag is a single undo step.
  function preview(start: Drag, y: number) {
    cancelAnimationFrame(frame.current);
    const el = list.current!;
    const rect = el.getBoundingClientRect();
    const scale = rect.height / el.offsetHeight;
    const local = (y - rect.top) / scale;
    const step = local < 14 ? -5 : local > el.clientHeight - 14 ? 5 : 0;
    if (step) {
      const prev = el.scrollTop;
      el.scrollTop += step;
      if (el.scrollTop !== prev)
        frame.current = requestAnimationFrame(() => preview(start, y));
    }
    const items = Array.from(el.children) as HTMLElement[];
    const current = items[start.from];
    const delta = Math.max(
      -current.offsetTop,
      Math.min(
        local + el.scrollTop - start.start,
        el.scrollHeight - current.offsetTop - start.height,
      ),
    );
    const top = current.offsetTop + delta;
    let to = start.from;
    while (
      delta < 0 &&
      to > 0 &&
      top < items[to - 1].offsetTop + items[to - 1].offsetHeight / 2
    )
      to--;
    while (
      delta > 0 &&
      to < items.length - 1 &&
      top + start.height >
        items[to + 1].offsetTop + items[to + 1].offsetHeight / 2
    )
      to++;
    setDrag({ ...start, delta, to });
  }
  return (
    <ul ref={list} className={s.rows} aria-label={title} data-dragging={!!drag}>
      {rows.map((row, i) => (
        <li
          key={row.id}
          className={s.row}
          data-moving={drag?.from === i}
          style={drag && { transform: `translateY(${shift(drag, i)}px)` }}
        >
          {rows.length > 1 && (
            <button
              className={s.grip}
              aria-label={"Reorder " + row.name}
              title="Drag or use ↑ ↓ to reorder"
              aria-keyshortcuts="ArrowUp ArrowDown"
              onPointerDown={(e) => {
                if (!e.isPrimary || e.button !== 0) return;
                e.stopPropagation();
                const handle = e.currentTarget;
                handle.focus({ preventScroll: true });
                handle.setPointerCapture(e.pointerId);
                const el = list.current!;
                const rect = el.getBoundingClientRect();
                setDrag({
                  pointer: e.pointerId,
                  from: i,
                  to: i,
                  height: handle.parentElement!.offsetHeight,
                  start:
                    ((e.clientY - rect.top) * el.offsetHeight) / rect.height +
                    el.scrollTop,
                  delta: 0,
                });
              }}
              onPointerMove={(e) => {
                if (drag?.pointer === e.pointerId) preview(drag, e.clientY);
              }}
              onPointerUp={(e) => {
                if (drag?.pointer !== e.pointerId) return;
                cancel();
                move(drag.from, drag.to);
              }}
              onLostPointerCapture={cancel}
              onBlur={cancel}
              onKeyDown={(e) => {
                if (drag && e.key === "Escape") {
                  e.preventDefault();
                  cancel();
                } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                  e.preventDefault();
                  e.stopPropagation();
                  if (drag) return;
                  const handle = e.currentTarget;
                  move(i, i + (e.key === "ArrowUp" ? -1 : 1));
                  requestAnimationFrame(() => {
                    const el = list.current;
                    const item = handle.parentElement;
                    if (!el || !item) return;
                    handle.focus({ preventScroll: true });
                    const bottom = item.offsetTop + item.offsetHeight;
                    if (item.offsetTop < el.scrollTop)
                      el.scrollTop = item.offsetTop;
                    else if (bottom > el.scrollTop + el.clientHeight)
                      el.scrollTop = bottom - el.clientHeight;
                  });
                }
              }}
            >
              <GripVertical aria-hidden />
            </button>
          )}
          {children(row)}
        </li>
      ))}
    </ul>
  );
}
