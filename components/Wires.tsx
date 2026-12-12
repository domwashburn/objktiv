import { createContext, useContext } from "react";
import {
  Position,
  BaseEdge,
  EdgeLabelRenderer,
  MarkerType,
  useStore,
  type EdgeProps,
} from "@xyflow/react";
import { ports, wirePath, planWires, type Slot } from "./routing";
import { InlineEdit } from "./InlineEdit";
import type { Link, Obj } from "../model";
import s from "./ui.module.scss";

type Trace = { id: string; source: string; target: string; color: string };
export const TraceContext = createContext<Trace | undefined>(undefined);
function Station({
  x,
  y,
  face,
  slot,
  color,
}: {
  x: number;
  y: number;
  face: Position;
  slot?: Slot;
  color: string;
}) {
  const side = face === Position.Left || face === Position.Right;
  const step = face === Position.Top || face === Position.Left ? 1 : -1;
  const cx = x + (side ? step * 3 : 0),
    cy = y + (side ? 0 : step * 3);
  const r = slot ? Math.min(4, slot.spacing * 0.34) : 4;
  return (
    <g pointerEvents="none" data-station={face}>
      {slot?.first && (
        <line
          x1={cx}
          y1={cy}
          x2={cx + (side ? 0 : slot.span)}
          y2={cy + (side ? slot.span : 0)}
          stroke="#858fa2"
          strokeWidth={2.5}
          strokeLinecap="round"
        />
      )}
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill="white"
        stroke={color}
        strokeWidth={Math.min(2, r * 0.6)}
      />
    </g>
  );
}
function Wire(p: EdgeProps) {
  const trace = useContext(TraceContext);
  const active = trace ? trace.id === p.id : !!p.data?.highlight;
  const muted = trace && !active;
  const d = p.data as any;
  const compact = useStore((st) => st.transform[2] < 0.55);
  const side =
    p.sourcePosition === Position.Left || p.sourcePosition === Position.Right;
  const start = d.slots?.start as Slot | undefined,
    end = d.slots?.end as Slot | undefined;
  const { path, labelX, labelY, from, to } =
    d.plan ??
    wirePath(
      [p.sourceX, p.sourceY],
      [p.targetX, p.targetY],
      d.slots ?? {},
      d.obs,
      compact,
      side,
    );
  const color = String(p.style?.stroke ?? "#9299a8");
  const style = {
    opacity: muted ? 0.32 : 1,
    "--line": color,
    transform:
      "translate(-50%,-50%) translate(" + labelX + "px," + labelY + "px)",
  };
  return (
    <>
      <g
        opacity={muted ? 0.24 : 1}
        data-route={active ? "active" : muted ? "muted" : undefined}
      >
        {d.transit && (
          <path
            d={path}
            stroke="white"
            strokeWidth={active ? 8 : 6}
            fill="none"
            pointerEvents="none"
            strokeLinejoin="round"
          />
        )}
        <BaseEdge
          path={path}
          interactionWidth={
            start || end
              ? Math.min(12, start?.spacing ?? 12, end?.spacing ?? 12)
              : 20
          }
          style={active ? { ...p.style, strokeWidth: 3.5 } : p.style}
          markerStart={p.markerStart}
          markerEnd={p.markerEnd}
        />
        <Station
          x={from[0]}
          y={from[1]}
          slot={start}
          face={p.sourcePosition}
          color={color}
        />
        <Station
          x={to[0]}
          y={to[1]}
          slot={end}
          face={p.targetPosition}
          color={color}
        />
      </g>
      {(d.editing || (p.label && (!compact || active || !d.edit))) && (
        <EdgeLabelRenderer>
          {d.editing ? (
            <div className={s.edgeEdit} style={style}>
              <InlineEdit
                label="Relationship label"
                value={String(p.label ?? "")}
                finish={d.finish}
              />
            </div>
          ) : (
            <button
              className={s.label + " nodrag nopan"}
              data-transit={d.transit}
              data-path-record={p.id}
              onMouseEnter={() => d.hover(p.id)}
              onMouseLeave={() => d.hover("")}
              style={style}
              onClick={() => d.open(p.id)}
              onDoubleClick={() => d.edit?.(p.id, "label")}
              title={d.edit ? undefined : String(p.label)}
              aria-current={d.highlight || undefined}
              data-highlight={d.highlight || undefined}
            >
              {p.label}
            </button>
          )}
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const edgeTypes = { wire: Wire };

type WireActions = {
  hover: (id: string) => void;
  open: (id: string) => void;
  highlighted?: string;
  edit?: (id: string, field: string) => void;
  editing?: { id: string; field: string };
  finish?: (link: Link, label?: string) => void;
};

export function buildWires(
  links: Link[],
  byId: Map<string, Obj>,
  colorOf: (o: Obj) => string,
  compact: boolean,
  transit: boolean,
  { hover, open, highlighted, edit, editing, finish }: WireActions,
  resolve: (id: string) => string | undefined = (id) => id,
) {
  const objs = [...byId.values()];
  return links.flatMap((l) => {
    const source = resolve(l.source),
      target = resolve(l.target);
    if (!source || !target || source === target) return [];
    const [sourceHandle, targetHandle] = ports(
      byId.get(source)!,
      byId.get(target)!,
      compact,
    );
    const origin = byId.get(l.direction === "Reverse" ? target : source)!;
    const color = l.color || (transit ? colorOf(origin) : "#9299a8"),
      arrow = {
        type: MarkerType.ArrowClosed,
        markerUnits: "userSpaceOnUse",
        color,
        strokeWidth: 0.7,
      };
    return [
      {
        ...l,
        source,
        target,
        type: "wire",
        sourceHandle,
        targetHandle,
        data: {
          transit,
          hover,
          open,
          edit,
          editing: editing?.id === l.id && editing.field === "label",
          finish: (label?: string) => finish?.(l, label),
          obs: objs,
          highlight: l.id === highlighted,
        },
        style: {
          stroke: color,
          strokeWidth: transit ? (compact ? 3.5 : 2.6) : 1.5,
          strokeDasharray: l.dashed ? "6 5" : "",
        },
        markerStart: ["Both", "Reverse"].includes(l.direction || "")
          ? arrow
          : undefined,
        markerEnd: ["None", "Reverse"].includes(l.direction || "")
          ? undefined
          : arrow,
      },
    ];
  });
}

export function routeWires(
  connections: ReturnType<typeof buildWires>,
  byId: Map<string, Obj>,
  compact: boolean,
  showLabels = !compact,
) {
  const { slots: portsById, paths } = planWires(
    connections,
    byId,
    compact,
    showLabels,
  );
  return connections.map((edge) => {
    const slots = portsById.get(edge.id)!;
    // React Flow's closed arrow fills 8 of its 20 viewBox units.
    // Size the glyph per endpoint so a busy source doesn't shrink the target.
    const size = (slot?: Slot) => {
      const width = Math.min(
        compact ? 44 : 34,
        slot ? slot.spacing * 1.85 : Infinity,
      );
      return { width, height: width };
    };
    return {
      ...edge,
      data: { ...edge.data, slots, plan: paths.get(edge.id) },
      markerStart: edge.markerStart && {
        ...edge.markerStart,
        ...size(slots.start),
      },
      markerEnd: edge.markerEnd && { ...edge.markerEnd, ...size(slots.end) },
    };
  });
}
