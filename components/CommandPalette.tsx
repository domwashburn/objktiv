import { multiplayer } from "../multiplayer";
import { flatten } from "../structure";
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Bot,
  CornerDownLeft,
  Focus,
  FolderOpen,
  FileDown,
  BookmarkPlus,
  History,
  GraduationCap,
  Keyboard,
  Layers,
  Maximize2,
  MonitorDown,
  PanelLeft,
  Plus,
  Search,
  ShieldCheck,
  Table2,
  Users,
  Waypoints,
  Workflow,
  X,
  type LucideIcon,
} from "lucide-react";
import { guideUpdated } from "./Guide";
import type { Context } from "../main";
import { icons, type Model } from "../model";
import { sheets, sheetIcons } from "../workspace";
import { isPathShortcut, pathShortcut } from "./path";
import s from "./CommandPalette.module.scss";

export const paletteShortcut = /Mac|iPhone|iPad/.test(navigator.platform)
  ? "⌘ /"
  : "Ctrl /";
export function isPaletteShortcut(e: KeyboardEvent) {
  return (
    !e.isComposing &&
    !e.altKey &&
    (e.metaKey || e.ctrlKey) &&
    (e.key === "/" || (!e.shiftKey && e.code === "Slash"))
  );
}

type Entry = {
  group: string;
  label: string;
  icon: LucideIcon;
  detail?: string;
  color?: string;
  keywords?: string;
  fields?: string[];
  snippet?: string;
  run: () => void;
};
type Draft = { model: Model; go: (id: string) => void };

function entries(
  c: Context,
  navigate: ReturnType<typeof useNavigate>,
  draft?: Draft,
  pickPath = false,
) {
  const m = draft?.model ?? c.m;
  const results: Entry[] = [];
  const names = new Map(m.objects.map((o) => [o.id, o.name]));
  const jump = (id: string) => {
    if (pickPath) return c.isolate({ id });
    if (draft) return draft.go(id);
    if (innerWidth <= 800) c.toggle(false);
    c.showRecord(id, c.isTable);
  };
  if (!draft && !pickPath) {
    const command = (
      label: string,
      icon: LucideIcon,
      run: () => void,
      keywords = "",
      detail = "",
    ) =>
      results.push({ group: "Commands", label, icon, run, keywords, detail });
    if (
      c.selected &&
      (names.has(c.selected) || m.links.some((l) => l.id === c.selected))
    ) {
      command(
        "Expand selected record",
        Maximize2,
        () => c.expand(c.selected),
        "edit details",
        "E",
      );
      if (names.has(c.selected))
        command(
          "Edit object permissions",
          ShieldCheck,
          () => c.showPermissions(c.selected),
          "access access levels roles",
        );
    }
    command("Add object", Plus, () => c.add(), "new create");
    command(
      "Add section",
      Layers,
      () => {
        if (c.isAgents) navigate("/");
        c.section();
      },
      "new create group",
    );
    if (m.objects.length > 1)
      command(
        "Add relationship",
        Waypoints,
        () => {
          if (c.isAgents) navigate("/");
          c.askLink(true);
        },
        "new create link connect objects",
      );
    command(
      "Isolate path",
      Focus,
      () => c.isolate({ id: c.selected }),
      "trace upstream downstream relationships",
      pathShortcut,
    );
    command("Add agent", Bot, () => c.createAgent(), "new create definition");
    if (!c.isAgents || c.agentId)
      command(
        "Open agents",
        Bot,
        () => navigate("/agents"),
        "all agents access permissions",
      );
    if (c.isTable || c.isAgents)
      command("Open diagram", Workflow, () => navigate("/"), "canvas map");
    if (!c.isTable)
      command("Open table", Table2, () => navigate("/table"), "grid");
    command(
      c.side ? "Hide sidebar" : "Show sidebar",
      PanelLeft,
      () => c.toggle(!c.side),
      "toggle sections",
    );
    command(
      "Keyboard shortcuts",
      Keyboard,
      () => c.showHelp(true),
      "help hotkeys",
      "?",
    );
    command(
      "Projects",
      FolderOpen,
      c.openLibrary,
      "library open recent saved models",
    );
    if (multiplayer)
      command(
        "Share model",
        Users,
        c.share,
        "invite editor people ownership link",
      );
    command("New model", Workflow, c.newModel, "brain dump template new map");
    command(
      "Save version",
      BookmarkPlus,
      c.saveVersion,
      "named snapshot checkpoint",
      /Mac/.test(navigator.platform) ? "⌘ ⌥ S" : "Ctrl Alt S",
    );
    command(
      "Version history",
      History,
      c.versionHistory,
      "restore snapshot previous autosaves",
    );
    command(
      "Export .ooux",
      FileDown,
      c.downloadProject,
      "download portable project snapshot backup",
    );
    if (import.meta.env.PROD)
      command(
        c.accessLabel,
        MonitorDown,
        () => c.showAccess(true),
        "desktop app install offline update",
      );
    command(
      "Getting started",
      GraduationCap,
      () => c.showGuide("replay"),
      "onboarding tutorial guide help tour updates new map",
      guideUpdated() ? "Updated" : "",
    );
    for (const sheet of sheets)
      results.push({
        group: "Tables",
        label: sheet === "Attributes" ? "Access levels" : sheet,
        icon: sheetIcons[sheet],
        keywords:
          "open go to " + (sheet === "Access" ? "permissions matrix" : ""),
        run: () => c.showSheet(sheet),
      });
  }

  const columns = m.tables?.columns ?? [];
  const fields = (id: string) =>
    columns.flatMap((col) =>
      col.values[id] ? [col.name + " · " + col.values[id]] : [],
    );
  for (const o of m.objects)
    results.push({
      group: "Objects",
      label: o.name || "Untitled",
      detail: o.section || "Unassigned",
      icon: icons[o.icon as keyof typeof icons] || icons.Box,
      color: c.color(o),
      fields: [
        o.plural ?? "",
        o.aliases ?? "",
        o.definition,
        o.actions,
        o.views,
        o.notes ?? "",
        o.access,
        ...flatten(o.fields ?? []).map((field) => field.name),
        ...(o.localObjects ?? []).flatMap((x) => [x.name, x.definition ?? ""]),
        ...fields(o.id),
      ].filter(Boolean),
      run: () => jump(o.id),
    });
  if (!draft && !pickPath) {
    for (const agent of m.tables!.agents)
      results.push({
        group: "Agents",
        label: agent.name,
        icon: Bot,
        detail: agent.stage,
        fields: [
          agent.purpose,
          agent.instructions,
          agent.guardrails,
          ...agent.triggers.map((t) => t.detail),
        ],
        run: () => c.showAgent(agent.id),
      });
    for (const section of m.sections)
      results.push({
        group: "Sections",
        label: section,
        icon: Layers,
        color: c.sectionColor(section),
        detail: "Diagram",
        run: () => {
          c.find("");
          c.filterBy("");
          c.select("");
          if (innerWidth <= 800) c.toggle(false);
          c.center({ id: section, frame: true });
          navigate("/");
        },
      });
  }
  for (const link of m.links)
    results.push({
      group: "Relationships",
      icon: Waypoints,
      label: [
        names.get(link.source),
        link.label || "→",
        names.get(link.target),
      ].join(" "),
      fields: [
        ...fields(link.id),
        link.localName ?? "",
        link.relationshipNotes ?? "",
      ],
      run: () => jump(link.id),
    });
  return results;
}

// Match word prefixes in long fields so "file" doesn't surface "profile".
function fieldHit(fields: string[], term: string) {
  for (const field of fields) {
    const text = field.toLowerCase();
    for (let i = text.indexOf(term); i >= 0; i = text.indexOf(term, i + 1)) {
      if (!i || !/[\p{Letter}\p{Number}]/u.test(text[i - 1]))
        return { field, i };
    }
  }
}

// Rank a title match above a match buried in notes or a custom field.
function search(entries: Entry[], query: string) {
  const q = query.toLowerCase().trim();
  if (!q) return entries;
  const words = q.split(/\s+/);
  return entries
    .map((item) => {
      const label = item.label.toLowerCase();
      const text = [label, item.group, item.detail, item.keywords]
        .join(" ")
        .toLowerCase();
      if (label === q) return { item, score: 6 };
      if (label.startsWith(q)) return { item, score: 5 };
      if (label.includes(q)) return { item, score: 4 };
      if (words.every((w) => label.includes(w))) return { item, score: 3 };
      const missing = words.filter((w) => !text.includes(w));
      if (!missing.length) return { item, score: 2 };
      const fields = item.fields ?? [];
      const hits = missing.map((w) => fieldHit(fields, w));
      if (!hits[0] || hits.includes(undefined)) return { item, score: 0 };
      const { field, i } = hits[0];
      const start =
        i <= 42 ? 0 : Math.min(i, field.indexOf(" ", i - 30) + 1 || i);
      const snippet =
        (start ? "…" : "") + field.slice(start).replace(/\n/g, ", ");
      return { item: { ...item, snippet }, score: 1 };
    })
    .filter((hit) => hit.score)
    .sort((a, b) => b.score - a.score)
    .map((hit) => hit.item);
}

function highlight(text: string, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return text;
  const i = text.toLowerCase().indexOf(q);
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

export function CommandPalette({
  c,
  close,
  draft,
  pickPath,
}: {
  c: Context;
  close: () => void;
  draft?: Draft;
  pickPath?: boolean;
}) {
  const navigate = useNavigate();
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [index, select] = useState(0);
  const options = useMemo(
    () => entries(c, navigate, draft, pickPath),
    [c, navigate, draft, pickPath],
  );
  const matches = useMemo(() => search(options, query), [options, query]);
  const active = Math.min(index, matches.length - 1);
  const filtered = !!query.trim();
  const label = pickPath
    ? "Isolate path"
    : draft
      ? "Find a record"
      : "Search and commands";
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    el.querySelector("input")!.focus();
    return () => el.close();
  }, []);
  function choose(item: Entry) {
    dialog.current?.close();
    close();
    item.run();
  }
  function move(next: number) {
    if (!matches.length) return;
    const row = (next + matches.length) % matches.length;
    select(row);
    dialog.current
      ?.querySelector("#result-" + row)
      ?.scrollIntoView({ block: "nearest" });
  }
  return (
    <dialog
      ref={dialog}
      className={s.palette}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        if (
          e.key === "Escape" ||
          isPaletteShortcut(e.nativeEvent) ||
          (pickPath && isPathShortcut(e.nativeEvent))
        ) {
          e.preventDefault();
          close();
        }
      }}
    >
      <div className={s.bar}>
        <Search />
        <input
          role="combobox"
          aria-label={label}
          aria-controls="search-results"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? "result-" + active : undefined}
          placeholder={
            pickPath
              ? "Choose an object or relationship…"
              : draft
                ? "Search objects and relationships…"
                : "Search the model or run a command…"
          }
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            select(0);
            dialog.current!.querySelector("#search-results")!.scrollTop = 0;
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              move(active + (e.key === "ArrowDown" ? 1 : -1));
            } else if (e.key === "Enter" && active >= 0) {
              e.preventDefault();
              choose(matches[active]);
            }
          }}
        />
        <button aria-label="Close search" onClick={close}>
          <kbd>Esc</kbd>
          <X />
        </button>
      </div>
      <div
        id="search-results"
        className={s.list}
        role="listbox"
        aria-label="Results"
      >
        {matches.map((item, i) => (
          <Fragment key={i}>
            {!filtered && item.group !== matches[i - 1]?.group && (
              <h3 role="presentation">{item.group}</h3>
            )}
            <button
              role="option"
              id={"result-" + i}
              aria-selected={i === active}
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={(e) => {
                if (e.movementX || e.movementY) select(i);
              }}
              onClick={() => choose(item)}
            >
              <item.icon color={item.color} />
              <span>
                {highlight(item.label, query)}
                {item.snippet && (
                  <small>{highlight(item.snippet, query)}</small>
                )}
              </span>
              <small>
                {filtered &&
                item.group !== "Objects" &&
                item.detail !== "Updated"
                  ? item.group
                  : item.detail}
              </small>
              {i === active && <CornerDownLeft />}
            </button>
          </Fragment>
        ))}
      </div>
      {!matches.length && (
        <div role="status" className={s.empty}>
          No results found
        </div>
      )}
      <footer>
        <span>
          {pickPath ? "Isolate path" : draft ? "In this model" : c.m.title}
        </span>
        <kbd>↑</kbd>
        <kbd>↓</kbd> Navigate <kbd>↵</kbd> {draft ? "Open" : "Select"}
      </footer>
    </dialog>
  );
}
