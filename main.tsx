import {
  NameDialog,
  RelationshipDialog,
  Shortcuts,
  type NameRequest,
} from "./components/Workspace";
import { workspace, type Sheet } from "./workspace";
import {
  CommandPalette,
  isPaletteShortcut,
  paletteShortcut,
} from "./components/CommandPalette";
import brand from "./identity.svg?url";
import { RecordEditor } from "./components/RecordEditor";
import type { RecordRequest, Drop } from "./records";
import { normalize } from "./modeling";
import { place, restoreFrames } from "./sections";
import { Suspense, useState, useEffect, useLayoutEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  NavLink,
  useLocation,
  useNavigate,
} from "react-router-dom";
import "@fontsource-variable/inter";
import "@xyflow/react/dist/style.css";
import { Diagram, PathView, Table, Inspector, Sidebar } from "./components";
import { isPathShortcut } from "./components/path";
import {
  colors,
  example,
  initialize,
  uid,
  download,
  readCSV,
  type Model,
  type Obj,
  type Link,
} from "./model";
import { load, save, search } from "./storage";
import {
  ChevronDown,
  Search,
  Workflow,
  Table2,
  Undo2,
  Redo2,
  Plus,
  PanelLeft,
  Download,
  Upload,
  FilePlus,
  PenLine,
  FolderOpen,
  X,
} from "lucide-react";
import s from "./components/ui.module.scss";
export type Context = ReturnType<typeof useModel>;
const past: Model[] = [],
  future: Model[] = [];
function useModel(initial: Model) {
  const session = useRef(workspace());
  const navigate = useNavigate();
  const isTable = useLocation().pathname === "/table";
  const [dialog, ask] = useState<NameRequest>();
  const [linking, askLink] = useState(false);
  const [notice, notify] = useState<string>();
  const [editor, editRecord] = useState<RecordRequest>();
  const [path, isolate] = useState<{ id: string; draft?: Model }>();
  const [help, showHelp] = useState(false);
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => notify(undefined), 5500);
      return () => clearTimeout(timer);
    }
  }, [notice]);
  const [m, set] = useState(() => normalize(initialize(initial))),
    [filter, filterBy] = useState(""),
    [query, find] = useState(""),
    [selected, select] = useState(""),
    [focus, center] = useState<{
      id: string;
      frame?: boolean;
      inTable?: boolean;
      permissions?: boolean;
      group?: "attributes" | "roles";
      actionId?: string;
      sheet?: Sheet;
    }>(),
    [side, toggle] = useState(innerWidth > 800),
    [reset, refresh] = useState(0),
    [matches, match] = useState<string[]>(),
    [status, statusSet] = useState("Saved locally");
  useEffect(() => {
    const phone = matchMedia("(max-width: 800px)");
    const hideWhenOverlay = () => {
      if (phone.matches) toggle(false);
    };
    phone.addEventListener("change", hideWhenOverlay);
    return () => phone.removeEventListener("change", hideWhenOverlay);
  }, []);
  useLayoutEffect(() => {
    // An older write can finish while the latest model is still saving.
    let current = true;
    statusSet("Saving…");
    save(m).then(
      () => {
        if (current) statusSet("Saved locally");
      },
      () => {
        if (current) statusSet("Save failed · export CSV");
      },
    );
    return () => {
      current = false;
    };
  }, [m]);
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
    editRecord({
      kind: "create",
      drop,
      copy,
      section:
        sectionName ??
        (filter || (m.sections.length === 1 ? m.sections[0] : "")),
    });
  }
  function expand(id: string) {
    const link = m.links.some((l) => l.id === id);
    const rows = isTable ? session.current.rows : [];
    const order = rows.includes(id)
      ? [...rows]
      : (link ? m.links : visible).map((r) => r.id);
    editRecord({ kind: "edit", id, order });
  }
  function finishRecord(next?: Model, id?: string) {
    editRecord(undefined);
    if (next && next !== m) update(next);
    if (!id) return;
    const model = next ?? m;
    const link = model.links.find((l) => l.id === id);
    const ids = link ? [link.source, link.target] : [id];
    if (
      ids.some((key) => !visible.some((o) => o.id === key)) ||
      (query && next !== m)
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
  function replace(next: Model) {
    update(restoreFrames(next));
    filterBy("");
    find("");
    select("");
    session.current = workspace();
    center(undefined);
    notify("Model replaced");
    refresh(reset + 1);
  }
  const sectionColor = (name: string) =>
    m.tables!.sections.find((s) => s.name === name)?.color || colors[5];
  return {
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
    ask,
    showHelp,
    dialog,
    help,
    notice,
    notify,
    sectionColor,
    m,
    update,
    patch,
    selected,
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
    focus,
    center,
    begin,
    history,
    remove,
    section,
    replace,
    reset,
    status,
    color: (o: Obj) => o.color || sectionColor(o.section),
  };
}
function App({ initial }: { initial: Model }) {
  const c = useModel(initial),
    { m, side, selected } = c;
  const [menu, open] = useState(false);
  const [palette, showPalette] = useState(false);
  const table = useLocation().pathname === "/table";
  useEffect(() => {
    function search(e: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) return;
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
        else if (c.selected) c.select("");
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
    <div className={s.app} onClick={() => open(false)}>
      <nav data-sidebar={side}>
        <div className={s.brand}>
          <img width="28" height="28" alt="" src={brand} />
          Objectify
        </div>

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
            <button
              onClick={() =>
                c.replace({
                  title: "Untitled model",
                  objects: [],
                  links: [],
                  sections: ["General"],
                  frames: [],
                })
              }
            >
              <FilePlus />
              New blank model
            </button>
            <button onClick={() => c.replace(example)}>
              <FolderOpen />
              Load file management
            </button>
            <button onClick={() => download(m)}>
              <Download />
              Export CSV
            </button>
            <label>
              <Upload />
              Import CSV
              <input
                hidden
                type="file"
                accept=".csv"
                onChange={async (e) => {
                  open(false);
                  try {
                    c.replace(readCSV(await e.target.files![0].text()));
                  } catch {
                    alert("Check your CSV. Each object needs a name column.");
                  }
                }}
              />
            </label>
          </div>
        )}
        <div className={s.tabs}>
          <NavLink to="/" className={!table ? s.current : ""}>
            <Workflow />
            Diagram
          </NavLink>
          <NavLink to="/table" className={table ? s.current : ""}>
            <Table2 />
            Table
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
            disabled={!past.length}
            title="Undo"
            onClick={() => c.history(true)}
          >
            <Undo2 />
          </button>
          <button
            disabled={!future.length}
            title="Redo"
            onClick={() => c.history(false)}
          >
            <Redo2 />
          </button>
          <i />
          <button
            aria-label="Add object"
            className={s.primary}
            onClick={() => c.add()}
          >
            <Plus />
            Add object
          </button>
        </div>
      </nav>
      <main>
        <Sidebar key={"sidebar-" + c.reset} {...c} />
        {!side && (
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
              Opening {table ? "table" : "diagram"}…
            </div>
          }
        >
          {table ? (
            <Table key={c.reset} {...c} />
          ) : (
            <Diagram key={c.reset} {...c} />
          )}
        </Suspense>
        {selected && <Inspector key={selected} {...c} />}
        {c.notice && (
          <div role="status" className={s.toast}>
            {c.notice}
            <button onClick={() => c.history(true)}>Undo</button>
            <button aria-label="Dismiss" onClick={() => c.notify(undefined)}>
              <X />
            </button>
          </div>
        )}
        {palette && <CommandPalette c={c} close={() => showPalette(false)} />}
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
      </main>
    </div>
  );
}
load()
  .catch(() => undefined)
  .then((m) =>
    createRoot(document.getElementById("root")!).render(
      <BrowserRouter>
        <App initial={m || example} />
      </BrowserRouter>,
    ),
  );
