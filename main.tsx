import {
  Guide,
  hiddenGuide,
  guideUpdated,
  type GuideMode,
} from "./components/Guide";
import {
  NameDialog,
  RelationshipDialog,
  Shortcuts,
  type NameRequest,
} from "./components/Workspace";
import { agentPath, workspace, type AgentPane, type Sheet } from "./workspace";
import {
  CommandPalette,
  isPaletteShortcut,
  paletteShortcut,
} from "./components/CommandPalette";
import brand from "./identity.svg?url";
import { Wordmark } from "./components/Wordmark";
import { RecordEditor } from "./components/RecordEditor";
import {
  AccountDialog,
  ProjectLibrary,
  StorageError,
  SaveWarning,
} from "./components/ProjectLibrary";
import { prepare, restoreTab, saveProject, type Project } from "./projects";
import {
  lastEmail,
  loginFlow,
  multiplayer,
  request,
  routeId,
  useSharedEdits,
  type Identity,
  type Room,
} from "./multiplayer";
import { AccountButton, ShareButton } from "./components/ShareButton";
import { useAutosave } from "./useAutosave";
import { useAvailability } from "./offline";
import { AppAccess, OfflineStatus } from "./components/AppAccess";
import type { SnapshotView } from "./components/Snapshots";
import { ProjectFiles } from "./components/ProjectFiles";
import { exportSnapshot } from "./ooux";
import type { RecordRequest, Drop } from "./records";
import { normalize } from "./modeling";
import { AgentCreate, type AgentRequest } from "./components/AgentCreate";
import type { Agent } from "./agentModel";
import { place, restoreFrames } from "./sections";
import { lazy, Suspense, useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  NavLink,
  useLocation,
  useMatch,
  useNavigate,
} from "react-router-dom";
import "@fontsource-variable/inter";
import "@xyflow/react/dist/style.css";
import {
  Agents,
  Diagram,
  PathView,
  Table,
  Inspector,
  Sidebar,
} from "./components";
import { isPathShortcut } from "./components/path";
import {
  colors,
  example,
  uid,
  download,
  type Model,
  type Obj,
  type Link,
} from "./model";
import { search } from "./storage";
import {
  ChevronDown,
  Search,
  Bot,
  Workflow,
  Table2,
  Undo2,
  Redo2,
  Plus,
  PanelLeft,
  Download,
  FileDown,
  History,
  BookmarkPlus,
  FilePlus,
  PenLine,
  FolderOpen,
  Library,
  MonitorDown,
  Users as ShareIcon,
  X,
} from "lucide-react";
import s from "./components/ui.module.scss";
const Admin =
  multiplayer &&
  /^\/admin\/?$/.test(location.pathname) &&
  lazy(() => import("./components/Admin"));
const ShareDialog =
  multiplayer &&
  lazy(() =>
    import("./components/Sharing").then((mod) => ({
      default: mod.ShareDialog,
    })),
  );
const SharedRoute =
  multiplayer &&
  lazy(() =>
    import("./components/Sharing").then((mod) => ({
      default: mod.SharedRoute,
    })),
  );
const SyncWarning =
  multiplayer &&
  lazy(() =>
    import("./components/Sharing").then((mod) => ({
      default: mod.SyncWarning,
    })),
  );
const SnapshotDialogs = lazy(() =>
  import("./components/Snapshots").then((mod) => ({
    default: mod.SnapshotDialogs,
  })),
);
export type Context = ReturnType<typeof useModel>;
type EditorProject = Project & { welcome?: boolean; fitSections?: string[] };
type Activate = (project: EditorProject | undefined) => void;
export function useModel(
  project: EditorProject,
  activate: Activate,
  room?: Room,
) {
  const [following, follow] = useState("");
  const [gather, setGather] = useState("");
  const [spotlight, spotlightMe] = useState("");
  const [returnToProjects] = useState(
    () =>
      loginFlow() === "projects" ||
      (multiplayer && location.search === "?projects=1"),
  );
  const [sharing, setSharing] = useState(() =>
    room
      ? location.search === "?share=1"
      : !!project.revision && loginFlow() === "share",
  );
  useEffect(() => {
    if (
      (sharing && location.search === "?share=1") ||
      (returnToProjects &&
        (location.search === "?auth=projects" ||
          location.search === "?projects=1"))
    )
      window.history.replaceState(window.history.state, "", location.pathname);
  }, [sharing, returnToProjects]);
  const { past, future } = useRef<{ past: Model[]; future: Model[] }>({
    past: [],
    future: [],
  }).current;
  const [emptyLibrary] = useState(
    () => !!project.welcome && (returnToProjects || hiddenGuide()),
  );
  const [library, showLibrary] = useState(emptyLibrary || returnToProjects);
  const [snapshots, showSnapshots] = useState<SnapshotView>();
  const availability = useAvailability();
  const [accessOpen, showAccess] = useState(false);
  const [guide, showGuide] = useState<GuideMode | undefined>(() =>
    room || sharing || returnToProjects || hiddenGuide()
      ? undefined
      : project.welcome
        ? "welcome"
        : project.revision && guideUpdated()
          ? "replay"
          : undefined,
  );
  const [initialSession] = useState(() => workspace(project.id));
  const session = useRef(initialSession);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isTable = pathname === "/table";
  const agentRoute = useMatch("/agents/:agentId?/:pane?");
  const isAgents = !!agentRoute;
  const [agentRequest, requestAgent] = useState<AgentRequest>();
  const [dialog, ask] = useState<NameRequest>();
  const [linking, askLink] = useState(false);
  const [notice, notify] = useState<string | undefined>(
    project.fitSections ? "Map ready · click a card to edit" : undefined,
  );
  const [editor, editRecord] = useState<RecordRequest>();
  const [path, isolate] = useState<{ id: string; draft?: Model }>();
  const [help, showHelp] = useState(false);
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => notify(undefined), 5500);
      return () => clearTimeout(timer);
    }
  }, [notice]);
  const [localModel, set] = useState(project.model),
    readOnly = room?.state.role === "viewer",
    m = readOnly ? project.model : localModel,
    [filter, filterBy] = useState(""),
    [query, find] = useState(""),
    [selected, select] = useState(""),
    [focus, center] = useState<
      | {
          id: string;
          frame?: boolean;
          fitSections?: string[];
          inTable?: boolean;
          permissions?: boolean;
          group?: "attributes" | "roles";
          actionId?: string;
          sheet?: Sheet;
        }
      | undefined
    >(
      project.fitSections
        ? { id: project.fitSections[0], fitSections: project.fitSections }
        : undefined,
    ),
    [side, toggle] = useState(innerWidth > 800),
    [reset, refresh] = useState(0),
    [matches, match] = useState<string[]>();
  // Persist edits immediately while keeping the canvas and its undo history
  // at the pre-editor snapshot until the modal closes.
  const [recordSnapshot, setRecordSnapshot] = useState<Model>();
  const local = useAutosave(
    project,
    recordSnapshot ?? m,
    !!room || guide === "welcome" || emptyLibrary,
  );
  const live = useSharedEdits(
    room,
    recordSnapshot ?? m,
    // These dialogs capture the model when opened. Rebase their edits on
    // close instead of letting a stale callback overwrite a teammate's work.
    !!editor || !!dialog || !!linking,
    (model) => {
      set(model);
      if (
        selected &&
        ![...model.objects, ...model.links].some((x) => x.id === selected)
      )
        select("");
      if (filter && !model.sections.includes(filter)) filterBy("");
    },
    () => {
      past.length = 0;
      future.length = 0;
    },
  );
  const autosave = room
    ? {
        ...local,
        whenSaved: room.whenSaved,
        status: live.conflict
          ? "Changes paused"
          : !live.connected
            ? "Reconnecting…"
            : live.dirty
              ? "Syncing…"
              : "Synced",
      }
    : local;
  const share = () => autosave.whenSaved(() => setSharing(true));
  useEffect(() => {
    const phone = matchMedia("(max-width: 800px)");
    const hideWhenOverlay = () => {
      if (phone.matches) toggle(false);
    };
    phone.addEventListener("change", hideWhenOverlay);
    return () => phone.removeEventListener("change", hideWhenOverlay);
  }, []);
  useEffect(() => {
    document.title = m.title + " · Objectify";
  }, [m.title]);
  useEffect(() => {
    let live = true;
    match(undefined);
    const timer = setTimeout(
      () =>
        search(m, query)
          .then((ids) => {
            if (live && query) match(ids);
          })
          .catch(console.error),
      120,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [m, query]);
  const visible = m.objects.filter(
    (o) =>
      (!filter || o.section === filter) &&
      (!query ||
        (matches
          ? matches.includes(o.id)
          : [o.name, o.definition, o.views, o.actions, o.access, o.section]
              .join(" ")
              .toLowerCase()
              .includes(query.toLowerCase()))),
  );
  function showRecord(id: string, toTable: boolean) {
    const link = m.links.find((l) => l.id === id);
    const ids = link ? [link.source, link.target] : [id];
    if (ids.some((key) => !visible.some((o) => o.id === key))) {
      filterBy("");
      find("");
    }
    if (toTable) session.current.sheet = link ? "Relationships" : "Objects";
    select(id);
    // Only the destination should consume this request during route transitions.
    center({ id, inTable: toTable });
    navigate(toTable ? "/table" : "/");
  }
  function begin() {
    notify(undefined);
    past.push(m);
    if (past.length > 80) past.shift();
    future.length = 0;
  }
  function update(next: Model, drag = false) {
    if (readOnly) return;
    if (!drag) begin();
    set(
      drag ||
        (next.tables === m.tables &&
          next.objects === m.objects &&
          next.sections === m.sections &&
          next.links === m.links)
        ? next
        : normalize(next),
    );
  }
  function history(back: boolean) {
    const next = (back ? past : future).pop();
    if (next) {
      (back ? future : past).push(m);
      notify(undefined);
      set(next);
      select("");
      filterBy("");
    }
  }
  function patch(id: string, v: Partial<Obj>) {
    const changed = m.objects.find((o) => o.id === id);
    if (changed && v.section !== undefined && changed.section !== v.section) {
      update(place(m, id, v.section));
      return;
    }
    if (
      changed &&
      v.name &&
      m.objects.some(
        (t) => t !== changed && t.x === changed.x && t.y === changed.y,
      )
    ) {
      let x = changed.x + 340;
      while (
        m.objects.some(
          (t) => Math.abs(x - t.x) < 300 && Math.abs(t.y - changed.y) < 210,
        )
      )
        x += 340;
      v = { ...v, x };
    }
    update({
      ...m,
      objects: m.objects.map((o) => (o.id === id ? { ...o, ...v } : o)),
    });
  }
  function connect(source: string, target: string, label = "") {
    if (source === target) return;
    const l = { id: uid(), source, target, label };
    update({ ...m, links: [...m.links, l] });
    select(l.id);
    if (linking) {
      if (![source, target].every((id) => visible.some((o) => o.id === id))) {
        find("");
        filterBy("");
      }
      center({ id: l.id, inTable: isTable });
    }
  }
  function add(drop?: Drop, copy?: Obj, sectionName?: string) {
    if (isAgents) navigate("/");
    editRecord({
      kind: "create",
      drop,
      copy,
      section:
        sectionName ??
        (filter || (m.sections.length === 1 ? m.sections[0] : "")),
    });
  }
  function showAgent(id: string, pane: AgentPane = "overview") {
    if (innerWidth <= 800) toggle(false);
    navigate(agentPath(id, pane));
  }
  function createAgent(request: AgentRequest = {}) {
    requestAgent(request);
  }
  function saveAgent(agent: Agent, continuing = false) {
    const t = m.tables!;
    const agents = t.agents.some((a) => a.id === agent.id)
      ? t.agents.map((a) => (a.id === agent.id ? agent : a))
      : [...t.agents, agent];
    update({ ...m, tables: { ...t, agents } }, continuing);
  }
  function expand(id: string) {
    const link = m.links.some((l) => l.id === id);
    const rows = isTable ? session.current.rows : [];
    const order = rows.includes(id)
      ? [...rows]
      : (link ? m.links : visible).map((r) => r.id);
    editRecord({ kind: "edit", id, order });
  }
  function finishRecord(id?: string, next = recordSnapshot) {
    editRecord(undefined);
    setRecordSnapshot(undefined);
    if (next && next !== m) {
      begin();
      set(next);
    }
    if (!id) return;
    const model = next ?? m;
    const link = model.links.find((l) => l.id === id);
    const ids = link ? [link.source, link.target] : [id];
    if (
      ids.some((key) => !visible.some((o) => o.id === key)) ||
      (query && next && next !== m)
    ) {
      find("");
      filterBy("");
    }
    select(id);
    if (id !== selected || isTable) center({ id, inTable: isTable });
  }
  function remove(id: string, merge?: string) {
    const links = m.links
      .filter(
        (l) => l.id !== id && (merge || ![l.source, l.target].includes(id)),
      )
      .map((l) => ({
        ...l,
        source: l.source === id ? merge! : l.source,
        target: l.target === id ? merge! : l.target,
      }))
      .filter((l) => l.source !== l.target);
    update({ ...m, objects: m.objects.filter((o) => o.id !== id), links });
    if (!merge)
      notify(
        m.links.some((a) => a.id === id)
          ? "Relationship deleted"
          : "Object deleted",
      );
    select(merge || "");
  }
  function section(old = "", supplied?: string) {
    if (supplied === undefined) {
      ask({
        title: old ? "Edit section" : "New section",
        label: "Section name",
        value: old,
        submit: old ? "Save" : "Add section",
        validate: (value) =>
          value !== old && m.sections.includes(value)
            ? "This section already exists."
            : undefined,
        save: (value) => section(old, value),
        remove: old ? () => section(old, "") : undefined,
      });
      return;
    }
    const name = supplied.trim();
    if (name == null || name === old) return;
    if (m.sections.includes(name)) {
      alert("Section already exists");
      return;
    }
    const next = restoreFrames({
      ...m,
      tables: {
        ...m.tables!,
        sections: m.tables!.sections.map((s) =>
          s.name === old ? { ...s, name } : s,
        ),
      },
      frames: old
        ? m.frames.map((f) => (f.name === old ? { ...f, name } : f))
        : m.frames,
      sections: old
        ? m.sections.map((a) => (a === old ? name : a)).filter(Boolean)
        : [...m.sections, name],
      objects: old
        ? m.objects.map((o) =>
            o.section === old ? { ...o, section: name } : o,
          )
        : m.objects,
    });
    update(next);
    if (!old) {
      filterBy("");
      find("");
      select("");
      center({ id: name, frame: true });
    }
    if (filter === old && old) filterBy(name);
    if (!name) notify("Section removed · objects unassigned");
  }
  function appendSection(next: Model) {
    update(restoreFrames(next));
    filterBy("");
    find("");
    select("");
    if (isAgents) navigate("/agents", { replace: true });
    session.current = workspace();
    center(undefined);
    refresh(reset + 1);
  }
  function openProject(next: EditorProject | undefined) {
    if (next?.fitSections) navigate("/");
    else if (isAgents) navigate("/agents", { replace: true });
    activate(next);
  }
  function createProject(next: Model, fitSections?: string[]) {
    const model = prepare(next);
    autosave.whenSaved(() =>
      openProject({ id: uid(), revision: 0, model, fitSections }),
    );
  }
  function blank() {
    createProject({
      title: "Untitled model",
      objects: [],
      links: [],
      sections: [],
      frames: [],
    });
  }
  function newModel() {
    if (hiddenGuide()) blank();
    else
      autosave.whenSaved(() => {
        showLibrary(false);
        showGuide("blank");
      });
  }
  function showSnapshot(view: SnapshotView) {
    autosave.whenSaved(() => showSnapshots(view));
  }
  function downloadProject() {
    try {
      exportSnapshot(project.id, m);
    } catch {
      notify("Couldn’t export this project. Try exporting a CSV.");
    }
  }
  const sectionColor = (name: string) =>
    m.tables!.sections.find((s) => s.name === name)?.color || colors[5];
  return {
    room,
    live,
    readOnly,
    following,
    follow,
    gather,
    setGather,
    spotlight,
    spotlightMe,
    sharing,
    setSharing,
    share,
    projectId: project.id,
    availability,
    accessOpen,
    showAccess,
    accessLabel: availability.installed
      ? "Offline access"
      : "Install Objectify",
    library,
    snapshots,
    closeSnapshots: () => showSnapshots(undefined),
    previewFile: (file: File) => showSnapshot({ file }),
    versionHistory: () => showSnapshot("history"),
    saveVersion: () => showSnapshot("save"),
    downloadProject,
    openLibrary: () => autosave.whenSaved(() => showLibrary(true)),
    closeLibrary: () => showLibrary(false),
    openProject,
    createProject,
    autosave,
    canUndo: !!past.length,
    canRedo: !!future.length,
    session: session.current,
    showRecord,
    showSheet(sheet: Sheet) {
      select("");
      session.current.sheet = sheet;
      center({ id: "", inTable: true, sheet });
      navigate("/table");
    },
    showPermissions(
      id: string,
      actionId?: string,
      group?: "attributes" | "roles",
    ) {
      select("");
      center({ id, inTable: true, permissions: true, actionId, group });
      navigate("/table");
    },
    isTable,
    isAgents,
    agentId: agentRoute?.params.agentId,
    agentPane: agentRoute?.params.pane,
    showAgent,
    createAgent,
    saveAgent,
    agentRequest,
    requestAgent,
    ask,
    showHelp,
    guide,
    showGuide,
    blank,
    newModel,
    dialog,
    help,
    notice,
    notify,
    sectionColor,
    m,
    update,
    patch,
    selected: isAgents ? "" : selected,
    select,
    path,
    isolate,
    visible,
    filter,
    filterBy,
    query,
    find,
    side,
    toggle,
    connect,
    linking,
    askLink,
    add,
    expand,
    editor,
    finishRecord,
    recordSnapshot,
    setRecordSnapshot,
    focus,
    center,
    begin,
    history,
    remove,
    section,
    appendSection,
    reset,
    status: autosave.status,
    color: (o: Obj) => o.color || sectionColor(o.section),
  };
}
function App({
  project,
  activate,
  room,
}: {
  project: EditorProject;
  activate: Activate;
  room?: Room;
}) {
  const navigate = useNavigate();
  const c = useModel(project, activate, room),
    { m, side, selected } = c;
  const [menu, open] = useState(false);
  const [palette, showPalette] = useState(false);
  const [account, showAccount] = useState(false);
  const [email, setEmail] = useState(
    () => room?.email ?? (multiplayer ? lastEmail() : undefined),
  );
  const checkingAccount = account || c.library || c.sharing;
  useEffect(() => {
    // A session lookup must never hold up opening or saving a local model.
    if (!multiplayer || room || checkingAccount) return;
    let active = true;
    const sync = () => {
      setEmail(lastEmail());
      if (navigator.onLine)
        request<Identity>("session")
          .then((user) => {
            if (active) setEmail(user.email);
          })
          .catch(() => {});
    };
    sync();
    window.addEventListener("focus", sync);
    window.addEventListener("online", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      active = false;
      window.removeEventListener("focus", sync);
      window.removeEventListener("online", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, [checkingAccount, room]);
  const signIn = () => c.autosave.whenSaved(() => showAccount(true));
  const { isTable: table, isAgents: agents } = c;
  useEffect(() => {
    function search(e: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) return;
      if (
        (e.metaKey || e.ctrlKey) &&
        e.altKey &&
        e.code === "KeyS" &&
        !e.isComposing
      ) {
        e.preventDefault();
        open(false);
        if (!e.repeat) c.saveVersion();
        return;
      }
      if (isPathShortcut(e)) {
        const target = e.target as HTMLElement;
        const record =
          target.closest<HTMLElement>("[data-path-record]")?.dataset.pathRecord;
        if (
          document.querySelector(":popover-open") ||
          (target.closest("input,textarea,select,[contenteditable=true]") &&
            !record)
        )
          return;
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) {
          open(false);
          c.isolate({ id: record ?? selected });
        }
        return;
      }
      if (!isPaletteShortcut(e)) return;
      e.preventDefault();
      e.stopPropagation();
      open(false);
      showPalette(true);
    }
    window.addEventListener("keydown", search, true);
    return () => window.removeEventListener("keydown", search, true);
  }, [selected, c.isolate]);
  useEffect(() => {
    function handle(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        document.querySelector("dialog[open],:popover-open")
      )
        return;
      const typing = (e.target as HTMLElement).matches(
        "input,select,textarea,[contenteditable=true]",
      );
      if (e.key === "Escape") {
        if (menu) open(false);
        else if (agents) {
          if (innerWidth <= 800) c.toggle(false);
        } else if (c.selected) c.select("");
        else if (c.query) c.find("");
        else if (c.filter) c.filterBy("");
      }
      if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key.toLowerCase() === "e" && c.selected) {
          e.preventDefault();
          c.expand(c.selected);
        }
        if (e.key === "?") {
          e.preventDefault();
          c.showHelp(true);
        }
        if (e.key === "/") {
          e.preventDefault();
          const directory = document.querySelector<HTMLInputElement>(
            "[data-agent-search]",
          );
          if (directory) {
            directory.select();
            return;
          }
          const search = () =>
            document.querySelector<HTMLInputElement>("aside input")?.select();
          if (c.side) search();
          else {
            c.toggle(true);
            requestAnimationFrame(search);
          }
        }
      }
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "z" &&
        !(e.target as HTMLElement).matches("input,textarea")
      ) {
        e.preventDefault();
        c.history(!e.shiftKey);
      }
    }
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  });
  return (
    <div
      className={s.app}
      onClick={() => open(false)}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        const target = (e.target as HTMLElement).closest("dialog");
        if (target && !target.hasAttribute("data-project-drop")) {
          e.dataTransfer.dropEffect = "none";
          return;
        }
        e.dataTransfer.dropEffect = "copy";
        (target ?? e.currentTarget).setAttribute("data-file-hover", "");
      }}
      onDragLeave={(e) => {
        if (
          e.relatedTarget instanceof Node &&
          e.currentTarget.contains(e.relatedTarget)
        )
          return;
        document
          .querySelectorAll("[data-file-hover]")
          .forEach((el) => el.removeAttribute("data-file-hover"));
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        document
          .querySelectorAll("[data-file-hover]")
          .forEach((el) => el.removeAttribute("data-file-hover"));
        const modal = (e.target as HTMLElement).closest("dialog");
        if (modal && !modal.hasAttribute("data-project-drop")) return;
        open(false);
        const file = e.dataTransfer.files[0];
        if (file) c.previewFile(file);
      }}
    >
      <nav data-sidebar={side} data-multiplayer={multiplayer || undefined}>
        <button
          className={s.brand}
          aria-label="Projects"
          title="Open project library"
          onClick={c.openLibrary}
        >
          <img width="28" height="28" alt="" src={brand} />
          <Wordmark />
          <span>
            <Library /> Projects
          </span>
        </button>

        <button
          aria-expanded={menu}
          className={s.title}
          onClick={(e) => {
            e.stopPropagation();
            open(!menu);
          }}
        >
          <span>{m.title}</span>
          <ChevronDown />
        </button>
        {menu && (
          <div className={s.menu}>
            <button onClick={c.openLibrary}>
              <Library />
              Project library
            </button>
            <button
              onClick={() => {
                c.ask({
                  title: "Rename model",
                  label: "Model name",
                  value: m.title,
                  submit: "Save",
                  save: (title) => c.update({ ...m, title }),
                });
              }}
            >
              <PenLine />
              Rename model
            </button>
            <button onClick={c.newModel}>
              <FilePlus />
              New model
            </button>
            <button onClick={() => c.createProject(example)}>
              <FolderOpen />
              Load file management
            </button>
            <ProjectFiles
              preview={c.previewFile}
              create={c.createProject}
              error={alert}
              closeMenu={() => open(false)}
            />
            <hr />
            {multiplayer && (
              <button onClick={c.share}>
                <ShareIcon />
                Share model
              </button>
            )}
            <button
              onClick={c.saveVersion}
              aria-keyshortcuts="Meta+Alt+S Control+Alt+S"
            >
              <BookmarkPlus />
              Save version
            </button>
            <button onClick={c.versionHistory}>
              <History />
              Version history
            </button>
            <hr />
            <button onClick={c.downloadProject}>
              <FileDown />
              Export .ooux
            </button>
            <button onClick={() => download(m)}>
              <Download />
              Export CSV
            </button>

            {import.meta.env.PROD && (
              <button
                className={s.installOption}
                aria-label={c.accessLabel}
                onClick={() => c.showAccess(true)}
              >
                <MonitorDown />
                <span>
                  {c.accessLabel}
                  <OfflineStatus c={c} />
                </span>
              </button>
            )}
          </div>
        )}
        <div className={s.tabs}>
          <NavLink to="/" className={!table && !agents ? s.current : ""}>
            <Workflow />
            Diagram
          </NavLink>
          <NavLink to="/table" className={table ? s.current : ""}>
            <Table2 />
            Table
          </NavLink>
          <NavLink to="/agents" className={agents ? s.current : ""}>
            <Bot />
            Agents
          </NavLink>
        </div>
        <div className={s.right}>
          <button
            aria-label="Search and commands"
            aria-keyshortcuts="Meta+/ Control+/"
            title={"Search and commands (" + paletteShortcut + ")"}
            className={s.command}
            onClick={() => showPalette(true)}
          >
            <Search />
            <kbd>{paletteShortcut}</kbd>
          </button>
          <button
            disabled={!c.canUndo}
            title="Undo"
            onClick={() => c.history(true)}
          >
            <Undo2 />
          </button>
          <button
            disabled={!c.canRedo}
            title="Redo"
            onClick={() => c.history(false)}
          >
            <Redo2 />
          </button>
          <i />
          {multiplayer && <ShareButton c={c} />}
          <button
            aria-label={agents ? "Add agent" : "Add object"}
            className={s.primary}
            onClick={() => (agents ? c.createAgent() : c.add())}
          >
            <Plus />
            {agents ? "Add agent" : "Add object"}
          </button>
          {multiplayer && c.guide !== "welcome" && (
            <AccountButton
              color={c.live.colors?.[email ?? ""]}
              email={email}
              open={email ? c.openLibrary : signIn}
            />
          )}
        </div>
      </nav>
      <main>
        {c.library && <ProjectLibrary c={c} />}
        {c.accessOpen && <AppAccess c={c} />}
        <SaveWarning c={c} />
        <Sidebar key={"sidebar-" + c.reset} {...c} />
        {!agents && !side && (
          <button
            className={s.reveal}
            title="Show sidebar"
            onClick={() => c.toggle(true)}
          >
            <PanelLeft />
          </button>
        )}
        <Suspense
          fallback={
            <div className={s.loading} role="status">
              Opening {agents ? "agents" : table ? "table" : "diagram"}…
            </div>
          }
        >
          {agents ? (
            <Agents key={c.reset} {...c} />
          ) : table ? (
            <Table key={c.reset} {...c} />
          ) : (
            <Diagram key={c.reset} {...c} />
          )}
        </Suspense>
        {selected && <Inspector key={selected} {...c} />}
        {c.notice && (
          <div role="status" className={s.toast}>
            {c.notice}
            {c.notice === "Version saved" ? (
              <button
                onClick={() => {
                  c.notify(undefined);
                  c.versionHistory();
                }}
              >
                View history
              </button>
            ) : (
              c.canUndo && <button onClick={() => c.history(true)}>Undo</button>
            )}
            <button aria-label="Dismiss" onClick={() => c.notify(undefined)}>
              <X />
            </button>
          </div>
        )}
        {c.guide && (
          <Guide
            mode={c.guide}
            openLibrary={multiplayer ? c.openLibrary : undefined}
            signIn={multiplayer && !email ? signIn : undefined}
            blank={c.blank}
            importModel={c.createProject}
            previewFile={c.previewFile}
            model={m}
            close={() => c.showGuide(undefined)}
            create={(next, sections) => {
              if (c.guide !== "replay") {
                c.createProject(next, sections);
                return;
              }
              c.appendSection(next);
              c.showGuide(undefined);
              c.notify("Map ready · click a card to edit");
              c.center({ id: sections[0], fitSections: sections });
              if (innerWidth <= 800) c.toggle(false);
              navigate("/");
            }}
          />
        )}
        {palette && <CommandPalette c={c} close={() => showPalette(false)} />}
        {c.agentRequest && <AgentCreate c={c} request={c.agentRequest} />}
        {c.editor && <RecordEditor c={c} request={c.editor} />}
        {c.path &&
          (c.path.id ? (
            <Suspense fallback={null}>
              <PathView
                model={c.path.draft ?? m}
                id={c.path.id}
                color={c.color}
                close={() => c.isolate(undefined)}
              />
            </Suspense>
          ) : (
            <CommandPalette c={c} pickPath close={() => c.isolate(undefined)} />
          ))}
        {c.help && <Shortcuts close={() => c.showHelp(false)} />}
        {c.linking && (
          <RelationshipDialog
            objects={m.objects}
            start={
              m.objects.find((o) => o.id === selected)?.id ??
              c.visible[0]?.id ??
              m.objects[0].id
            }
            close={() => c.askLink(false)}
            save={c.connect}
          />
        )}
        {c.dialog && (
          <NameDialog request={c.dialog} close={() => c.ask(undefined)} />
        )}
        <Suspense fallback={null}>
          {AccountDialog && account && (
            <AccountDialog
              close={() => showAccount(false)}
              signedIn={(user) => {
                showAccount(false);
                setEmail(user.email);
                if (c.guide === "welcome") c.openLibrary();
                else c.notify("Signed in · This model is still private");
              }}
            />
          )}
          {c.snapshots && <SnapshotDialogs c={c} view={c.snapshots} />}
          {ShareDialog && c.sharing && <ShareDialog c={c} />}
          {SyncWarning && room && <SyncWarning c={c} />}
        </Suspense>
      </main>
    </div>
  );
}
function Root() {
  const [project, setProject] = useState<EditorProject>();
  const [error, setError] = useState<Error>();
  const activate: Activate = (next) =>
    setProject(
      next ?? {
        id: uid(),
        revision: 0,
        model: prepare(example),
        welcome: true,
      },
    );
  useEffect(() => {
    restoreTab().then(activate).catch(setError);
  }, []);
  if (error) return <StorageError error={error} />;
  if (!project) return null;
  return (
    <App
      key={project.id + "/" + project.revision}
      project={project}
      activate={activate}
    />
  );
}

function openPrivate(project?: EditorProject) {
  if (project && !project.revision) {
    saveProject(project, project.model)
      .then(() => location.assign("/"))
      .catch(() =>
        alert("Couldn’t save a new private project. Check browser storage."),
      );
  } else location.assign("/");
}
// One anonymous open per online app load, including a cached PWA launch.
// Keep it outside React so route changes and remounts never inflate the count.
if (
  multiplayer &&
  !Admin &&
  !loginFlow() &&
  document.documentElement.hasAttribute("data-location-stats") &&
  navigator.onLine &&
  navigator.doNotTrack !== "1" &&
  !(navigator as Navigator & { globalPrivacyControl?: boolean })
    .globalPrivacyControl
) {
  void fetch("/api/open", {
    method: "POST",
    mode: "same-origin",
    credentials: "omit",
    referrerPolicy: "origin",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  }).catch(() => {});
}

createRoot(document.getElementById("root")!).render(
  <BrowserRouter basename={routeId ? "/p/" + routeId : "/"}>
    {Admin ? (
      <Suspense fallback={null}>
        <Admin />
      </Suspense>
    ) : SharedRoute && routeId ? (
      <Suspense fallback={null}>
        <SharedRoute id={routeId}>
          {(project, room) => (
            <App project={project} room={room} activate={openPrivate} />
          )}
        </SharedRoute>
      </Suspense>
    ) : (
      <Root />
    )}
  </BrowserRouter>,
);
