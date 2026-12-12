import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  ConnectionMode,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useStore,
  type NodeProps,
  type Node,
} from "@xyflow/react";
import { ArrowLeft, Focus, Maximize, Minus, Plus, X } from "lucide-react";
import { cardHeight, cardWidth } from "../collision";
import { icons, type Obj, type Model } from "../model";
import { isPathShortcut, isolatePath, pathShortcut } from "./path";
import { buildWires, edgeTypes, routeWires, TraceContext } from "./Wires";
import ui from "./ui.module.scss";
import s from "./PathView.module.scss";

type Props = {
  model: Model;
  id: string;
  color: (o: Obj) => string;
  close: () => void;
};
type CardNode = Node<{
  object: Obj;
  color: string;
  current: boolean;
  follow: (id: string) => void;
}>;

function PathCard({
  data: { object, current, follow, color },
}: NodeProps<CardNode>) {
  const Icon = icons[object.icon as keyof typeof icons] ?? icons.Box;
  const name = object.name || "Untitled";
  return (
    <>
      <Handle type="source" position={Position.Top} id="in" />
      <Handle type="source" position={Position.Bottom} id="out" />
      <Handle type="source" position={Position.Left} id="left" />
      <Handle type="source" position={Position.Right} id="right" />
      <button
        className={s.card + " nopan"}
        aria-current={current || undefined}
        title={name}
        onClick={() => follow(object.id)}
      >
        <span className={s.icon} style={{ color }}>
          <Icon />
        </span>
        <span className={s.text}>
          <small>{object.section || "Unassigned"}</small>
          <strong>{name}</strong>
        </span>
        {current && <Focus />}
      </button>
    </>
  );
}
const nodeTypes = { path: PathCard };

function MapView({ model, id, color, close }: Props) {
  const [history, visit] = useState([id]);
  const current = history.at(-1)!;
  const [hovered, hover] = useState("");
  const follow = useCallback((next: string) => {
    hover("");
    visit((old) => {
      const index = old.indexOf(next);
      return index < 0 ? [...old, next] : old.slice(0, index + 1);
    });
  }, []);
  const { objects, links } = useMemo(
    () => isolatePath(model, current),
    [model, current],
  );
  const byId = useMemo(() => new Map(objects.map((o) => [o.id, o])), [objects]);
  const nodes = useMemo(
    () =>
      objects.map((o) => ({
        id: o.id,
        type: "path",
        width: cardWidth,
        height: cardHeight(o, true),
        position: { x: o.x, y: o.y },
        data: { object: o, color: color(o), current: o.id === current, follow },
      })),
    [objects, color, current, follow],
  );
  const edges = useMemo(() => {
    const named = links.map((l) =>
      l.label.trim() ? l : { ...l, label: "Unlabeled" },
    );
    const wires = buildWires(named, byId, color, true, true, {
      open: follow,
      hover,
      highlighted: current,
    });
    return routeWires(wires, byId, true, true);
  }, [links, byId, color, follow, current]);
  const anchor = links.find((l) => l.id === current);
  const traced = edges.find((e) => e.id === hovered);
  const name = (key: string) => byId.get(key)?.name || "Untitled";
  const arrow =
    anchor?.direction === "Both"
      ? "↔"
      : anchor?.direction === "None"
        ? "—"
        : "→";
  const title = anchor
    ? [
        name(anchor.direction === "Reverse" ? anchor.target : anchor.source),
        anchor.label.trim() || arrow,
        name(anchor.direction === "Reverse" ? anchor.source : anchor.target),
      ].join(" ")
    : name(current);
  const rf = useReactFlow();
  const width = useStore((st) => st.width);
  const height = useStore((st) => st.height);
  const zoom = useStore((st) => st.transform[2]);
  const fit = useCallback(() => {
    rf.fitView({ padding: 0.15, minZoom: 0.03, maxZoom: 1.2 });
  }, [rf]);
  useLayoutEffect(() => {
    if (width && height) fit();
  }, [width, height, nodes, fit]);
  // Switching paths can remove the focused button. Keep the shortcuts working
  // while the browser is returning focus to the dialog.
  useLayoutEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.isComposing) return;
      const exit = e.key === "Escape" || isPathShortcut(e);
      const back = e.altKey && e.key === "ArrowLeft";
      if (!exit && !back && !(e.shiftKey && e.code === "Digit1")) return;
      e.stopPropagation();
      e.preventDefault();
      if (e.repeat) return;
      if (exit) close();
      else if (!back) fit();
      else if (history.length > 1) follow(history.at(-2)!);
    }
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [close, fit, history, follow]);
  return (
    <>
      <header className={s.bar}>
        {history.length > 1 && (
          <button
            aria-label="Back to previous path"
            title="Back to previous path"
            onClick={() => follow(history.at(-2)!)}
          >
            <ArrowLeft />
          </button>
        )}
        <strong>
          <Focus /> Isolate path
        </strong>
        <span className={s.anchor} aria-live="polite" title={title}>
          {title}
        </span>
        <button
          className={s.exit}
          aria-label="Exit isolate path"
          title={"Exit isolate path (" + pathShortcut + ")"}
          onClick={close}
        >
          Exit <kbd>Esc</kbd>
          <X />
        </button>
      </header>
      <div className={s.map}>
        <TraceContext.Provider
          value={
            traced && {
              id: traced.id,
              source: traced.source,
              target: traced.target,
              color: traced.style.stroke,
            }
          }
        >
          <ReactFlow
            id="path-view"
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            minZoom={0.03}
            maxZoom={2.5}
            nodesDraggable={false}
            nodesConnectable={false}
            nodesFocusable={false}
            edgesFocusable={false}
            elementsSelectable={false}
            deleteKeyCode={null}
            connectionMode={ConnectionMode.Loose}
            panOnScroll
            zoomOnScroll={false}
            zoomOnDoubleClick={false}
            onEdgeMouseEnter={(_, e) => hover(e.id)}
            onEdgeMouseLeave={() => hover("")}
            onEdgeClick={(_, e) => follow(e.id)}
          >
            <Background id="path-dots" gap={20} size={1.25} color="#d1d2dd" />
          </ReactFlow>
        </TraceContext.Provider>
      </div>
      <footer className={s.footer}>
        <span role="status">
          {links.length
            ? objects.length +
              " objects · " +
              links.length +
              (links.length === 1 ? " relationship" : " relationships")
            : "No relationships yet"}
        </span>
        {!!links.length && (
          <span className={s.hint}>
            Select an object or relationship to trace its path
          </span>
        )}
        <div className={ui.zoom}>
          <button title="Zoom out" onClick={() => rf.zoomOut()}>
            <Minus />
          </button>
          <button title="Reset to 100%" onClick={() => rf.zoomTo(1)}>
            {Math.round(zoom * 100)}%
          </button>
          <button title="Zoom in" onClick={() => rf.zoomIn()}>
            <Plus />
          </button>
          <i />
          <button title="Fit path" onClick={fit}>
            <Maximize />
          </button>
        </div>
      </footer>
    </>
  );
}

export default function PathView(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    return () => panel.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label="Isolate path"
      className={s.viewer}
      onCancel={(e) => {
        e.preventDefault();
        props.close();
      }}
    >
      <ReactFlowProvider>
        <MapView {...props} />
      </ReactFlowProvider>
    </dialog>
  );
}
