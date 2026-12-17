import { CanvasLink } from "./CanvasLink";
import { Cursors, framePreview } from "./Live";
import { LaserLayer } from "./Laser";
import { Presentation, OffscreenEdits } from "./Presentation";
import { fieldPreview, objectPreview, useActivity } from "../activity";
import { identityColor } from "../identity";
import { ports } from "./routing";
import { rememberViewport } from "../workspace";
import { TraceContext, edgeTypes, buildWires, routeWires } from "./Wires";
import { draftObject, nextNumber } from "../records";
import { CardSections } from "./CardSections";
import { GrantEditor, type GrantRequest } from "./GrantEditor";
import { InlineEdit } from "./InlineEdit";
import {
  cardWidth,
  cardHeight,
  separate,
  snap,
  expandedLayout,
  containCards,
  dragSection,
} from "../collision";
import { Frames } from "./Frames";
import { framesAfterMove } from "../sections";
import {
  ReactFlow,
  ViewportPortal,
  Background,
  Handle,
  Position,
  ConnectionMode,
  useReactFlow,
  useStore,
  ReactFlowProvider,
} from "@xyflow/react";
import {
  ChevronDown,
  ChevronUp,
  Ellipsis,
  Crosshair,
  MousePointer2,
  Hand,
  Workflow,
  Minus,
  Plus,
  Maximize,
  Copy,
  ChevronsDownUp,
  Route,
  Search,
  X,
  Box,
  ListFilter,
  ChevronsUpDown,
} from "lucide-react";
import {
  useContext,
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
} from "react";
import { icons, key, layout, type Model, type Obj } from "../model";
import type { Context } from "../main";
import s from "./ui.module.scss";
function Card({ data: d }: any) {
  const trace = useContext(TraceContext);
  const endpoint =
    trace && (trace.source === d.o.id || trace.target === d.o.id);
  const readOnly = d.context.readOnly;
  const o: Obj = d.o,
    Icon = icons[o.icon as keyof typeof icons] || icons.Box;
  const tiny = useStore((st) => st.transform[2] < 0.55);
  function edit(field: "name" | "definition" | "actions" | "views" | "access") {
    return (
      <InlineEdit
        label={field === "name" ? "Object name" : field}
        value={o[field]}
        multiline={field === "definition" || field === "views"}
        finish={(value) => {
          if (d.finishNew) return d.finishNew(value);
          d.edit();
          if (
            value !== undefined &&
            value !== o[field] &&
            (field !== "name" || value)
          )
            d.patch(o.id, { [field]: value });
        }}
      />
    );
  }
  return (
    <div
      className={s.card}
      data-connect-id={d.finishNew ? undefined : o.id}
      style={
        {
          "--c": d.color,
          "--line": trace?.color,
          boxShadow: d.highlight ? "0 0 0 2px " + d.highlight : undefined,
        } as any
      }
      data-collapsed={!!o.collapsed}
      data-compact={tiny}
      data-trace={trace ? (endpoint ? "endpoint" : "muted") : undefined}
    >
      <Handle type="source" id="in" position={Position.Top} />
      <Handle type="source" id="left" position={Position.Left} />
      <Handle type="source" id="right" position={Position.Right} />
      {d.destination !== undefined && d.destination !== o.section && (
        <div className={s.moveTarget}>
          {d.destination ? "Move to " + d.destination : "Unassigned"}
        </div>
      )}
      <header data-field="name">
        <span className={s.tile}>
          <Icon />
        </span>
        {d.field === "name" ? (
          edit("name")
        ) : (
          <strong title={o.name}>
            {d.text?.field === "name" ? d.text.text : o.name || "Untitled"}
          </strong>
        )}
        {!readOnly && (
          <button
            title={"Expand " + o.name}
            className={s.cardExpand}
            onClick={() => d.expand(o.id)}
          >
            <Maximize />
          </button>
        )}
        <button
          aria-label={readOnly ? "View " + o.name : undefined}
          title="Object details"
          onClick={() => d.select(o.id)}
        >
          <Ellipsis />
        </button>
        {!readOnly && (
          <button
            title="Toggle details"
            onClick={(e) => {
              e.stopPropagation();
              d.patch(o.id, { collapsed: !o.collapsed });
            }}
          >
            {o.collapsed || tiny ? <ChevronDown /> : <ChevronUp />}
          </button>
        )}
      </header>
      {!o.collapsed && !tiny && (
        <>
          <p
            data-field="definition"
            title={
              o.definition ||
              (readOnly ? undefined : "Double-click to define this object")
            }
          >
            {d.field === "definition"
              ? edit("definition")
              : d.text?.field === "definition"
                ? d.text.text
                : o.definition || (readOnly ? "" : "Add a definition…")}
          </p>
          <CardSections
            c={d.context}
            o={o}
            previewText={d.text}
            active={d.field}
            input={edit}
            request={d.request}
            measure={d.measure}
          />
        </>
      )}
      {d.count > 1 && (
        <b className={s.stack}>
          <Copy />
          {d.count} duplicates
        </b>
      )}
      <Handle
        type="source"
        id="out"
        position={Position.Bottom}
        title={readOnly ? undefined : "Drag to connect"}
      />
    </div>
  );
}
const nodeTypes = { card: Card };
function ZoomPercent() {
  const percentage = useStore((st) => Math.round(st.transform[2] * 100));
  return <>{percentage}%</>;
}
function Board(c: Context) {
  const { update, patch, select, selected, focus } = c;
  const channel = c.room?.activity;
  const peers = useActivity(channel);
  const drags = useActivity(channel, "drags");
  const readOnly = c.readOnly;
  const cancelled = useRef(false);
  useEffect(() => {
    if (!channel) return;
    const clear = () =>
      channel.update({
        cursor: undefined,
        action: undefined,
        selected: undefined,
      });
    const blur = () => channel.update({ cursor: undefined });
    window.addEventListener("blur", blur);
    return () => {
      clear();
      window.removeEventListener("blur", blur);
    };
  }, [channel]);
  useEffect(() => {
    channel?.update({ selected: selected || undefined });
  }, [channel, selected, c.live.connected]);
  const [preview, setPreview] = useState<Model>();
  const [draft, stage] = useState<Obj>();
  const [entry, request] = useState<GrantRequest>();
  const opening = useRef("");
  const [heights, setHeights] = useState(() => new Map<string, number>());
  const measure = useCallback((id: string, extra: number) => {
    if (extra > 0 && !c.room) opening.current = id;
    setHeights((old) => {
      if ((old.get(id) ?? 0) === extra) return old;
      const next = new Map(old);
      if (extra) next.set(id, extra);
      else next.delete(id);
      return next;
    });
  }, []);
  const m = preview ?? c.m;
  const display = useMemo(
    () => preview ?? framePreview(c.m, drags),
    [preview, c.m, drags],
  );
  const visible = useMemo(() => {
    if (draft) return [...c.visible, draft];
    if (display === c.m) return c.visible;
    const ids = new Set(c.visible.map((o) => o.id));
    return display.objects.filter((o) => ids.has(o.id));
  }, [display, c.visible, draft]);
  const rf = useReactFlow(),
    compact = useStore((st) => st.transform[2] < 0.55);
  const [laser, setLaser] = useState(false);
  useEffect(() => {
    if (laser)
      return () => channel?.update({ laser: false, cursor: undefined });
  }, [laser, channel]);
  const [hand, pan] = useState(false);
  const [term, search] = useState("");
  const [space, hold] = useState(false);
  const panning = !laser && (hand || space);
  const scope = JSON.stringify([c.filter, c.query]);
  const initialScope = useRef(c.session.scope);
  const restore = useRef(
    c.session.narrow === innerWidth < 680 ? c.session.viewport : undefined,
  );
  const board = useRef<HTMLDivElement>(null);
  const [transit, toggleTransit] = useState(
    () => localStorage.getItem("objectify.transit") !== "off",
  );
  const [hovered, hover] = useState("");
  const [drop, setDrop] = useState<any>();

  const [editing, setEditing] = useState<{ id: string; field: string }>();
  const pending = useRef<number | undefined>(undefined);
  const cancel = () => window.clearTimeout(pending.current);
  useEffect(() => cancel, []);
  const open = useCallback(
    (id: string) => {
      cancel();
      pending.current = window.setTimeout(() => select(id), 230);
    },
    [select],
  );
  const edit = useCallback(
    (id?: string, field = "name") => {
      cancel();
      if (readOnly) return;
      if (!id) channel?.update({ action: undefined });
      if (id) select("");
      setEditing(id ? { id, field } : undefined);
    },
    [select, readOnly, channel],
  );

  const [drag, setDrag] = useState<{
    id: string;
    position: { x: number; y: number };
  }>();
  const {
    cards: objs,
    uniqueCards,
    frames: displayFrames,
    frameBases,
    savedY,
    counts,
    resolve,
  } = useMemo(() => {
    const first = new Map<string, Obj>(),
      counts = new Map<string, number>();
    for (const o of visible) {
      const name = key(o);
      if (!first.has(name)) first.set(name, o);
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    const uniqueCards = [...first.values()];
    const ids = new Map(m.objects.map((o) => [o.id, first.get(key(o))?.id]));
    return {
      ...expandedLayout(
        separate(uniqueCards, display.frames, compact),
        display.frames,
        compact,
        heights,
      ),
      counts,
      uniqueCards,
      resolve: (id: string) => ids.get(id),
    };
  }, [visible, m.objects, display.frames, compact, heights]);
  const remote = useMemo(() => {
    const positions = new Map<string, { x: number; y: number }>();
    for (const { action: a } of drags)
      if (a?.kind === "move" && a.id !== drag?.id && a.id !== editing?.id)
        positions.set(a.id, { x: a.x, y: a.y });
    return positions;
  }, [drags, drag?.id, editing?.id]);
  const baseNodes = useMemo(
    () =>
      objs.map((o) => ({
        id: o.id,
        type: "card",
        measured: { width: cardWidth, height: cardHeight(o, compact) },
        position: { x: o.x, y: o.y },
        selected: selected === o.id,
        data: {
          o,
          color: c.color(o),
          text: peers.find(
            (p) => p.action?.kind === "text" && p.action.id === o.id,
          )?.action,
          highlight: peers
            .filter((p) => p.selected === o.id || p.action?.id === o.id)
            .map((p) => c.live.colors?.[p.email] ?? identityColor(p.email))[0],
          patch,
          expand: c.expand,
          context: c,
          request,
          measure,
          finishNew:
            draft?.id === o.id
              ? (name?: string) => {
                  stage(undefined);
                  edit();
                  if (!name) return;
                  update({
                    ...c.m,
                    sequence: nextNumber(c.m),
                    objects: [...c.m.objects, { ...draft, name }],
                  });
                  c.find("");
                  if (c.filter && draft.section !== c.filter) c.filterBy("");
                }
              : undefined,
          select,
          edit,
          field: editing?.id === o.id ? editing.field : undefined,
          count: counts.get(key(o)),
        },
      })),
    [objs, compact, selected, counts, c, editing, edit, peers],
  );
  const byId = useMemo(() => new Map(objs.map((o) => [o.id, o])), [objs]);
  const moving = drag && byId.get(drag.id);
  const destination =
    drag && moving
      ? dragSection(displayFrames, moving, drag.position, compact)
      : undefined;
  // Keep card data and unaffected nodes referentially stable across
  // animation frames. Incident wires consume these same displayed positions.
  const nodes = useMemo(() => {
    if (!drag && !remote.size) return baseNodes;
    return baseNodes.map((n) => {
      if (drag && n.id === drag.id)
        return {
          ...n,
          data: { ...n.data, destination },
          position: drag.position,
          dragging: true,
          zIndex: 100,
        };
      const position = remote.get(n.id);
      return position ? { ...n, position } : n;
    });
  }, [baseNodes, drag, destination, remote]);
  function commit(id: string, position: { x: number; y: number }) {
    setDrag(undefined);
    channel?.update({ action: undefined });
    if (cancelled.current || readOnly) return;
    const object = objs.find((o) => o.id === id);
    if (!object || !Number.isFinite(position.x + position.y)) return;
    const y = savedY(position.y, id);
    const section = dragSection(displayFrames, object, position, compact);
    const moved = {
      ...m.objects.find((o) => o.id === id)!,
      x: position.x,
      y,
      section,
    };
    // Filtered-out objects still occupy space when dropping a card.
    const unique = new Map<string, Obj>();
    for (const o of m.objects) if (!unique.has(key(o))) unique.set(key(o), o);
    unique.set(key(moved), moved);
    const placed = separate([...unique.values()], m.frames, compact, id).find(
      (o) => o.id === id,
    )!;
    update({
      ...m,
      frames: framesAfterMove(m, id, placed),
      objects: m.objects.map((o) => (o.id === id ? placed : o)),
    });
    if (c.filter && section !== c.filter) c.filterBy("");
    if (c.query && section !== object.section) c.find("");
  }
  const connections = useMemo(
    () =>
      buildWires(
        m.links,
        byId,
        c.color,
        compact,
        transit,
        {
          hover,
          open,
          edit: readOnly ? undefined : edit,
          editing,
          finish: (l, label) => {
            edit();
            if (label !== undefined && label !== l.label)
              update({
                ...m,
                links: m.links.map((t) => (t === l ? { ...t, label } : t)),
              });
          },
        },
        resolve,
      ),
    [m, resolve, transit, objs, editing, edit, open, compact, byId, update],
  );
  const edges = useMemo(
    () => routeWires(connections, byId, compact),
    [connections, byId, compact],
  );
  // Only reroute incident links during pointer movement. Recheck all
  // obstacles once on drop, when the model positions are committed.
  const previewEdges = useMemo(() => {
    if (!moving || !drag) {
      if (!peers.length) return edges;
      const obstacles = objs.map((o) =>
        remote.has(o.id) ? { ...o, ...remote.get(o.id) } : o,
      );
      const targets = new Map(obstacles.map((o) => [o.id, o]));
      return edges.map((edge) => {
        const a = peers.find(
          (p) =>
            p.action?.kind === "text" &&
            p.action.field === "label" &&
            p.action.id === edge.id,
        )?.action;
        const label = a?.kind === "text" ? a.text : edge.label;
        if (!remote.has(edge.source) && !remote.has(edge.target))
          return label === edge.label ? edge : { ...edge, label };
        const [sourceHandle, targetHandle] = ports(
          targets.get(edge.source)!,
          targets.get(edge.target)!,
          compact,
        );
        return {
          ...edge,
          label,
          sourceHandle,
          targetHandle,
          data: { ...edge.data, obs: obstacles, plan: undefined, slots: {} },
        };
      });
    }
    const current = { ...moving, ...drag.position };
    const obstacles = objs.map((o) => (o === moving ? current : o));
    return edges.map((edge) => {
      if (edge.source !== current.id && edge.target !== current.id) return edge;
      const [sourceHandle, targetHandle] = ports(
        edge.source === current.id ? current : byId.get(edge.source)!,
        edge.target === current.id ? current : byId.get(edge.target)!,
        compact,
      );
      return {
        ...edge,
        sourceHandle,
        targetHandle,
        data: {
          ...edge.data,
          obs: obstacles,
          plan: undefined,
          slots: sourceHandle === edge.sourceHandle ? edge.data.slots : {},
        },
      };
    });
  }, [edges, drag, moving, objs, byId, compact, peers, remote]);
  const aligned = drag && moving && objs.filter((o) => o !== moving);
  const guideY =
    drag && moving && drag.position.y + cardHeight(moving, compact) / 2;
  const w =
      innerWidth -
      (!readOnly && c.side && innerWidth > 800
        ? innerWidth <= 1000
          ? 210
          : 236
        : 0),
    z = Math.min(
      1.1,
      Math.max(0.56, (w - 54) / 1104),
      (innerHeight - 164) / 680,
    );
  const dragBases = useMemo(
    () => moving && frameBases(framesAfterMove(m, moving.id)),
    [moving, frameBases, m],
  );
  const frames = useMemo(() => {
    const bounds =
      drag && moving && dragBases && destination !== undefined
        ? containCards(
            dragBases,
            objs.map((o) =>
              o === moving
                ? { ...o, ...drag.position, section: destination }
                : o,
            ),
            compact,
          )
        : displayFrames;
    return bounds.filter(
      (f) =>
        f.name === destination ||
        ((!c.filter || f.name === c.filter) &&
          (!c.query || objs.some((o) => o.section === f.name))),
    );
  }, [
    displayFrames,
    c.filter,
    c.query,
    objs,
    drag,
    moving,
    destination,
    dragBases,
    compact,
  ]);
  const fit = (bounds = frames, items = objs) => {
    const boxes = [
      ...bounds,
      ...items.map((o) => ({
        x: o.x,
        y: o.y,
        width: cardWidth,
        height: cardHeight(o, compact),
      })),
    ];
    if (!boxes.length) return;
    const x = Math.min(...boxes.map((b) => b.x)),
      y = Math.min(...boxes.map((b) => b.y));
    rf.fitBounds(
      {
        x,
        y,
        width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
        height: Math.max(...boxes.map((b) => b.y + b.height)) - y + 80,
      },
      { padding: 0.09, duration: 300 },
    );
  };
  useEffect(() => {
    if (!focus || focus.inTable || !rf.viewportInitialized) return;
    c.center(undefined);
    if (focus.fitSections) {
      const sections = new Set(focus.fitSections);
      fit(
        displayFrames.filter((f) => sections.has(f.name)),
        objs.filter((o) => sections.has(o.section)),
      );
      return;
    }
    if (focus.frame) {
      const frame = displayFrames.find((f) => f.name === focus.id);
      if (frame)
        rf.setCenter(frame.x + frame.width / 2, frame.y + frame.height / 2, {
          zoom: 1,
          duration: 300,
        });
    } else {
      const link = m.links.find((l) => l.id === focus.id);
      if (link) {
        fit(
          [],
          objs.filter((o) =>
            [resolve(link.source), resolve(link.target)].includes(o.id),
          ),
        );
        return;
      }
      // Center at the destination zoom, including rows hidden at compact zoom.
      const full = compact
        ? expandedLayout(
            separate(uniqueCards, m.frames, false),
            m.frames,
            false,
            heights,
          ).cards
        : objs;
      const o = full.find((o) => o.id === resolve(focus.id));
      if (o)
        rf.setCenter(o.x + cardWidth / 2, o.y + cardHeight(o, false) / 2, {
          zoom: 1,
          duration: 300,
        });
    }
  }, [focus, rf.viewportInitialized]);
  useEffect(() => {
    const changed = initialScope.current !== scope;
    c.session.scope = scope;
    initialScope.current = scope;
    if (focus || (!changed && restore.current)) return;
    if (
      c.room &&
      /^#(object|view)=/.test(location.hash) &&
      !c.filter &&
      !c.query
    )
      return;
    if (
      changed ||
      innerWidth < 680 ||
      c.filter ||
      c.query ||
      m.title !== "File management"
    ) {
      const timer = setTimeout(fit, 70);
      return () => clearTimeout(timer);
    }
  }, [scope, c.reset]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        document.querySelector("dialog[open],:popover-open")
      )
        return;
      if (e.key === "Escape" && (laser || c.following || c.spotlight)) {
        e.preventDefault();
        if (laser) setLaser(false);
        else if (c.following) c.follow("");
        else c.spotlightMe("");
        return;
      }
      if (
        e.key.toLowerCase() === "l" &&
        !e.repeat &&
        !e.isComposing &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.shiftKey &&
        !drag &&
        !drop &&
        !(e.target as HTMLElement).closest(
          "input,textarea,select,[contenteditable=true]",
        )
      ) {
        e.preventDefault();
        cancel();
        pan(false);
        setLaser((value) => !value);
        return;
      }
      if (e.key === "Escape" && drag) {
        cancelled.current = true;
        setDrag(undefined);
        channel?.update({ action: undefined });
        return;
      }
      if (e.key === "Escape" && drop) {
        e.preventDefault();
        setDrop(null);
        return;
      }
      if (
        (e.target as HTMLElement).closest(
          "input,textarea,select,button,[contenteditable=true]",
        )
      )
        return;
      if (e.code === "Space") {
        e.preventDefault();
        hold(true);
      }
      if (e.code === "Digit1" && e.shiftKey) {
        e.preventDefault();
        fit();
      }
    }
    const release = (e: KeyboardEvent) => {
      if (e.code === "Space") hold(false);
    };
    const reset = () => hold(false);
    document.addEventListener("keydown", key);
    window.addEventListener("keyup", release);
    window.addEventListener("blur", reset);
    return () => {
      document.removeEventListener("keydown", key);
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", reset);
    };
  });
  useEffect(() => {
    if (!opening.current || entry || compact) return;
    const target = byId.get(opening.current);
    opening.current = "";
    const element = board.current;
    if (!target || !element) return;
    const v = rf.getViewport();
    const bottom = (target.y + cardHeight(target, false)) * v.zoom + v.y;
    const shift = Math.max(0, bottom - element.clientHeight + 76);
    if (shift) rf.setViewport({ ...v, y: v.y - shift }, { duration: 160 });
  }, [heights, entry]);
  // Keep a selected card clear of the inspector without changing zoom.
  useEffect(() => {
    if (!selected || focus || innerWidth <= 800) return;
    const element = board.current;
    const o = objs.find((a) => a.id === resolve(selected));
    if (!element || !o) return;
    const v = rf.getViewport();
    const left = o.x * v.zoom + v.x,
      top = o.y * v.zoom + v.y;
    const dx = Math.max(
      24 - left,
      Math.min(0, element.clientWidth - left - cardWidth * v.zoom - 24),
    );
    const dy = Math.max(
      24 - top,
      Math.min(
        0,
        element.clientHeight - top - cardHeight(o, compact) * v.zoom - 80,
      ),
    );
    if (dx || dy)
      rf.setViewport({ ...v, x: v.x + dx, y: v.y + dy }, { duration: 200 });
  }, [selected]);
  const trace = useMemo(() => {
    if (drag || preview || editing) return;
    const edge =
      connections.find((e) => e.id === hovered) ??
      connections.find((e) => e.id === selected);
    if (edge)
      return {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        color: edge.style.stroke,
      };
  }, [connections, hovered, selected, drag, preview, editing]);
  function broadcastText(target: EventTarget) {
    if (
      !channel ||
      readOnly ||
      !(
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement
      ) ||
      !board.current?.contains(target) ||
      target.type === "search"
    )
      return;
    const id = target.closest<HTMLElement>(".react-flow__node")?.dataset.id;
    const frame =
      target.closest<HTMLElement>("[data-section]")?.dataset.section;
    const field = target.closest<HTMLElement>("[data-field]")?.dataset.field;
    const key = frame ?? id ?? editing?.id;
    if (key && draft?.id === key) {
      channel.update({
        action: objectPreview(byId.get(key) ?? draft, target.value),
      });
      return;
    }
    if (key)
      channel.update({
        action: {
          kind: "text",
          id: key,
          field:
            fieldPreview(key, target)?.field ??
            (frame
              ? "section"
              : (field ?? (editing?.id === key ? editing.field : "row"))),
          text:
            target.value.length > 768
              ? target.value.slice(0, 767) + "…"
              : target.value,
        },
      });
  }
  const collapsed = objs.every((o) => o.collapsed);
  return (
    <div
      ref={board}
      className={s.board}
      data-live-board={c.room ? "" : undefined}
      data-readonly={readOnly}
      onPointerDownCapture={(e) => {
        if (
          c.following &&
          !laser &&
          !(e.target as Element).closest("[data-presentation]")
        )
          c.follow("");
      }}
      onPointerMoveCapture={
        channel
          ? (e) => {
              if (!channel.sharing) return;
              channel.update({
                laser:
                  laser &&
                  (e.target as Element).hasAttribute("data-laser-surface"),
                cursor: rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }),
              });
            }
          : undefined
      }
      onPointerLeave={() => channel?.update({ cursor: undefined })}
      onFocusCapture={(e) => broadcastText(e.target)}
      onInputCapture={(e) => broadcastText(e.target)}
      onKeyDownCapture={(e) => {
        if (
          (e.key === "Escape" || (e.key === "Enter" && !e.shiftKey)) &&
          !e.nativeEvent.isComposing &&
          (e.target as Element).matches("textarea,input")
        )
          channel?.update({ action: undefined });
      }}
      onBlurCapture={(e) => {
        if (e.target.matches("input,textarea"))
          channel?.update({ action: undefined });
      }}
      onClickCapture={(e) => {
        if (
          c.room &&
          !readOnly &&
          (e.target as Element).closest("[aria-expanded]")
        )
          opening.current =
            (e.target as Element).closest<HTMLElement>(".react-flow__node")
              ?.dataset.id ?? "";
      }}
      data-pan={panning}
      onDoubleClick={(e) => {
        if (
          readOnly ||
          !(e.target as Element).classList.contains("react-flow__pane")
        )
          return;
        const point = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
        const o = draftObject(c.m, "", {
          position: { x: point.x, y: savedY(point.y - 95) },
        });
        const next = { ...o, name: "New object " + nextNumber(c.m) };
        stage(next);
        channel?.update({ action: objectPreview(next) });
        edit(o.id);
      }}
    >
      <TraceContext.Provider value={trace}>
        <ReactFlow
          onEdgeMouseEnter={(_, edge) => hover(edge.id)}
          onEdgeMouseLeave={() => hover("")}
          nodes={nodes}
          edges={previewEdges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onMoveStart={(event) => {
            if (event && c.following) c.follow("");
          }}
          onMove={(_, v) => {
            c.session.viewport = v;
            c.session.narrow = innerWidth < 680;
          }}
          onMoveEnd={(_, v) => {
            if (!c.following && !c.filter && !c.query && !c.guide)
              rememberViewport(c.projectId, v);
          }}
          defaultViewport={
            restore.current ?? {
              x: (w - 1044 * z) / 2,
              y: 22 + 58 * z,
              zoom: z,
            }
          }
          minZoom={0.2}
          maxZoom={2}
          connectionRadius={26}
          connectionMode={ConnectionMode.Loose}
          nodesConnectable={!readOnly}
          nodesDraggable={!readOnly && !panning}
          selectNodesOnDrag={false}
          panOnDrag={readOnly || panning || [1, 2]}
          panOnScroll
          selectionOnDrag={!readOnly && !panning}
          zoomOnScroll={false}
          panActivationKeyCode={null}
          zoomOnDoubleClick={false}
          deleteKeyCode={null}
          autoPanOnNodeDrag={false}
          onNodesChange={(changes) => {
            if (readOnly) return;
            for (const change of changes) {
              if (change.type !== "position" || !change.position) continue;
              if (change.dragging) {
                if (cancelled.current) continue;
                const position = snap(
                  objs,
                  change.id,
                  change.position,
                  rf.getZoom(),
                );
                setDrag({ id: change.id, position });
                channel?.update({
                  action: { kind: "move", id: change.id, ...position },
                });
              } else
                commit(
                  change.id,
                  snap(objs, change.id, change.position, rf.getZoom()),
                );
            }
          }}

          onNodeClick={(e, n) => {
            if (!(e.target as Element).closest("button,input,textarea"))
              open(n.id);
          }}
          onNodeDoubleClick={(e, n) => {
            if (readOnly) return;
            const target = e.target as Element;
            if (target.closest('[data-field="permissions"]')) {
              cancel();
              return c.showPermissions(n.id, undefined, "attributes");
            }
            if (!target.closest("button,input,textarea"))
              edit(
                n.id,
                target.closest<HTMLElement>("[data-field]")?.dataset.field,
              );
          }}
          onEdgeClick={(_, edge) => open(edge.id)}
          onEdgeDoubleClick={
            readOnly ? undefined : (_, edge) => edit(edge.id, "label")
          }
          onNodeDragStart={() => {
            cancelled.current = false;
            cancel();
          }}
          onPaneClick={() => {
            cancel();
            select("");
            setDrop(null);
          }}
          onConnectStart={(_, p) => {
            if (p.nodeId && !readOnly)
              channel?.update({ action: { kind: "connect", id: p.nodeId } });
          }}
          onConnect={
            readOnly
              ? undefined
              : (p) =>
                  p.sourceHandle === "in"
                    ? c.connect(p.target, p.source)
                    : c.connect(p.source, p.target)
          }
          onConnectEnd={(e, state) => {
            channel?.update({ action: undefined });
            if (readOnly) return;
            if (!state.isValid && state.fromNode) {
              const t = "changedTouches" in e ? e.changedTouches[0] : e;
              const x = t.clientX,
                y = t.clientY;
              const point = rf.screenToFlowPosition({ x, y });
              const hit = objs.find(
                (o) =>
                  o.id !== state.fromNode?.id &&
                  point.x >= o.x - 8 &&
                  point.x <= o.x + cardWidth + 8 &&
                  point.y >= o.y - 8 &&
                  point.y <= o.y + cardHeight(o, compact) + 8,
              );
              if (hit) {
                if (state.fromHandle?.id === "in")
                  c.connect(hit.id, state.fromNode.id);
                else c.connect(state.fromNode.id, hit.id);
                return;
              }
              search("");
              setDrop({
                x,
                y,
                position: { ...point, y: savedY(point.y) },
                id: state.fromNode.id,
                reverse: state.fromHandle?.id === "in",
              });
            }
          }}
          attributionPosition="bottom-right"
        >
          {channel && <Cursors c={c} byId={byId} />}
          <Frames
            preview={setPreview}
            c={c}
            frames={frames}
            destination={destination}
            peers={peers}
            hand={readOnly || panning}
          />
          {drag && aligned && guideY !== undefined && (
            <ViewportPortal>
              {aligned.some((o) => o.x === drag.position.x) && (
                <div
                  className={s.snapLine}
                  style={{
                    left: drag.position.x + cardWidth / 2,
                    top: drag.position.y - 2500,
                    width: 1 / rf.getZoom(),
                    height: 5000,
                  }}
                />
              )}
              {aligned.some(
                (o) => o.y + cardHeight(o, compact) / 2 === guideY,
              ) && (
                <div
                  className={s.snapLine}
                  style={{
                    top: guideY,
                    left: drag.position.x - 2500,
                    width: 5000,
                    height: 1 / rf.getZoom(),
                  }}
                />
              )}
            </ViewportPortal>
          )}
          <Background gap={20} size={1.3} color="#d2d2cd" />
        </ReactFlow>
      </TraceContext.Provider>
      {channel && (
        <>
          <Presentation c={c} />
          <OffscreenEdits c={c} byId={byId} />
        </>
      )}
      <LaserLayer active={laser} channel={channel} />
      {entry && (
        <GrantEditor c={c} request={entry} close={() => request(undefined)} />
      )}
      {(c.filter || c.query) && (
        <button
          className={s.scope}
          onClick={() => {
            c.find("");
            c.filterBy("");
          }}
          title="Clear filters"
        >
          <ListFilter />
          {c.filter || "Search"}
          {c.query && " · " + c.query}
          <X />
        </button>
      )}
      {!objs.length && (
        <div className={s.empty}>
          {c.query || c.filter ? (
            <>
              <Search />
              <strong>
                {c.query ? "No matching objects" : "No objects in this section"}
              </strong>
              <button
                onClick={() => {
                  c.find("");
                  c.filterBy("");
                }}
              >
                Clear filters
              </button>
            </>
          ) : readOnly ? (
            <strong>Empty canvas</strong>
          ) : (
            <>
              <Box />
              <strong>Add your first object</strong>
              <span>
                Double-click the canvas or create an object here. Drag from its
                edge to connect it to another.
              </span>
              <button className={s.primary} onClick={() => c.add()}>
                <Plus />
                Create object
              </button>
            </>
          )}
        </div>
      )}
      {drop && (
        <div
          className={s.menu + " " + s.connectMenu}
          style={{
            position: "fixed",
            left: Math.max(6, Math.min(innerWidth - 272, drop.x)),
            top: Math.max(6, Math.min(innerHeight - 294, drop.y)),
          }}
        >
          <button
            onClick={() => {
              c.add(drop);
              setDrop(null);
            }}
          >
            <Plus />
            New object
          </button>
          <input
            autoFocus
            aria-label="Find an object"
            placeholder={drop.reverse ? "Connect from…" : "Connect to…"}
            value={term}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter")
                e.currentTarget.nextElementSibling
                  ?.querySelector("button")
                  ?.click();
            }}
          />
          <div>
            {m.objects
              .filter(
                (o) =>
                  o.id !== drop.id &&
                  o.name.toLowerCase().includes(term.trim().toLowerCase()),
              )
              .map((o) => (
                <button
                  key={o.id}
                  onClick={() => {
                    drop.reverse
                      ? c.connect(o.id, drop.id)
                      : c.connect(drop.id, o.id);
                    setDrop(null);
                  }}
                >
                  <b style={{ background: c.color(o) }} />
                  {o.name}
                </button>
              ))}
          </div>
        </div>
      )}
      <div className={s.tools}>
        <button
          title="Select"
          aria-pressed={!panning && !laser}
          className={!panning && !laser ? s.active : ""}
          onClick={() => {
            pan(false);
            setLaser(false);
          }}
        >
          <MousePointer2 />
        </button>
        <button
          title="Pan"
          aria-pressed={panning}
          className={panning ? s.active : ""}
          onClick={() => {
            pan(true);
            setLaser(false);
          }}
        >
          <Hand />
        </button>
        <button
          title="Laser pointer (L)"
          aria-label="Laser pointer"
          aria-keyshortcuts="L"
          aria-pressed={laser}
          className={laser ? s.active : ""}
          onClick={() => {
            cancel();
            pan(false);
            setLaser(!laser);
          }}
        >
          <Crosshair />
        </button>
        {!readOnly && (
          <>
            <i />
            <button
              title="Arrange top down"
              onClick={() => {
                const next = layout(m);
                update(next);
                setTimeout(() => fit(next.frames, next.objects), 100);
              }}
            >
              <Workflow />
              <span>Arrange</span>
            </button>
            <button
              title="Collapse or expand all"
              onClick={() =>
                update({
                  ...m,
                  objects: m.objects.map((o) => ({
                    ...o,
                    collapsed: !collapsed,
                  })),
                })
              }
            >
              {collapsed ? <ChevronsUpDown /> : <ChevronsDownUp />}
            </button>
          </>
        )}
        <button
          title="Transit view"
          aria-label="Transit view"
          aria-pressed={transit}
          className={transit ? s.transitButton : ""}
          onClick={() => {
            localStorage.setItem("objectify.transit", transit ? "off" : "on");
            toggleTransit(!transit);
          }}
        >
          <Route />
          <span>Transit</span>
        </button>
      </div>
      <div className={s.zoom}>
        {c.room && <CanvasLink c={c} />}
        <button title="Zoom out" onClick={() => rf.zoomOut()}>
          <Minus />
        </button>
        <button title="Reset to 100%" onClick={() => rf.zoomTo(1)}>
          <ZoomPercent />
        </button>
        <button title="Zoom in" onClick={() => rf.zoomIn()}>
          <Plus />
        </button>
        <i />
        <button title="Fit diagram" onClick={() => fit()}>
          <Maximize />
        </button>
      </div>
    </div>
  );
}
export function Diagram(c: Context) {
  return (
    <ReactFlowProvider>
      <Board {...c} />
    </ReactFlowProvider>
  );
}
