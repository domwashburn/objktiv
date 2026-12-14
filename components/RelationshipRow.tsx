import { ChevronRight, Waypoints } from "lucide-react";
import type { Context } from "../main";
import type { Link } from "../model";
import s from "./RelationshipRow.module.scss";

export function RelationshipRow({
  c,
  link,
  compact = false,
}: {
  c: Context;
  link: Link;
  compact?: boolean;
}) {
  const { id, source, target, label, direction } = link;
  const name = (key: string) =>
    c.m.objects.find((o) => o.id === key)?.name || "Untitled";
  const symbol =
    direction === "Reverse"
      ? "←"
      : direction === "Both"
        ? "↔"
        : direction === "None"
          ? "—"
          : "→";
  return (
    <button
      type="button"
      className={s.row}
      data-compact={compact}
      data-row={id}
      aria-pressed={id === c.selected}
      onClick={() => c.select(id)}
    >
      <Waypoints />
      <span>
        <strong>{name(source)}</strong>{" "}
        <span>
          {label.trim() || <i aria-label="Unlabeled relationship">{symbol}</i>}
        </span>{" "}
        <strong>
          {name(target)}
          {link.localName && " · " + link.localName}
        </strong>
      </span>
      <ChevronRight />
    </button>
  );
}
