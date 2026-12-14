import {
  useState,
  useEffect,
  useRef,
  type MouseEvent,
  type KeyboardEvent,
} from "react";
import {
  ArrowDownAZ,
  CheckCheck,
  CircleHelp,
  CircleAlert,
  Loader,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  PanelLeft,
  Plus,
  Search,
  Waypoints,
  X,
} from "lucide-react";
import type { Context } from "../main";
import { colors, icons } from "../model";
import s from "./ui.module.scss";
import { SidebarDrag } from "./SidebarDrag";
import { Rename } from "./Rename";
import { moveSection, moveObject } from "../sections";

export function SidebarStatus({
  status,
  showHelp,
}: Pick<Context, "status" | "showHelp">) {
  return (
    <div className={s.status}>
      {status.startsWith("Save failed") ? (
        <CircleAlert color="#bf3717" />
      ) : status === "Saving…" ? (
        <Loader />
      ) : (
        <CheckCheck />
      )}
      {status}
      <button title="Keyboard shortcuts" onClick={() => showHelp(true)}>
        <CircleHelp />
      </button>
    </div>
  );
}

export function Sidebar(c: Context) {
  const normalGroups = useState<string[]>([]);
  const searchGroups = useState<string[]>([]);
  const [folded, setFolded] = c.query ? searchGroups : normalGroups;
  const [sorted, sort] = useState(false);
  const [editing, edit] = useState<{
    kind: "section" | "object";
    id: string;
  }>();
  const pending = useRef<number | undefined>(undefined);
  const stop = () => clearTimeout(pending.current);
  useEffect(() => stop, []);
  function activate(e: MouseEvent, action: () => void) {
    stop();
    if (
      e.detail === 0 ||
      innerWidth <= 800 ||
      (e.target instanceof Element && e.target.closest("svg"))
    )
      action();
    else if (e.detail === 1) pending.current = window.setTimeout(action, 235);
  }
  function reorder(from: string, to: string, after: boolean) {
    const next = moveSection(c.m, from, to, after);
    if (next !== c.m) c.update(next);
  }
  function move(id: string, section: string, target?: string, after?: boolean) {
    const next = moveObject(c.m, id, section, target, after);
    if (next === c.m) return;
    c.update(next);
    if (target) sort(false);
    expand(section);
    if (c.filter && c.filter !== section) c.filterBy("");
  }
  function rename(kind: "section" | "object", id: string) {
    stop();
    if (id) edit({ kind, id });
  }
  function finishRename(name?: string) {
    edit(undefined);
    if (!name || !editing) return;
    const selector =
      editing.kind === "section"
        ? '[data-move-section="' + CSS.escape(name) + '"]'
        : '[data-rail-item][data-connect-id="' + CSS.escape(editing.id) + '"]';
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(selector)?.focus(),
    );
  }
  function key(e: KeyboardEvent, kind: "section" | "object", id: string) {
    if (!id) return;
    if (e.key === "F2" || e.key === "Enter") {
      e.preventDefault();
      rename(kind, id);
    } else if (
      kind === "section" &&
      e.altKey &&
      (e.key === "ArrowUp" || e.key === "ArrowDown")
    ) {
      e.preventDefault();
      const after = e.key === "ArrowDown";
      const adjacent =
        c.m.sections[c.m.sections.indexOf(id) + (after ? 1 : -1)];
      if (adjacent) reorder(id, adjacent, after);
    }
  }
  if (c.isAgents) return null;
  const groups = Array.from(
    new Set([...c.m.sections, ...c.m.objects.map((o) => o.section), ""]),
  );
  const expand = (section: string) =>
    setFolded((prev) => prev.filter((f) => f !== section));
  return (
    <>
      <SidebarDrag c={c} reorder={reorder} move={move} />
      {c.side && (
        <aside aria-label="Object sections">
          <header>
            <strong>Sections</strong>
            <button title="Add section" onClick={() => c.section()}>
              <Plus />
            </button>
            <button
              title="Sort by name"
              aria-pressed={sorted}
              className={sorted ? s.active : ""}
              onClick={() => sort(!sorted)}
            >
              <ArrowDownAZ />
            </button>
            <button title="Hide sidebar" onClick={() => c.toggle(false)}>
              <PanelLeft />
            </button>
          </header>
          <div className={s.search}>
            <Search />
            <input
              aria-label="Search objects"
              title="Search"
              placeholder="Search objects…"
              value={c.query}
              onChange={(e) => {
                searchGroups[1]([]);
                c.find(e.target.value);
              }}
            />
            {!c.query && <kbd>/</kbd>}
            {c.query && (
              <button title="Clear search" onClick={() => c.find("")}>
                <X />
              </button>
            )}
          </div>
          <div className={s.groups} data-sidebar-list>
            {c.filter && (
              <button
                className={s.clear + " " + s.chosen}
                onClick={() => c.filterBy("")}
              >
                Show all sections
                <X />
              </button>
            )}
            {groups.map((section) => {
              const items = c.visible.filter((o) => o.section === section);
              if (
                (c.filter && c.filter !== section) ||
                (c.query && !items.length)
              )
                return null;
              if (sorted) items.sort((a, b) => a.name.localeCompare(b.name));
              const name = section || "Unassigned";
              const color = c.m.sections.includes(section)
                ? c.sectionColor(section)
                : colors[5];
              const open = !folded.includes(section);
              return (
                <div
                  className={s.group}
                  data-group-name={section}
                  data-empty-drop={!section && !items.length}
                  role="group"
                  aria-label={name}
                  key={section}
                >
                  {editing?.kind === "section" && editing.id === section ? (
                    <div className={s.renaming}>
                      <b style={{ background: color }} />
                      <Rename
                        label="Section name"
                        value={section}
                        close={finishRename}
                        validate={(v) =>
                          v !== section && c.m.sections.includes(v)
                            ? "Section already exists"
                            : undefined
                        }
                        save={(v) => {
                          for (const [, fold] of [normalGroups, searchGroups])
                            fold((prev) =>
                              prev.map((x) => (x === section ? v : x)),
                            );
                          c.section(section, v);
                        }}
                      />
                    </div>
                  ) : (
                    <div className={s.row} data-group-header>
                      <button
                        title={name}
                        data-move-section={section || undefined}
                        aria-expanded={open}
                        onKeyDown={(e) => key(e, "section", section)}
                        onDoubleClick={() => rename("section", section)}
                        onClick={(e) =>
                          activate(e, () => {
                            if (open) setFolded((prev) => [...prev, section]);
                            else expand(section);
                          })
                        }
                      >
                        {open ? <ChevronDown /> : <ChevronRight />}
                        <b style={{ background: color }} />
                        <span>{name}</span>
                      </button>
                      {section && (
                        <button
                          className={s.edit}
                          title={"Edit " + name + " section"}
                          onClick={() => c.section(section)}
                        >
                          <Ellipsis />
                        </button>
                      )}
                      {section ? (
                        <button
                          className={s.count}
                          title={"Filter by " + name}
                          onClick={() => {
                            c.filterBy(c.filter ? "" : section);
                            expand(section);
                            c.select("");
                          }}
                        >
                          {items.length}
                        </button>
                      ) : (
                        <small>{items.length}</small>
                      )}
                      <button
                        title={"Add object to " + name}
                        onClick={() => {
                          normalGroups[1]((prev) =>
                            prev.filter((f) => f !== section),
                          );
                          c.add(undefined, undefined, section);
                          if (innerWidth <= 800) c.toggle(false);
                        }}
                      >
                        <Plus />
                      </button>
                    </div>
                  )}
                  {open &&
                    items.map((o) => {
                      const Icon =
                        icons[o.icon as keyof typeof icons] || icons.Box;
                      if (editing?.kind === "object" && editing.id === o.id)
                        return (
                          <div key={o.id} className={s.renaming}>
                            <Icon color={c.color(o)} />
                            <Rename
                              label="Object name"
                              value={o.name}
                              close={finishRename}
                              save={(name) => c.patch(o.id, { name })}
                            />
                          </div>
                        );
                      return (
                        <button
                          key={o.id}
                          data-rail-item
                          data-path-record={o.id}
                          data-connect-id={o.id}
                          onDoubleClick={() => rename("object", o.id)}
                          onKeyDown={(e) => key(e, "object", o.id)}
                          title={o.name}
                          className={
                            s.item + " " + (c.selected === o.id ? s.chosen : "")
                          }
                          onClick={(e) =>
                            activate(e, () => {
                              c.select(o.id);
                              c.center({ id: o.id });
                              if (innerWidth <= 800) c.toggle(false);
                            })
                          }
                        >
                          <Icon color={c.color(o)} />
                          <span>{o.name || "Untitled"}</span>
                        </button>
                      );
                    })}
                </div>
              );
            })}
            {c.query && !c.visible.length && <small>No matching objects</small>}
          </div>
          <div className={s.dragHint}>
            <Waypoints />
            <kbd>
              {/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl"}
            </kbd>
            drag to connect objects
          </div>
          <SidebarStatus status={c.status} showHelp={c.showHelp} />
        </aside>
      )}
    </>
  );
}
