import { rowProps } from "./RowTools";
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

function scrollArea(list: HTMLUListElement): HTMLElement {
  // On cards the outer list scrolls. In the editor it's the pane or mobile wrapper.
  for (let el: HTMLElement | null = list; el; el = el.parentElement) {
    const overflow = getComputedStyle(el).overflowY;
    if (overflow === "auto" || overflow === "scroll") return el;
  }
  return list;
}

export function CardRows<T extends { id: string; name: string }>({
  title,
  rows,
  reorder,
  subrows,
  children,
}: {
  title: string;
  rows: T[];
  reorder?: (rows: T[]) => void;
  subrows?: (row: T) => ReactNode;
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
    reorder?.(next);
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
    // Sub-attributes share the parent's scroll area, but only move among siblings.
    const scroll = scrollArea(el);
    const bounds = scroll.getBoundingClientRect();
    const scale = bounds.height / scroll.offsetHeight;
    const cursor = (y - bounds.top) / scale;
    const step = cursor < 14 ? -5 : cursor > scroll.clientHeight - 14 ? 5 : 0;
    if (step) {
      const prev = scroll.scrollTop;
      scroll.scrollTop += step;
      if (scroll.scrollTop !== prev)
        frame.current = requestAnimationFrame(() => preview(start, y));
    }
    const local = (y - el.getBoundingClientRect().top) / scale;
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
    <ul
      data-rows
      ref={list}
      className={s.rows}
      aria-label={title}
      data-dragging={!!drag}
    >
      {rows.map((row, i) => {
        const content = (
          <>
            {reorder && rows.length > 1 && (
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
                    height: handle.closest("li")!.offsetHeight,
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
                      const item = handle.closest("li");
                      if (!el || !item) return;
                      handle.focus({ preventScroll: true });
                      if (scrollArea(el) !== el || subrows) {
                        handle.scrollIntoView({ block: "nearest" });
                        return;
                      }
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
          </>
        );
        const props = { ...rowProps(row.name), className: s.row };
        return (
          <li
            key={row.id}
            {...(subrows ? {} : props)}
            data-moving={drag?.from === i}
            style={drag && { transform: `translateY(${shift(drag, i)}px)` }}
          >
            {subrows ? (
              <>
                <div {...props}>{content}</div>
                {subrows(row)}
              </>
            ) : (
              content
            )}
          </li>
        );
      })}
    </ul>
  );
}
