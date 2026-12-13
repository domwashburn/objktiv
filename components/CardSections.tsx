import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  ChevronRight,
  Ellipsis,
  PanelsTopLeft,
  Plus,
  Tags,
  Users,
  Zap,
} from "lucide-react";
import type { Context } from "../main";
import { split, type Obj } from "../model";
import { withItems, type Tables } from "../modeling";
import {
  assignPermissions,
  enabled,
  permissionsFor,
  principals,
  actionAccess,
  gated,
  qualifies,
  type Group as AccessGroup,
} from "../access";
import type { GrantRequest } from "./GrantEditor";
import { CardRows } from "./CardRows";
import { ActionPermissions } from "./ActionPermissions";
import { Popup, RecordOptions } from "./Cells";
import { InlineEdit } from "./InlineEdit";
import { Rename } from "./Rename";
import s from "./CardSections.module.scss";

type Group = "actions" | "views" | AccessGroup;

function ordered<T extends { id: string }>(rows: T[], ids?: string[]) {
  if (!ids) return rows;
  const rank = new Map(ids.map((id, i) => [id, i]));
  return rows.sort(
    (a, b) => (rank.get(a.id) ?? ids.length) - (rank.get(b.id) ?? ids.length),
  );
}

function Editable({
  children,
  className = "",
  ...field
}: {
  children?: ReactNode;
  className?: string;
  label: string;
  value: string;
  save: (value: string) => void;
  validate?: (name: string) => string | undefined;
  hint?: string;
  allowEmpty?: boolean;
}) {
  const [editing, edit] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  if (editing)
    return (
      <div className={s.editing} onClick={(e) => e.stopPropagation()}>
        <Rename
          {...field}
          close={(restore) => {
            edit(false);
            if (restore !== undefined)
              requestAnimationFrame(() =>
                trigger.current?.focus({ preventScroll: true }),
              );
          }}
        />
      </div>
    );
  return (
    <button
      ref={trigger}
      className={s.cell + " " + className}
      title={field.hint ?? "Edit " + field.label.toLowerCase()}
      onClick={() => edit(true)}
      onKeyDown={(e) => {
        if (e.key === "F2") {
          e.preventDefault();
          edit(true);
        }
      }}
    >
      {children ?? field.value}
    </button>
  );
}

type Props = {
  c: Context;
  o: Obj;
  active?: string;
  input: (field: "actions" | "views" | "access") => ReactNode;
  request: (r: GrantRequest) => void;
  measure: (id: string, height: number) => void;
};

export function CardSections({ c, o, active, input, request, measure }: Props) {
  const node = useRef<HTMLDivElement>(null);
  const [opened, setOpen] = useState(
    () => c.session.cardSections.get(o.id) ?? new Set<string>(),
  );
  const [adding, add] = useState<"actions" | "views">();
  const t = c.m.tables!;
  const order = t.cardOrder?.[o.id];
  const activeGroups = principals(t, o);
  const actions = t.actions.filter((a) => a.object === o.id);
  const allowed = actions.map((a) => actionAccess(t, o, a).selected);
  const updateTables = (values: Partial<Tables>) =>
    c.update({ ...c.m, tables: { ...t, ...values } });
  function orderBy(group: AccessGroup, rows: { id: string }[]) {
    updateTables({
      cardOrder: {
        ...t.cardOrder,
        [o.id]: { ...order, [group]: rows.map((row) => row.id) },
      },
    });
  }
  const expanded = opened.size > 0 || !!active;
  useLayoutEffect(() => {
    const root = node.current!;
    const sync = () => measure(o.id, root.offsetHeight - 104);
    sync();
    if (!expanded) return;
    const observer = new ResizeObserver(sync);
    observer.observe(root);
    return () => observer.disconnect();
  }, [expanded, o.id, measure]);
  function toggle(group: Group, open: boolean) {
    const next = new Set(opened);
    if (open) next.add(group);
    else next.delete(group);
    c.session.cardSections.set(o.id, next);
    setOpen(next);
  }
  function group(
    id: Group,
    title: string,
    noun: string,
    names: string[],
    body: ReactNode,
  ) {
    const Icon = {
      actions: Zap,
      views: PanelsTopLeft,
      attributes: Tags,
      roles: Users,
    }[id];
    const field =
      id === "attributes" ? "permissions" : id === "roles" ? "access" : id;
    const editing = active === field && field !== "permissions";
    const open = opened.has(id) || editing;
    const summary = names.join(", ");
    return (
      <div className={s.section} data-group={id}>
        <div className={s.line}>
          <button
            className={s.heading + " nodrag"}
            aria-label={title}
            aria-expanded={open}
            onClick={() => toggle(id, !open)}
          >
            <ChevronRight />
            <Icon />
            {title}
            <small>{names.length}</small>
          </button>
          <span className={s.summary} data-field={field} title={summary}>
            {!open && summary}
          </span>
          <button
            className={s.plus + " nodrag"}
            aria-label={"Add " + noun}
            title={"Add " + noun + " to " + o.name}
            onClick={() => {
              toggle(id, true);
              if (id === "attributes" || id === "roles")
                request({ object: o.id, type: id });
              else add(id);
            }}
          >
            <Plus />
          </button>
        </div>
        {open && (
          <div className={s.details + " nodrag nopan nowheel"}>
            {editing ? input(field) : body}
          </div>
        )}
      </div>
    );
  }
  function list(id: "actions" | "views") {
    const names = split(o[id]);
    const rows = opened.has(id)
      ? t[id].filter((row) => row.object === o.id)
      : [];
    const noun = id === "actions" ? "action" : "view";
    const title = id === "actions" ? "Actions" : "Views";
    const validate = (name: string) =>
      name.includes(",") ? "Use a single name without commas." : undefined;
    return group(
      id,
      title,
      noun,
      names,
      <>
        {adding === id && (
          <InlineEdit
            label={"New " + noun}
            value=""
            finish={(v) => {
              add(undefined);
              if (v && split(v).length)
                c.patch(o.id, {
                  [id]: [...names, ...split(v)].join(
                    id === "views" ? "\n" : ", ",
                  ),
                });
            }}
          />
        )}
        {rows.length ? (
          <CardRows
            title={title}
            rows={rows}
            reorder={(next) => {
              // Reuse this object's order slots without renumbering other objects.
              const slots = rows
                .map((row) => row.order ?? 0)
                .sort((a, b) => a - b);
              let i = 0;
              c.update(
                withItems(
                  c.m,
                  id,
                  t[id].map((row) =>
                    row.object === o.id
                      ? { ...next[i], order: slots[i++] }
                      : row,
                  ),
                ),
              );
            }}
          >
            {(row) => {
              const field = {
                label: id === "actions" ? "Action name" : "View name",
                value: row.name,
                validate,
                save: (name: string) =>
                  c.update(
                    withItems(
                      c.m,
                      id,
                      t[id].map((x) => (x === row ? { ...x, name } : x)),
                    ),
                  ),
              };
              return (
                <>
                  <Editable
                    {...field}
                    className={id === "actions" ? s.actionName : ""}
                  />
                  {id === "actions" && (
                    <ActionPermissions c={c} object={o} action={row} />
                  )}
                  <button
                    className={s.more}
                    aria-label={"Options for " + row.name}
                    title={"Edit or remove " + noun}
                    onClick={() =>
                      c.ask({
                        ...field,
                        title: "Edit " + noun,
                        submit: "Save",
                        remove: () =>
                          c.update(
                            withItems(
                              c.m,
                              id,
                              t[id].filter((x) => x !== row),
                            ),
                          ),
                      })
                    }
                  >
                    <Ellipsis aria-hidden />
                  </button>
                </>
              );
            }}
          </CardRows>
        ) : (
          adding !== id && <small className={s.empty}>No {id} yet</small>
        )}
      </>,
    );
  }
  function accessGroup(id: AccessGroup) {
    const attributes = id === "attributes";
    const noun = attributes ? "attribute" : "role";
    const title = attributes ? "Attributes" : "Roles";

    if (!attributes && gated(o)) {
      const roles = t.roles.filter((r) => qualifies(o, r));
      return group(
        id,
        title,
        noun,
        roles.map((x) => x.name),
        <>
          <small className={s.empty}>
            {o.accessBy === "All roles" ? "All roles" : "Selected roles"} ·
            Attribute required
          </small>
          {roles.map((x) => (
            <div className={s.row} key={x.id}>
              <button
                className={s.cell + " " + s.reader}
                onClick={() => request({ object: o.id, type: id })}
              >
                <b style={{ background: x.color }} />
                {x.name}
              </button>
            </div>
          ))}
          <button
            className={s.row + " " + s.manage}
            onClick={() => request({ object: o.id, type: id })}
          >
            Edit role scope
          </button>
        </>,
      );
    }

    const entries = ordered(
      activeGroups[id]
        .map((x) => {
          const ops = permissionsFor(x, o.id);
          const assigned = actions.filter((_, i) => allowed[i].includes(x.id));
          return { ...x, ops, assigned };
        })
        .filter((x) => x.ops.length || x.assigned.length),
      order?.[id],
    );
    const selected = entries
      .filter((x) => x.ops.includes("Read"))
      .map((x) => x.id);

    function picker(entry: (typeof entries)[number]) {
      return (
        <Popup
          label={entry.name}
          panelLabel={"Who can read " + o.name}
          triggerClass={s.cell + " " + s.reader}
          trigger={
            <>
              <b style={{ background: entry.color }} />
              {entry.name}
            </>
          }
        >
          {(close) => (
            <>
              <strong>Who can read {o.name}</strong>
              <RecordOptions
                label={id}
                choices={activeGroups[id]}
                selected={selected}
                change={(key) => {
                  const choice = activeGroups[id].find((r) => r.id === key)!;
                  const ops = permissionsFor(choice, o.id);
                  if (entry.id === key) close();
                  c.update(
                    assignPermissions(
                      c.m,
                      o,
                      id,
                      choice.name,
                      selected.includes(key)
                        ? ops.filter((op) => op !== "Read")
                        : [...ops, "Read"],
                      key,
                    ),
                  );
                }}
                create={{
                  noun,
                  add: (name) => {
                    close();
                    if (!name) return request({ object: o.id, type: id });
                    c.update(assignPermissions(c.m, o, id, name, ["Read"]));
                  },
                }}
              />
            </>
          )}
        </Popup>
      );
    }
    return group(
      id,
      title,
      noun,
      entries.map((x) => x.name),
      <>
        {entries.length ? (
          <CardRows
            title={title}
            rows={entries}
            reorder={(next) => orderBy(id, next)}
          >
            {(entry) => {
              const { ops, assigned } = entry;
              const summary = !ops.length
                ? "Actions only"
                : ops.length === 5
                  ? "All defaults"
                  : ops.length > 2
                    ? ops.length + " permissions"
                    : ops.join(", ");
              return (
                <>
                  {picker(entry)}
                  <button
                    className={s.scope}
                    title={[
                      ops.join(", "),
                      assigned.length
                        ? "Actions · " + assigned.map((a) => a.name).join(", ")
                        : "",
                    ]
                      .filter(Boolean)
                      .join("\n")}
                    aria-label={
                      "Edit " + entry.name + " permissions on " + o.name
                    }
                    onClick={() =>
                      request({ object: o.id, type: id, id: entry.id })
                    }
                  >
                    {summary}
                  </button>
                </>
              );
            }}
          </CardRows>
        ) : (
          <button
            className={s.row + " " + s.manage}
            onClick={() => request({ object: o.id, type: id })}
          >
            {attributes ? "Add a record attribute…" : "Add a role…"}
          </button>
        )}
        {enabled(o, id) && (
          <button
            className={s.row + " " + s.manage}
            onClick={() => c.showPermissions(o.id, undefined, id)}
          >
            Edit {noun} permissions
          </button>
        )}
      </>,
    );
  }
  return (
    <div className={s.groups} ref={node}>
      {list("actions")}
      {list("views")}
      {accessGroup("attributes")}
      {accessGroup("roles")}
    </div>
  );
}
