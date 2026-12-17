import { fieldPreview } from "../activity";
import { flatten } from "../structure";
import {
  Fragment,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
} from "@tanstack/react-table";
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  ChevronDown,
  Columns3,
  Maximize2,
  Search,
  ListFilter,
  Layers,
  Trash2,
  ArrowUpRight,
  Eye,
  UnfoldVertical,
  FoldVertical,
  Tags,
  List,
  Table2,
  Plus,
  X,
} from "lucide-react";
import type { Context } from "../main";
import { objectColumns, sheets as tabs, sheetIcons } from "../workspace";
import { RelationshipDialog } from "./Workspace";
import { RelationshipRow } from "./RelationshipRow";
import { AccessBar, ActionMatrix, Attributes, Preview } from "./Access";
import {
  actionAccess,
  enabled,
  gated,
  modeNames,
  principals,
  grants,
  requirement,
  canRead,
  assignPermissions,
  permissionsFor,
  operations,
  sources,
  type Attribute,
} from "../access";
import { colors, icons, uid, type Link, type Obj } from "../model";
import {
  item,
  withItems,
  type Tables,
  type Item,
  type Role,
  type SectionInfo,
} from "../modeling";
import {
  Dot,
  navigateCells,
  LongText,
  RecordPicker,
  Popup,
  Select,
  TextCell,
  type Choice,
} from "./Cells";
import s from "./Table.module.scss";

const fields = {
  Objects: objectColumns,
  Relationships: {
    From: 160,
    Label: 150,
    To: 160,
    Line: 110,
    Direction: 126,
    Color: 110,
    "Local name": 180,
    "Relationship notes": 220,
  },
  Actions: {
    Object: 160,
    Action: 180,
    Kind: 110,
    Description: 240,
    "Who can": 220,
    Order: 80,
  },
  Views: {
    Object: 160,
    View: 180,
    Kind: 120,
    Shows: 240,
    "Who can view": 220,
    Prototype: 220,
    Image: 180,
  },
  Sections: {
    Section: 200,
    Description: 300,
    Color: 120,
    Order: 80,
    Objects: 260,
  },
  Roles: { Role: 200, Color: 120, Order: 80, "Can read": 300, Access: 145 },
  Attributes: {},
  Access: { Object: 168, "Access by": 222 },
};
type Tab = keyof typeof fields;
const byOrder = (a: { order?: number }, b: { order?: number }) =>
  (a.order ?? 0) - (b.order ?? 0);
const toggle = (ids: string[], id: string) =>
  ids.includes(id) ? ids.filter((a) => a !== id) : [...ids, id];
type Cell = { value: string; node: ReactNode };
type RecordRow = {
  id: string;
  link?: Link;
  attributeSummary?: ReactNode;
  group?: string;
  cells: Cell[];
  remove?: () => void;
};
const cell = (value: string, node: ReactNode): Cell => ({ value, node });
const text = (
  label: string,
  v: string | undefined,
  change: (v: string) => void,
  placeholder?: string,
) =>
  cell(
    v ?? "",
    <TextCell
      label={label}
      value={v ?? ""}
      change={change}
      placeholder={placeholder}
      numeric={label === "Order"}
    />,
  );
const long = (
  label: string,
  v: string | undefined,
  change: (v: string) => void,
) => cell(v ?? "", <LongText value={v ?? ""} label={label} change={change} />);
function select(
  label: string,
  value: string,
  options: (Choice | string)[],
  change: (v: string) => void,
) {
  const choices = options.map((o) =>
    typeof o === "string" ? { id: o, name: o } : o,
  );
  return cell(
    choices.find((o) => o.id === value)?.name ?? "",
    <Select {...{ choices, label, value, change }} />,
  );
}
function reference(
  label: string,
  value: string,
  choices: Choice[],
  change: (id: string) => void,
) {
  return cell(
    choices.find((o) => o.id === value)?.name ?? "",
    <RecordPicker single selected={[value]} {...{ label, choices, change }} />,
  );
}
const color = (value: string, change: (v: string) => void) =>
  cell(
    value,
    <label className={s.color}>
      <input
        aria-label="Color"
        type="color"
        value={value}
        onChange={(e) => change(e.target.value)}
      />
      {value}
    </label>,
  );
const list = (objects: Choice[]) => {
  const value = objects.map((o) => o.name).join(", ");
  return cell(
    value,
    <span className={s.list} title={value}>
      {value || "—"}
    </span>,
  );
};
export function Table(c: Context) {
  const [tab, setTab] = useState<Tab>(c.session.sheet),
    [role, setRole] = useState(c.session.role);
  const [mode, setMode] = useState(c.session.accessMode);
  const [actionId, focusAction] = useState<string>();
  const t = c.m.tables!,
    roles = [...t.roles].sort(byOrder);
  const [paired, pair] = useState(c.session.pairedRole);
  const attribute = t.attributes.find((a) => a.id === role);
  const pairable =
    !!attribute && c.m.objects.some((o) => gated(o) || o.accessBy === "Both");
  const selectedRole = roles.find((r) => r.id === (pairable ? paired : role));
  const preferred =
    c.m.objects.find((o) => enabled(o, "attributes")) ?? c.m.objects[0];
  const [scope, setScope] = useState(
    c.session.permissionObject ?? preferred?.id ?? "",
  );
  const [start, setStart] = useState(role);
  const object = c.m.objects.find((o) => o.id === scope);
  const choose = (id: string) => {
    c.session.permissionObject = id;
    setScope(id);
  };
  const goAttributes = (id: string) => {
    c.select("");
    choose(id);
    setTab("Attributes");
  };
  const preview = (id: string, principal: string) => {
    c.select("");
    choose(id);
    setStart(principal);
    setTab("Access");
    setMode("Preview");
  };
  const tablist = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    c.session.sheet = tab;
    c.session.role = role;
    c.session.pairedRole = paired;
    c.session.accessMode = mode;
  }, [tab, role, mode, paired]);
  useLayoutEffect(() => {
    if (role && !selectedRole && !attribute) setRole("");
    if (c.focus?.sheet) {
      setTab(c.focus.sheet);
      c.center(undefined);
      return;
    }
    if (c.focus?.permissions) {
      const { id } = c.focus;
      choose(id);
      focusAction(c.focus.actionId);
      if (c.focus.actionId) {
        setTab("Access");
        setMode("Actions");
      } else if (
        c.focus.group === "attributes" ||
        (!c.focus.group &&
          c.m.objects.some((o) => o.id === id && enabled(o, "attributes")))
      )
        goAttributes(id);
      else {
        setRole("");
        setTab("Access");
        setMode("Matrix");
        const access = c.session.sheets.get("Access");
        if (access) access.query = "";
      }
      c.center(undefined);
      return;
    }
    if (c.focus && !c.focus.frame && c.focus.inTable !== false) {
      const link = c.m.links.find((l) => l.id === c.focus?.id);
      setTab(link ? "Relationships" : "Objects");
      const ids = link ? [link.source, link.target] : [c.focus.id];
      if (
        c.m.objects.some(
          (o) => ids.includes(o.id) && !canRead(o, selectedRole, attribute),
        )
      )
        setRole("");
    }
  }, [c.focus, c.m.tables, role]);
  useLayoutEffect(() => {
    const list = tablist.current!;
    const observer = new ResizeObserver(() =>
      list
        .querySelector<HTMLElement>('[aria-selected="true"]')
        ?.scrollIntoView({ block: "nearest", inline: "nearest" }),
    );
    observer.observe(list);
    return () => observer.disconnect();
  }, [tab]);
  const counts = [
    c.m.objects.length,
    c.m.links.length,
    t.actions.length,
    t.views.length,
    t.sections.length,
    roles.length,
    t.attributes.length,
    c.m.objects.length,
  ];
  return (
    <div className={s.workspace}>
      <div className={s.bar} data-sidebar={c.side}>
        <div ref={tablist} role="tablist" aria-label="Model tables">
          {tabs.map((name, i) => {
            const TabIcon = sheetIcons[name];
            return (
              <button
                role="tab"
                key={name}
                aria-selected={tab === name}
                tabIndex={tab === name ? 0 : -1}
                onKeyDown={(e) => {
                  const delta =
                    e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
                  if (!delta) return;
                  e.preventDefault();
                  const next = (i + delta + tabs.length) % tabs.length;
                  setTab(tabs[next]);
                  c.select("");
                  tablist.current?.querySelectorAll("button")[next].focus();
                }}
                onClick={() => {
                  setTab(name);
                  c.select("");
                }}
              >
                <TabIcon />
                {name === "Attributes" ? "Access levels" : name}
                <small>{counts[i]}</small>
              </button>
            );
          })}
        </div>
        {tab !== "Attributes" && tab !== "Access" && (
          <label>
            <Eye /> View as{" "}
            <select
              aria-label="View as"
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                pair("");
              }}
            >
              <option value="">All records</option>
              <optgroup label="Roles">
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Access levels">
                {t.attributes.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
        )}
        {pairable && tab !== "Attributes" && tab !== "Access" && (
          <label>
            Role
            <select
              aria-label="View with role"
              value={selectedRole?.id ?? ""}
              onChange={(e) => pair(e.target.value)}
            >
              <option value="">No role</option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {tab === "Access" && (
        <AccessBar
          mode={mode}
          change={(v) =>
            v === "Preview"
              ? preview(object?.id ?? preferred?.id ?? "", role)
              : setMode(v)
          }
          attributes={() => goAttributes(object?.id ?? preferred?.id ?? "")}
        />
      )}
      {tab === "Attributes" ? (
        <Attributes
          c={c}
          object={object}
          choose={choose}
          preview={(a) => preview(scope, a?.id ?? role)}
        />
      ) : tab === "Access" && mode === "Actions" ? (
        <ActionMatrix
          key={actionId}
          c={c}
          object={object ?? preferred}
          choose={choose}
          focusId={actionId}
        />
      ) : tab === "Access" && mode === "Preview" ? (
        <Preview
          key={scope}
          c={c}
          object={object ?? preferred}
          choose={(id) => {
            choose(id);
            setStart("");
          }}
          start={start}
          configure={() => goAttributes(object?.id ?? preferred?.id ?? "")}
        />
      ) : (
        <Grid
          key={tab}
          c={c}
          tab={tab}
          goAttributes={goAttributes}
          preview={preview}
          role={tab === "Access" ? undefined : selectedRole}
          attribute={tab === "Access" ? undefined : attribute}
          clearRole={() => setRole("")}
        />
      )}
    </div>
  );
}
function Grid({
  c,
  tab,
  role,
  attribute,
  preview,
  clearRole,
  goAttributes,
}: {
  c: Context;
  tab: Exclude<Tab, "Attributes">;
  goAttributes: (id: string) => void;
  preview: (id: string, principal: string) => void;
  attribute?: Attribute;
  role?: Role;
  clearRole: () => void;
}) {
  const { m, update } = c,
    t = m.tables!,
    access = tab === "Access";
  const [saved] = useState(() => c.session.sheets.get(tab));

  const [asList, showList] = useState(
    tab === "Relationships" && c.session.relationshipList,
  );
  function switchList(list: boolean) {
    c.session.relationshipList = list;
    showList(list);
    if (m.links.some((l) => l.id === c.selected)) reveal(c.selected);
    else scroller.current?.scrollTo(0, 0);
  }
  const [query, filter] = useState(saved?.query ?? ""),
    [grouped, group] = useState(saved?.grouped ?? true),
    [closed, fold] = useState<string[]>(saved?.closed ?? []),
    [hidden, hide] = useState<string[]>(saved?.hidden ?? []),
    [sorting, sort] = useState<SortingState>(saved?.sorting ?? []),
    [sizing, resize] = useState(saved?.sizing ?? {}),
    [creating, create] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = scroller.current!;
    if (saved) el.scrollTo(saved.left, saved.top);
  }, []);
  useLayoutEffect(() => {
    const el = scroller.current!;
    return () => {
      c.session.sheets.set(tab, {
        query,
        grouped,
        closed,
        hidden,
        sorting,
        sizing,
        left: el.scrollLeft,
        top: el.scrollTop,
      });
    };
  }, [query, grouped, closed, hidden, sorting, sizing]);
  function reveal(id: string, edit = false) {
    requestAnimationFrame(() => {
      const row = scroller.current?.querySelector<HTMLElement>(
        '[data-row="' + CSS.escape(id) + '"]',
      );
      if (!row) return;
      row.scrollIntoView({ block: "nearest", inline: "nearest" });
      scroller.current!.scrollLeft = 0;
      if (edit) {
        const input = row.querySelector<HTMLInputElement>('input[type="text"]');
        input?.focus();
        input?.select();
      }
    });
  }
  useLayoutEffect(() => {
    const id = c.focus?.id;
    if (c.focus?.permissions) return;
    if (c.focus?.frame) {
      c.center(undefined);
      return;
    }
    if (!id || c.focus?.inTable === false) return;
    const object = m.objects.find((o) => o.id === id);
    if (tab !== (object ? "Objects" : "Relationships")) return;
    if (!data.some((r) => r.id === id)) filter("");
    fold((list) => list.filter((g) => g !== object?.section));
    reveal(id);
    c.center(undefined);
  }, [c.focus, tab]);
  const resetFilters = () => {
    filter("");
    clearRole();
    c.find("");
    c.filterBy("");
  };
  const filtered = !!(query || c.query || c.filter || role || attribute);
  const save = (patch: Partial<Tables>) =>
    update({ ...m, tables: { ...t, ...patch } });
  const roles = [...t.roles].sort(byOrder),
    sections = [...t.sections].sort(byOrder);
  const byId = new Map(m.objects.map((o) => [o.id, o]));
  const readable = (id: string) => canRead(byId.get(id)!, role, attribute);
  const authority = (o: Obj) =>
    select(
      "Access by for " + o.name,
      o.accessBy ?? "Roles",
      Object.entries(modeNames).map(([id, name]) => ({ id, name })),
      (v) => c.patch(o.id, { accessBy: v as Obj["accessBy"] }),
    );
  function attributeCell(o: Obj, attrs: Choice[], prefix = "") {
    const value = attrs.map((a) => a.name).join(", ");
    return cell(
      value,
      <button
        className={s.attributeLink}
        title={value || "Edit permissions"}
        onClick={() => goAttributes(o.id)}
      >
        <Tags />
        <span>
          {prefix}
          {value || "No access levels"}
        </span>
        <ArrowUpRight />
      </button>,
    );
  }
  const visible = new Set(c.visible.map((o) => o.id));
  const objects = m.objects.filter((o) => visible.has(o.id) && readable(o.id));
  const choices = m.objects
    .map((o) => ({ id: o.id, name: o.name, color: c.color(o) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const matrix = roles;
  const headers = Object.entries(fields[tab]);
  const custom = t.columns.filter((col) => col.tab === tab);
  const rows: RecordRow[] = [];
  let groups: Choice[] = [],
    add: ((group?: string) => void) | undefined,
    reason = "";
  function patchRole(r: Role, v: Partial<Role>) {
    save({ roles: t.roles.map((a) => (a === r ? { ...r, ...v } : a)) });
  }
  if (tab === "Objects") {
    groups = sections
      .map((a) => ({ ...a, id: a.name }))
      .filter((a) => !c.filter || a.id === c.filter);
    if (objects.some((o) => !o.section))
      groups.push({ id: "", name: "Unassigned", color: colors[5] });
    add = (section) => c.add(undefined, undefined, section);
    for (const o of objects) {
      const patch = (v: Partial<Obj>) => c.patch(o.id, v);
      const related = m.links.filter((l) =>
        [l.source, l.target].includes(o.id),
      );
      const ids = related.map((l) => (l.source === o.id ? l.target : l.source));
      const Icon = icons[o.icon as keyof typeof icons] || icons.Box;
      const name = text("Name", o.name, (name) => name && patch({ name }));
      rows.push({
        id: o.id,
        group: o.section,
        remove: () => c.remove(o.id),
        cells: [
          cell(
            o.name,
            <div className={s.name}>
              <button title="Open details" onClick={() => c.select(o.id)}>
                <Icon style={{ color: c.color(o) }} />
                <Maximize2 />
              </button>
              {name.node}
              <button
                className={s.expand}
                title={"Expand " + o.name}
                onClick={() => c.expand(o.id)}
              >
                <Maximize2 />
              </button>
            </div>,
          ),
          long("Definition", o.definition, (definition) =>
            patch({ definition }),
          ),
          cell(
            o.section || "Unassigned",
            <div className={s.section}>
              <Dot color={c.sectionColor(o.section)} />
              <Select
                label="Section"
                value={o.section}
                choices={[
                  { id: "", name: "Unassigned" },
                  ...sections.map(({ name }) => ({ id: name, name })),
                ]}
                change={(section) => patch({ section })}
              />
            </div>,
          ),
          cell(
            choices
              .filter((a) => ids.includes(a.id))
              .map((a) => a.name)
              .join(" "),
            <RecordPicker
              label="Link objects…"
              choices={choices.filter((a) => a.id !== o.id)}
              selected={ids}
              change={(id) => {
                const matches = related.filter((l) =>
                  [l.source, l.target].includes(id),
                );
                if (
                  matches.length > 1 &&
                  !confirm(
                    "Remove all " +
                      matches.length +
                      " relationships between these objects?",
                  )
                )
                  return;
                update({
                  ...m,
                  links: matches.length
                    ? m.links.filter((l) => !matches.includes(l))
                    : [
                        ...m.links,
                        { id: uid(), source: o.id, target: id, label: "" },
                      ],
                });
              }}
            />,
          ),
          long("Actions", o.actions, (actions) => patch({ actions })),
          long("Views", o.views, (views) => patch({ views })),
          text("Plural", o.plural, (plural) => patch({ plural })),
          text("Aliases", o.aliases, (aliases) => patch({ aliases })),
          color(c.color(o), (color) => patch({ color })),
          long("Notes", o.notes, (notes) => patch({ notes })),
          authority(o),
          enabled(o, "attributes")
            ? attributeCell(
                o,
                principals(t, o).attributes.filter((a) =>
                  grants(a, o.id, "Read"),
                ),
                gated(o) ? requirement(o, t) + " · " : "Can read · ",
              )
            : text("Access label", o.access, (access) => patch({ access })),
          ...[
            flatten(o.fields ?? []).map((x) => x.name),
            [
              ...(o.localObjects ?? []).map((x) => x.name),
              ...related.flatMap((x) => (x.localName ? [x.localName] : [])),
            ],
          ].map((names) =>
            cell(
              names.join(", "),
              <button
                title="Edit object details"
                onClick={() => c.expand(o.id)}
              >
                {names.join(", ") || "—"}
              </button>,
            ),
          ),
        ],
      });
    }
  } else if (tab === "Relationships") {
    if (m.objects.length < 2)
      reason = "Add two objects to create a relationship.";
    else add = () => create(true);
    for (const l of m.links) {
      if (
        !readable(l.source) ||
        !readable(l.target) ||
        (!visible.has(l.source) && !visible.has(l.target))
      )
        continue;
      const patch = (v: Partial<Link>) =>
        update({
          ...m,
          links: m.links.map((a) => (a === l ? { ...a, ...v } : a)),
        });
      rows.push({
        id: l.id,
        link: l,
        remove: () => c.remove(l.id),
        cells: [
          cell(
            m.objects.find((o) => o.id === l.source)?.name ?? "",
            <div className={s.name}>
              <button title="Open relationship" onClick={() => c.select(l.id)}>
                <ArrowUpRight />
              </button>
              <RecordPicker
                single
                label="From"
                selected={[l.source]}
                choices={choices.filter((a) => a.id !== l.target)}
                change={(source) => patch({ source })}
              />
            </div>,
          ),
          text("Label", l.label, (label) => patch({ label })),
          reference(
            "To",
            l.target,
            choices.filter((a) => a.id !== l.source),
            (target) => patch({ target }),
          ),
          select(
            "Line",
            l.dashed ? "Dashed" : "Solid",
            ["Solid", "Dashed"],
            (v) => patch({ dashed: v === "Dashed" }),
          ),
          select(
            "Direction",
            l.direction || "Forward",
            ["→ Forward", "← Reverse", "↔ Both", "— None"].map((name) => ({
              id: name.slice(2),
              name,
            })),
            (direction) => patch({ direction }),
          ),
          color(
            l.color ||
              (localStorage.getItem("objectify.transit") === "off"
                ? "#9299a8"
                : choices.find(
                    (o) =>
                      o.id ===
                      (l.direction === "Reverse" ? l.target : l.source),
                  )?.color) ||
              "#9299a8",
            (color) => patch({ color }),
          ),
          text("Local name", l.localName, (localName) => patch({ localName })),
          long("Relationship notes", l.relationshipNotes, (relationshipNotes) =>
            patch({ relationshipNotes }),
          ),
        ],
      });
    }
  } else if (tab === "Actions" || tab === "Views") {
    const action = tab === "Actions",
      field = action ? "actions" : "views",
      items = t[field];
    const write = (rows: Item[]) => update(withItems(m, field, rows));
    groups = choices.filter(
      (a) =>
        visible.has(a.id) &&
        (readable(a.id) ||
          (action &&
            items.some(
              (r) =>
                r.object === a.id &&
                sources(byId.get(a.id)!, role, attribute ? [attribute] : [], r)
                  .length,
            ))),
    );
    if (!groups.length) reason = "Add an object or clear the filters first.";
    else
      add = (id = groups[0].id) => {
        hide((current) => current.filter((key) => key !== "1"));
        const fresh = item(
          id,
          action ? "New action" : "New view",
          action,
          Math.max(0, ...items.map((a) => a.order ?? 0)) + 1,
        );
        write([...items, fresh]);
        reveal(fresh.id, true);
      };
    for (const r of [...items].sort(byOrder)) {
      const o = byId.get(r.object)!;
      const scoped = enabled(o, "attributes");
      if (
        !visible.has(r.object) ||
        ((role || attribute) &&
          !sources(o, role, attribute ? [attribute] : [], r, !action).length)
      )
        continue;
      const patch = (v: Partial<Item>) =>
        write(items.map((a) => (a === r ? { ...r, ...v } : a)));
      const access = action ? actionAccess(t, o, r) : undefined;
      rows.push({
        id: r.id,
        group: r.object,
        remove: () => write(items.filter((a) => a !== r)),
        cells: [
          reference("Object", r.object, choices, (object) =>
            patch({
              object,
              attributes: undefined,
              roles: undefined,
              actionOverrides: undefined,
            }),
          ),
          text(action ? "Action" : "View", r.name, (name) => {
            if (/[,\n]/.test(name))
              alert("Use one name per row without commas.");
            else if (name) patch({ name });
          }),
          select(
            "Kind",
            r.kind,
            action
              ? [...operations, "Custom"]
              : [
                  "Card",
                  "Detail",
                  "List item",
                  "Table row",
                  "Map pin",
                  "Grid",
                  "Form",
                  "Calendar",
                  "Custom",
                ],
            (kind) => patch({ kind, actionOverrides: undefined }),
          ),
          long(action ? "Description" : "Shows", r.description, (description) =>
            patch({ description }),
          ),
          ...(access
            ? [
                cell(
                  access.choices
                    .filter((x) => access.selected.includes(x.id))
                    .map((x) => x.name)
                    .join(" "),
                  <RecordPicker
                    label={
                      o.accessBy === "Both"
                        ? "Roles or access levels…"
                        : scoped
                          ? access.operation
                            ? "Access levels for " + r.name
                            : "Access levels…"
                          : "Roles…"
                    }
                    choices={
                      o.accessBy === "Both"
                        ? access.choices.map((x) => ({
                            ...x,
                            name:
                              x.name +
                              ("defaults" in x ? " · Access level" : " · Role"),
                          }))
                        : access.choices
                    }
                    selected={access.selected}
                    change={(id) => patch(access.toggle(id))}
                  />,
                ),
                text("Order", String(r.order ?? 0), (v) =>
                  patch({ order: +v }),
                ),
              ]
            : [
                scoped
                  ? attributeCell(o, [
                      ...sources(
                        { ...o, accessBy: "Attributes" },
                        undefined,
                        t.attributes,
                        r,
                        true,
                      ),
                      ...roles.filter((x) => canRead(o, x)),
                    ])
                  : list(roles.filter((a) => canRead(o, a))),
                text(
                  "Prototype",
                  r.prototypeUrl,
                  (prototypeUrl) => patch({ prototypeUrl }),
                  "https://…",
                ),
                text(
                  "Image",
                  r.image,
                  (image) => patch({ image }),
                  "/assets/… or URL",
                ),
              ]),
        ],
      });
    }
  } else if (tab === "Sections") {
    add = () => c.section();
    for (const a of sections) {
      const patch = (v: Partial<SectionInfo>) => {
        const next = sections
          .map((b) => (a === b ? { ...b, ...v } : b))
          .sort(byOrder);
        update({
          ...m,
          sections: next.map((b) => b.name),
          tables: { ...t, sections: next },
        });
      };
      rows.push({
        id: a.id,
        remove: () => c.section(a.name, ""),
        cells: [
          text("Section", a.name, (name) => name && c.section(a.name, name)),
          long("Description", a.description, (description) =>
            patch({ description }),
          ),
          color(a.color, (color) => patch({ color })),
          text("Order", String(a.order), (v) => patch({ order: +v })),
          list(m.objects.filter((o) => o.section === a.name)),
        ],
      });
    }
  } else if (tab === "Roles") {
    add = () => {
      const id = uid();
      save({
        roles: [
          ...roles,
          {
            id,
            name: "New role",
            color: colors[roles.length % colors.length],
            order: (roles.at(-1)?.order ?? -1) + 1,
            grants: {},
          },
        ],
      });
      reveal(id, true);
    };
    for (const r of roles)
      rows.push({
        id: r.id,
        remove: () =>
          save({
            roles: roles.filter((a) => a !== r),
            actions: t.actions.map((a) => ({
              ...a,
              roles: a.roles?.filter((id) => id !== r.id),
            })),
          }),
        cells: [
          text("Role", r.name, (name) => name && patchRole(r, { name })),
          color(r.color, (color) => patchRole(r, { color })),
          text("Order", String(r.order), (v) => patchRole(r, { order: +v })),
          list(m.objects.filter((o) => canRead(o, r))),
          cell(
            "Preview",
            <button
              className={s.attributeLink}
              onClick={() =>
                preview(
                  m.objects.find((o) => enabled(o, "roles"))?.id ?? "",
                  r.id,
                )
              }
            >
              <Eye />
              Preview
            </button>,
          ),
        ],
      });
  } else {
    if (!matrix.length && c.visible.some((o) => enabled(o, "roles")))
      reason = "Add a role in Roles or choose Access levels for an object.";
    matrix.forEach(() =>
      operations.forEach((k) =>
        headers.push(k === "Comment" ? [k, 95] : [k[0], 52]),
      ),
    );
    for (const o of c.visible) {
      const summary = !enabled(o, "roles")
        ? attributeCell(
            o,
            principals(t, o).attributes.filter((a) => grants(a, o.id, "Read")),
            gated(o) ? requirement(o, t) + " · " : "Can read · ",
          )
        : undefined;
      rows.push({
        id: o.id,
        attributeSummary: summary?.node,
        cells: [
          cell(
            o.name,
            <button onClick={() => c.select(o.id)}>
              <Dot color={c.color(o)} />
              {o.name}
            </button>,
          ),
          authority(o),
          ...matrix.flatMap((r) =>
            operations.map((k) => {
              const ops = enabled(o, "roles", r.id)
                ? permissionsFor(r, o.id)
                : [];
              const checked = ops.includes(k);
              if (summary) return cell(summary.value, null);
              return cell(
                checked ? k : "",
                <label className={s.check}>
                  <input
                    aria-label={r.name + " " + k + " " + o.name}
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      update(
                        assignPermissions(
                          m,
                          o,
                          "roles",
                          r.name,
                          checked ? ops.filter((op) => op !== k) : [...ops, k],
                          r.id,
                        ),
                      )
                    }
                  />
                </label>,
              );
            }),
          ),
        ],
      });
    }
    if (!matrix.length) headers.push(["Permissions", 320]);
    if (!matrix.length) for (const r of rows) r.cells.push(cell("", null));
  }
  const base = headers.length;
  for (const col of custom) {
    headers.push([col.name, 180]);
    for (const r of rows)
      r.cells.push(
        text(col.name, col.values[r.id], (v) =>
          save({
            columns: t.columns.map((a) =>
              a === col ? { ...a, values: { ...a.values, [r.id]: v } } : a,
            ),
          }),
        ),
      );
  }
  function editColumn(col?: Tables["columns"][number]) {
    c.ask({
      title: col ? "Edit column" : "Add column",
      label: "Column name",
      value: col?.name,
      submit: col ? "Save" : "Add column",
      validate: (name) =>
        name !== col?.name &&
        headers.some(([h]) => h.toLowerCase() === name.toLowerCase())
          ? "This column already exists."
          : undefined,
      remove: col
        ? () => {
            save({ columns: t.columns.filter((a) => a !== col) });
            sort([]);
            c.notify("Column removed");
          }
        : undefined,
      save: (name) => {
        save({
          columns: col
            ? t.columns.map((a) => (a === col ? { ...a, name } : a))
            : [...t.columns, { id: uid(), name, tab, values: {} }],
        });
        if (!col)
          requestAnimationFrame(() => {
            const el = scroller.current;
            if (el) el.scrollLeft = el.scrollWidth;
          });
      },
    });
  }
  const columns = headers.map(([name, size], index) => ({
    id: custom[index - base]?.id ?? String(index),
    name,
    size,
    index,
  }));
  const shown = columns.filter((col) => !hidden.includes(col.id));
  const hiddenCount = columns.length - shown.length;
  const needle = query.toLowerCase().trim();
  const data = rows.filter((r) => {
    if (!needle) return true;
    if (r.link) {
      const sentence = r.cells
        .slice(0, 3)
        .filter((_, i) => asList || !hidden.includes(String(i)))
        .map((cell) => cell.value)
        .join(" ")
        .replace(/\s+/g, " ");
      if (sentence.toLowerCase().includes(needle)) return true;
    }
    return (
      !asList &&
      shown.some(({ index }) =>
        r.cells[index].value.toLowerCase().includes(needle),
      )
    );
  });
  const table = useReactTable<RecordRow>({
    data,
    columnResizeMode: "onChange",
    columns: shown.map(({ id, name: header, size, index: i }) => ({
      id,
      header,
      size,
      minSize: access ? 45 : 82,
      accessorFn: (r) => r.cells[i].value,
      sortingFn: "alphanumeric",
    })),
    state: { sorting, columnSizing: sizing },
    onColumnSizingChange: resize,
    onSortingChange: sort,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    autoResetPageIndex: false,
  });
  const sorted = table.getRowModel().rows.map((r) => r.original);
  const groupName =
    tab === "Objects"
      ? "section"
      : tab === "Actions" || tab === "Views"
        ? "object"
        : "";
  const blocks =
    grouped && groupName
      ? groups.map((g) => ({
          g,
          records: sorted.filter((r) => r.group === g.id),
        }))
      : [{ g: undefined, records: sorted }];
  useLayoutEffect(() => {
    if (tab !== "Objects" && tab !== "Relationships") return;
    c.session.rows = blocks.flatMap(({ g, records }) =>
      g && closed.includes(g.id) && !query ? [] : records.map((r) => r.id),
    );
    return () => {
      c.session.rows = [];
    };
  });
  const span = shown.length + Number(!access);
  return (
    <>
      {creating && m.objects.length > 1 && (
        <RelationshipDialog
          objects={m.objects}
          start={objects[0]?.id ?? m.objects[0].id}
          close={() => create(false)}
          save={(source, target, label) => {
            const id = uid();
            update({
              ...m,
              links: [...m.links, { id, source, target, label }],
            });
            resetFilters();
            if (asList) c.select(id);
            reveal(id, !asList);
          }}
        />
      )}
      <div className={s.tools}>
        {tab === "Relationships" && (
          <div className={s.mode} role="group" aria-label="Relationship layout">
            <button aria-pressed={!asList} onClick={() => switchList(false)}>
              <Table2 />
              Grid
            </button>
            <button aria-pressed={asList} onClick={() => switchList(true)}>
              <List />
              List
            </button>
          </div>
        )}
        <div className={s.find}>
          <Search />
          <input
            type="search"
            placeholder="Filter rows…"
            aria-label="Filter rows"
            value={query}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.stopPropagation();
                filter("");
              }
            }}
            onChange={(e) => filter(e.target.value)}
          />
        </div>
        {!access && !asList && (
          <Popup
            label="Visible columns"
            trigger={
              <>
                <Columns3 />
                {hiddenCount ? hiddenCount + " hidden" : "Columns"}
              </>
            }
          >
            {() => (
              <div className={s.fields}>
                <header>
                  Visible columns
                  <button disabled={!hiddenCount} onClick={() => hide([])}>
                    Show all
                  </button>
                </header>
                {columns.map(({ id, name, index }) => (
                  <label key={id}>
                    <input
                      type="checkbox"
                      disabled={!index}
                      checked={!hidden.includes(id)}
                      onChange={() => {
                        hide(toggle(hidden, id));
                        sort(sorting.filter((entry) => entry.id !== id));
                      }}
                    />
                    {name}
                  </label>
                ))}
              </div>
            )}
          </Popup>
        )}
        {groupName && (
          <>
            <button aria-pressed={grouped} onClick={() => group(!grouped)}>
              <Layers />
              Group by {groupName}
            </button>
            {grouped && groups.length > 0 && !query && (
              <button
                title={closed.length ? "Expand groups" : "Collapse groups"}
                onClick={() =>
                  fold(closed.length ? [] : groups.map((g) => g.id))
                }
              >
                {closed.length ? <UnfoldVertical /> : <FoldVertical />}
              </button>
            )}
          </>
        )}
        <small role="status">
          {data.length} of {rows.length}
        </small>
        {filtered && (
          <button title="Clear all filters" onClick={resetFilters}>
            <X />
            Clear filters
          </button>
        )}
        {!!sorting.length && (
          <button onClick={() => sort([])} title="Clear sort">
            <X />
            Sort
          </button>
        )}
        {!access && !asList && (
          <button className={s.column} onClick={() => editColumn()}>
            <Plus /> Column
          </button>
        )}
      </div>
      <div
        className={s.scroll}
        data-access={access}
        data-list={asList}
        ref={scroller}
        onInputCapture={(e) => {
          const id = (e.target as Element).closest<HTMLElement>(
            "[data-path-record]",
          )?.dataset.pathRecord;
          if (id) {
            const action = fieldPreview(id, e.target);
            if (action) c.room?.activity.update({ action });
          }
        }}
        onBlurCapture={(e) => {
          if (fieldPreview("", e.target))
            c.room?.activity.update({ action: undefined });
        }}
      >
        {asList ? (
          <div className={s.sentences}>
            {sorted.map((r) => (
              <RelationshipRow key={r.id} link={r.link!} c={c} />
            ))}
          </div>
        ) : (
          <table
            style={{ width: table.getTotalSize() + (access ? 0 : 52) }}
            onKeyDown={navigateCells}
          >
            <colgroup>
              {table.getFlatHeaders().map((h) => (
                <col key={h.id} style={{ width: h.getSize() }} />
              ))}
              {!access && <col style={{ width: 52 }} />}
            </colgroup>
            <thead>
              {access && (
                <tr>
                  <th />
                  <th />
                  {!matrix.length && <th />}
                  {matrix.map((r) => (
                    <th key={r.id} colSpan={operations.length}>
                      <div className={s.role}>
                        <Dot color={r.color} />
                        {r.name}
                      </div>
                    </th>
                  ))}
                </tr>
              )}
              <tr>
                {table.getFlatHeaders().map((h, i) => {
                  const dir = h.column.getIsSorted(),
                    col = custom[shown[i].index - base];
                  return (
                    <th
                      key={h.id}
                      aria-sort={
                        dir === "asc"
                          ? "ascending"
                          : dir
                            ? "descending"
                            : undefined
                      }
                      style={{
                        width: h.getSize(),
                        minWidth: h.getSize(),
                        maxWidth: h.getSize(),
                      }}
                    >
                      <div>
                        <button
                          title={
                            access && i > 1 && matrix.length
                              ? operations[(i - 2) % operations.length]
                              : "Sort by " + shown[i].name
                          }
                          onClick={h.column.getToggleSortingHandler()}
                        >
                          {shown[i].name}
                          {dir === "asc" ? (
                            <ArrowUp />
                          ) : dir ? (
                            <ArrowDown />
                          ) : null}
                        </button>
                        {col && (
                          <button
                            title="Edit column"
                            onClick={() => editColumn(col)}
                          >
                            <ChevronDown />
                          </button>
                        )}
                      </div>
                      <span
                        className={s.resize}
                        title="Drag to resize · Double-click to reset"
                        onMouseDown={h.getResizeHandler()}
                        onTouchStart={h.getResizeHandler()}
                        onDoubleClick={() => h.column.resetSize()}
                      />
                    </th>
                  );
                })}
                {!access && <th style={{ minWidth: 52 }} />}
              </tr>
            </thead>
            <tbody>
              {blocks.map(({ g, records }) => {
                if ((query || c.query) && !records.length) return null;
                const hidden = g && closed.includes(g.id) && !query;
                return (
                  <Fragment key={g?.id ?? "all"}>
                    {g && (
                      <tr
                        className={s.group}
                        style={{ "--group": g.color } as React.CSSProperties}
                      >
                        <td colSpan={span}>
                          <div>
                            <button
                              aria-expanded={!hidden}
                              onClick={() => fold(toggle(closed, g.id))}
                            >
                              {hidden ? <ChevronRight /> : <ChevronDown />}
                              <Dot color={g.color} />
                              {g.name}
                              <small>{records.length}</small>
                            </button>
                            {add && (
                              <button
                                className={s.groupAdd}
                                title={
                                  "Add " +
                                  tab.slice(0, -1).toLowerCase() +
                                  " to " +
                                  g.name
                                }
                                onClick={() => {
                                  if (tab !== "Objects") {
                                    filter("");
                                    fold(closed.filter((id) => id !== g.id));
                                  }
                                  add(g.id);
                                }}
                              >
                                <Plus />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                    {!hidden &&
                      records.map((r) => (
                        <tr
                          key={r.id}
                          data-row={r.id}
                          data-path-record={
                            tab === "Objects" || tab === "Relationships"
                              ? r.id
                              : undefined
                          }
                          data-selected={c.selected === r.id}
                        >
                          {shown.map(({ id, index }) =>
                            r.attributeSummary && index >= 2 ? (
                              index === 2 ? (
                                <td key={id} colSpan={shown.length - 2}>
                                  {r.attributeSummary}
                                </td>
                              ) : null
                            ) : (
                              <td
                                key={id}
                                style={{
                                  maxWidth: table.getColumn(id)!.getSize(),
                                }}
                              >
                                {r.cells[index].node}
                              </td>
                            ),
                          )}
                          {r.remove && (
                            <td>
                              <button
                                className={s.delete}
                                title={
                                  "Delete " + tab.slice(0, -1).toLowerCase()
                                }
                                onClick={() => {
                                  r.remove!();
                                  c.notify(
                                    tab.slice(0, -1) +
                                      (tab === "Sections"
                                        ? " removed · objects unassigned"
                                        : " deleted"),
                                  );
                                }}
                              >
                                <Trash2 />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
        {!data.length && filtered ? (
          <div className={s.noRows}>
            <ListFilter />
            No matching rows
            <button onClick={resetFilters}>Clear filters</button>
          </div>
        ) : (
          reason && <p>{reason}</p>
        )}
        {add && (
          <button
            className={s.add}
            onClick={() => {
              if (tab !== "Relationships" && tab !== "Objects") {
                filter("");
                fold([]);
              }
              add();
            }}
          >
            <Plus />
            Add {tab.slice(0, -1).toLowerCase()}
          </button>
        )}
      </div>
    </>
  );
}
