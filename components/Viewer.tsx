import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useRef,
  type CSSProperties,
} from "react";
import { NavLink, useLocation } from "react-router-dom";
import {
  ReactFlow,
  Background,
  ReactFlowProvider,
  Handle,
  Position,
  ConnectionMode,
  ViewportPortal,
  useReactFlow,
  useStore,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import {
  Bot,
  Eye,
  Focus,
  Library,
  Maximize,
  Minus,
  Plus,
  Table2,
  Workflow,
  X,
} from "lucide-react";
import brand from "../identity.svg?url";
import { cardHeight, cardWidth, expandedLayout, separate } from "../collision";
import { colors, icons, key, type Model, type Obj, type Field } from "../model";
import { useRoom, type Room } from "../multiplayer";
import { buildWires, edgeTypes, routeWires, TraceContext } from "./Wires";
import { PathView } from "./index";
import ui from "./ui.module.scss";
import s from "./Viewer.module.scss";

type Browse = { model: Model; selected: string; inspect: (id: string) => void };
type CardData = Node<{
  object: Obj;
  color: string;
  inspect: Browse["inspect"];
}>;
function Card({
  data: { object: o, color, inspect },
  selected,
}: NodeProps<CardData>) {
  const Icon = icons[o.icon as keyof typeof icons] ?? icons.Box;
  return (
    <>
      <Handle type="source" position={Position.Top} id="in" />
      <Handle type="source" position={Position.Bottom} id="out" />
      <Handle type="source" position={Position.Left} id="left" />
      <Handle type="source" position={Position.Right} id="right" />
      <button
        className={s.card + " nopan"}
        aria-label={"View " + o.name}
        aria-pressed={selected}
        onClick={() => inspect(o.id)}
        style={{ "--tone": color } as CSSProperties}
      >
        <strong>
          <Icon />
          {o.name || "Untitled"}
        </strong>
        {!o.collapsed && (
          <>
            <span>{o.definition || "No definition"}</span>
            <small>Attributes</small>
            <span>{o.fields?.map((f) => f.name).join(", ") || "—"}</span>
            <small>Actions</small>
            <span>{o.actions || "—"}</span>
            <small>Views</small>
            <span>{o.views || "—"}</span>
          </>
        )}
      </button>
    </>
  );
}
const nodeTypes = { viewer: Card };
const fit = { padding: 0.18, maxZoom: 1.1, minZoom: 0.04 };

// Use the editor's layout and routing with no edit handlers or draft state.
function MapView({
  model,
  selected,
  inspect,
  color,
}: Browse & { color: (section: string) => string }) {
  const [hovered, hover] = useState("");
  const rf = useReactFlow();
  const zoom = useStore((st) => st.transform[2]);
  const compact = zoom < 0.55;
  const width = useStore((st) => st.width);
  const height = useStore((st) => st.height);
  const size = useRef("");
  const { cards, frames, edges } = useMemo(() => {
    const first = new Map<string, Obj>();
    for (const o of model.objects) if (!first.has(key(o))) first.set(key(o), o);
    const ids = new Map(
      model.objects.map((o) => [o.id, first.get(key(o))!.id]),
    );
    const { cards, frames } = expandedLayout(
      separate([...first.values()], model.frames, compact),
      model.frames,
      compact,
      new Map(),
    );
    const byId = new Map(cards.map((o) => [o.id, o]));
    const wires = buildWires(
      model.links,
      byId,
      (o) => o.color || color(o.section),
      compact,
      true,
      { hover, open: inspect },
      (id) => ids.get(id),
    );
    return { cards, frames, edges: routeWires(wires, byId, compact, true) };
  }, [model.objects, model.links, model.frames, color, inspect, compact]);
  const nodes = useMemo(
    () =>
      cards.map((o) => ({
        id: o.id,
        type: "viewer",
        position: { x: o.x, y: o.y },
        width: cardWidth,
        height: cardHeight(o, compact),
        selected: o.id === selected,
        data: { object: o, color: o.color || color(o.section), inspect },
      })),
    [cards, color, inspect, selected, compact],
  );
  // Start at the top of a tall map. Keep the viewer’s pan and zoom through
  // live edits but reframe when the available canvas changes size.
  useLayoutEffect(() => {
    if (!nodes.length) size.current = "";
    if (!nodes.length || !width || !height || !rf.viewportInitialized) return;
    const next = width + "x" + height;
    if (next === size.current) return;
    const previous = size.current;
    size.current = next;
    const focus = nodes.find((n) => n.id === selected);
    if (previous && focus) {
      rf.setCenter(
        focus.position.x + cardWidth / 2,
        focus.position.y + focus.height / 2,
        { zoom: rf.getZoom() },
      );
      return;
    }
    const left = Math.min(...nodes.map((n) => n.position.x));
    const right = Math.max(...nodes.map((n) => n.position.x + n.width));
    const top = Math.min(...nodes.map((n) => n.position.y));
    const bottom = Math.max(...nodes.map((n) => n.position.y + n.height));
    const scale = Math.max(
      fit.minZoom,
      Math.min(1, (width - 24) / (right - left + 78)),
    );
    rf.setViewport({
      x: (width - (left + right) * scale) / 2,
      y:
        Math.max(20 + 60 * scale, (height - (bottom - top) * scale) / 2) -
        top * scale,
      zoom: scale,
    });
  }, [nodes, rf, selected, width, height]);
  const edge = edges.find((l) => l.id === (hovered || selected));
  return (
    <div className={ui.board + " " + s.map} data-compact={compact}>
      <TraceContext.Provider
        value={
          edge && {
            id: edge.id,
            source: edge.source,
            target: edge.target,
            color: edge.style.stroke,
          }
        }
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          minZoom={fit.minZoom}
          maxZoom={2.5}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          elementsSelectable={false}
          deleteKeyCode={null}
          connectionMode={ConnectionMode.Loose}
          onPaneClick={() => inspect("")}
          onEdgeClick={(_, e) => inspect(e.id)}
          onEdgeMouseEnter={(_, e) => hover(e.id)}
          onEdgeMouseLeave={() => hover("")}
          panOnDrag
          panOnScroll
          zoomOnDoubleClick={false}
          zoomOnScroll={false}
        >
          <Background gap={20} size={1.2} color="#d5d6e1" />
          <ViewportPortal>
            {frames.map(({ x, y, width, height, name }) => (
              <div
                key={name}
                className={ui.frame}
                style={
                  {
                    left: x,
                    top: y,
                    width,
                    height,
                    "--tone": color(name),
                  } as CSSProperties
                }
              >
                <div
                  className={ui.grip}
                  style={{
                    transform:
                      "scale(" + Math.min(2.25, Math.max(0.75, 1 / zoom)) + ")",
                  }}
                >
                  <b />
                  <strong>{name}</strong>
                </div>
              </div>
            ))}
          </ViewportPortal>
        </ReactFlow>
      </TraceContext.Provider>
      {!nodes.length && (
        <p className={s.empty}>No objects in this model yet.</p>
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
        <button title="Fit to view" onClick={() => rf.fitView(fit)}>
          <Maximize />
        </button>
      </div>
    </div>
  );
}

function fieldNames(fields: Field[] = []): string {
  return fields
    .map((f) =>
      [
        f.name,
        f.allowedValues?.join(", "),
        f.children?.length && fieldNames(f.children),
      ]
        .filter(Boolean)
        .join(" · "),
    )
    .join("\n");
}

function Details({
  model,
  selected,
  inspect,
  color,
}: Browse & { color: (section: string) => string }) {
  const [path, showPath] = useState(false);
  const object = model.objects.find((o) => o.id === selected);
  const link = model.links.find((l) => l.id === selected);
  const agent = model.tables?.agents.find((a) => a.id === selected);
  if (!object && !link && !agent) return null;
  const names = new Map(model.objects.map((o) => [o.id, o.name]));
  const info = object
    ? [
        ["Section", object.section],
        ["Definition", object.definition],
        ["Attributes", fieldNames(object.fields)],
        ["Actions", object.actions],
        ["Views", object.views],
        ["Access", object.access],
        ["Related objects", object.localObjects?.map((o) => o.name).join(", ")],
        ["Notes", object.notes],
      ]
    : link
      ? [
          ["From", names.get(link.source)],
          ["To", names.get(link.target)],
          ["Direction", link.direction],
          ["Local name", link.localName],
          ["Notes", link.relationshipNotes],
        ]
      : [
          ["Stage", agent!.stage],
          ["Purpose", agent!.purpose],
          ["Instructions", agent!.instructions],
          ["Guardrails", agent!.guardrails],
        ];
  return (
    <section className={s.details} aria-label="Details">
      <header>
        <small>{object ? "Object" : link ? "Relationship" : "Agent"}</small>
        <button aria-label="Close details" onClick={() => inspect("")}>
          <X />
        </button>
      </header>
      <h2>{object?.name || link?.label || agent?.name || "Untitled"}</h2>
      {object?.image && <img src={object.image} alt="" />}
      <dl>
        {info.map(
          ([label, value]) =>
            value && (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ),
        )}
      </dl>
      {object &&
        model.links
          .filter((l) => l.source === selected || l.target === selected)
          .map((l) => (
            <button key={l.id} onClick={() => inspect(l.id)}>
              {names.get(l.source)} · {l.label || "→"} · {names.get(l.target)}
            </button>
          ))}
      {link &&
        [link.source, link.target].map((id) => (
          <button key={id} onClick={() => inspect(id)}>
            View {names.get(id)}
          </button>
        ))}
      {!agent && (
        <button className={s.isolate} onClick={() => showPath(true)}>
          <Focus /> Isolate path
        </button>
      )}
      {path && (
        <PathView
          model={model}
          id={selected}
          color={(o) => o.color || color(o.section)}
          close={() => showPath(false)}
        />
      )}
    </section>
  );
}

function List({
  model,
  inspect,
  selected,
  agents,
}: Browse & { agents: boolean }) {
  const [query, search] = useState("");
  const headers = agents
    ? ["Agent", "Stage", "Purpose"]
    : ["Object", "Section", "Definition", "Actions", "Views"];
  const rows = agents
    ? (model.tables?.agents ?? []).map((a) => [
        a.id,
        a.name,
        a.stage,
        a.purpose,
      ])
    : model.objects.map((o) => [
        o.id,
        o.name,
        o.section,
        o.definition,
        o.actions,
        o.views,
      ]);
  const matches = rows.filter(([, ...values]) =>
    values.join(" ").toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <section className={s.list}>
      <input
        type="search"
        aria-label="Search"
        placeholder={agents ? "Search agents" : "Search objects"}
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      <table>
        <thead>
          <tr>
            {headers.map((title) => (
              <th key={title}>{title}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {matches.map(([id, name, ...fields]) => (
            <tr key={id} data-selected={selected === id}>
              <td>
                <button onClick={() => inspect(id)}>
                  {name || "Untitled"}
                </button>
              </td>
              {fields.map((value, i) => (
                <td key={i}>{value || "—"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!matches.length && (
        <p>
          {query
            ? "No matches"
            : agents
              ? "No agents in this model yet."
              : "No objects in this model yet."}
        </p>
      )}
    </section>
  );
}

export default function Viewer({
  model,
  room,
  signOut,
}: {
  model: Model;
  room: Room;
  signOut: () => void;
}) {
  const { pathname } = useLocation();
  const { connected, discarded } = useRoom(room);
  const [selected, inspect] = useState("");
  const color = useMemo(() => {
    const sections = new Map(
      model.tables?.sections.map((t) => [t.name, t.color]),
    );
    return (name: string) => sections.get(name) || colors[5];
  }, [model.tables?.sections]);
  useEffect(() => {
    document.title = model.title + " · View only · Objectify";
  }, [model.title]);
  useEffect(() => {
    inspect("");
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) inspect("");
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [pathname]);
  const props = { model, selected, inspect };
  const agents = pathname.startsWith("/agents");
  return (
    <div className={ui.app + " " + s.viewer}>
      <header className={s.bar}>
        <a href="/?projects=1" aria-label="Projects" title="Projects">
          <img width="28" height="28" alt="" src={brand} />
          <span>
            <Library /> Projects
          </span>
        </a>
        <h1 title={model.title}>{model.title}</h1>
        <span className={s.badge}>
          <Eye /> View only
        </span>
        <div className={s.tabs}>
          <NavLink to="/" end>
            <Workflow />
            Diagram
          </NavLink>
          <NavLink to="/table">
            <Table2 />
            Table
          </NavLink>
          <NavLink to="/agents">
            <Bot />
            Agents
          </NavLink>
        </div>
        <button title={room.email} onClick={signOut}>
          Sign out
        </button>
      </header>
      {!connected && (
        <div className={s.status} role="status">
          Reconnecting… Showing the last synced model.
        </div>
      )}
      {discarded && (
        <div className={s.status} role="alert">
          Your access changed to view only. Unsent edits were not applied.
        </div>
      )}
      <div className={s.content}>
        {agents || pathname === "/table" ? (
          <List key={pathname} {...props} agents={agents} />
        ) : (
          <ReactFlowProvider>
            <MapView {...props} color={color} />
          </ReactFlowProvider>
        )}
        {selected && <Details key={selected} {...props} color={color} />}
      </div>
    </div>
  );
}
