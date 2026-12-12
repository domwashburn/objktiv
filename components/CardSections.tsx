import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  ChevronRight,
  List,
  PanelsTopLeft,
  Plus,
  Tags,
  Users,
  Zap,
} from "lucide-react";
import type { Context } from "../main";
import { colors, split, uid, type Obj } from "../model";
import { grants, setGrant } from "../access";
import { objectColumns } from "../workspace";
import { InlineEdit } from "./InlineEdit";
import { Dialog } from "./Workspace";
import s from "./CardSections.module.scss";
import ui from "./ui.module.scss";

type Group = "actions" | "views" | "fields" | "access";
export type CardRequest = {
  object: string;
  field?: string;
  type: "fields" | "access";
};
const items = (c: Context) =>
  c.m.tables!.columns.filter((col) => col.tab === "Objects");
const label = (name: string) => name.trim().toLowerCase();

export function CardEntry({
  c,
  request,
  close,
}: {
  c: Context;
  request: CardRequest;
  close: () => void;
}) {
  const o = c.m.objects.find((o) => o.id === request.object)!;
  const t = c.m.tables!;
  const fields = items(c);
  const field = fields.find((col) => col.id === request.field);
  const custom = request.type === "fields";
  const [name, rename] = useState(field?.name ?? "");
  const [value, setValue] = useState(field?.values[o.id] ?? "");
  const currentMode = o.accessBy ?? "Roles";
  const [by, setBy] = useState(currentMode);
  const attributes = by === "Attributes";
  const noun = custom ? "field" : attributes ? "attribute" : "role";
  const choices = custom ? fields : attributes ? t.attributes : t.roles;
  const existing = choices.find((x) => label(x.name) === label(name));
  const already =
    existing &&
    !custom &&
    (attributes
      ? t.attributes.some(
          (a) => a.id === existing.id && grants(a, o.id, "Read"),
        )
      : t.roles.some(
          (r) => r.id === existing.id && r.grants[o.id]?.includes("R"),
        ));
  const edit =
    custom && fields.find((col) => col.id === existing?.id)?.values[o.id];
  const reserved =
    custom &&
    !existing &&
    Object.keys(objectColumns).some((x) => label(x) === label(name));
  const switching = !custom && by !== currentMode;
  const disabled =
    reserved ||
    !name.trim() ||
    (custom ? !value.trim() : already && !switching);
  const submit = custom
    ? edit
      ? "Save value"
      : "Add field"
    : switching
      ? "Switch to " + by.toLowerCase()
      : "Grant read";
  function save() {
    const id = existing?.id ?? uid();
    const entry = {
      id,
      name: name.trim(),
      color: colors[choices.length % colors.length],
    };
    if (custom) {
      const columns = existing
        ? t.columns.map((col) =>
            col.id !== id
              ? col
              : {
                  ...col,
                  values: { ...col.values, [o.id]: value.trim() },
                },
          )
        : [
            ...t.columns,
            {
              id,
              tab: "Objects",
              name: entry.name,
              values: { [o.id]: value.trim() },
            },
          ];
      c.update({ ...c.m, tables: { ...t, columns } });
    } else {
      const tables = attributes
        ? {
            ...t,
            attributes: existing
              ? t.attributes.map((a) =>
                  a.id === id ? setGrant(a, o.id, "Read", true) : a,
                )
              : [
                  ...t.attributes,
                  setGrant(
                    { ...entry, defaults: [], overrides: {} },
                    o.id,
                    "Read",
                    true,
                  ),
                ],
          }
        : {
            ...t,
            roles: existing
              ? t.roles.map((r) =>
                  r.id === id && !already
                    ? {
                        ...r,
                        grants: {
                          ...r.grants,
                          [o.id]: (r.grants[o.id] ?? "") + "R",
                        },
                      }
                    : r,
                )
              : [
                  ...t.roles,
                  { ...entry, order: t.roles.length, grants: { [o.id]: "R" } },
                ],
          };
      c.update({
        ...c.m,
        tables,
        objects: c.m.objects.map((x) =>
          x.id === o.id ? { ...x, accessBy: by } : x,
        ),
      });
    }
    close();
  }
  return (
    <Dialog
      title={custom ? (field ? "Edit field" : "Add field") : "Add a reader"}
      close={close}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!disabled) save();
        }}
      >
        {!custom && (
          <label>
            Access by
            <select
              value={by}
              onChange={(e) => {
                setBy(e.target.value as typeof by);
                rename("");
              }}
            >
              <option>Roles</option>
              <option>Attributes</option>
            </select>
          </label>
        )}
        <label>
          {custom ? "Field name" : attributes ? "Attribute name" : "Role name"}
          <input
            required
            readOnly={!!field}
            value={name}
            placeholder={
              custom
                ? "e.g. Status"
                : attributes
                  ? "Find or create an attribute"
                  : "Find or create a role"
            }
            onChange={(e) => {
              const next = e.target.value;
              rename(next);
              if (custom) {
                const match = fields.find((f) => label(f.name) === label(next));
                if (match || existing) setValue(match?.values[o.id] ?? "");
              }
            }}
          />
        </label>
        {!field && !existing && (
          <div className={s.choices}>
            {choices
              .filter((x) => label(x.name).includes(label(name)))
              .map((x) => (
                <button
                  type="button"
                  key={x.id}
                  onClick={() => {
                    rename(x.name);
                    if ("values" in x) setValue(x.values[o.id] ?? "");
                  }}
                >
                  {x.name}
                </button>
              ))}
          </div>
        )}
        {custom ? (
          <>
            <label>
              Value
              <input
                required
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </label>
            {reserved ? (
              <small role="alert">
                This is a built-in column in Objects. Choose another name.
              </small>
            ) : (
              <small>
                {existing
                  ? "Updates this value on " + o.name + "."
                  : "Creates a column in Objects and sets its value on " +
                    o.name +
                    "."}
              </small>
            )}
          </>
        ) : (
          <>
            {switching && (
              <small role="alert">
                {o.name} will use {by.toLowerCase()} for all permissions.
                Existing {by.toLowerCase()} grants will apply. {currentMode}{" "}
                will be inactive until you switch back.
              </small>
            )}
            <small>
              {already
                ? name +
                  " can already read " +
                  o.name +
                  " under these settings."
                : existing || !name.trim()
                  ? "Grants Read on " + o.name + "."
                  : "Creates a new " +
                    noun +
                    " with Read on " +
                    o.name +
                    " only."}
            </small>
          </>
        )}
        <footer>
          {field && (
            <button
              type="button"
              className={ui.danger}
              onClick={() => {
                const values = { ...field.values };
                delete values[o.id];
                c.update({
                  ...c.m,
                  tables: {
                    ...t,
                    columns: t.columns.map((col) =>
                      col === field ? { ...col, values } : col,
                    ),
                  },
                });
                close();
              }}
            >
              Clear value
            </button>
          )}
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className={ui.primary} disabled={disabled}>
            {submit}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

type Props = {
  c: Context;
  o: Obj;
  active?: string;
  input: (field: "actions" | "views" | "access") => ReactNode;
  request: (r: CardRequest) => void;
  measure: (id: string, height: number) => void;
};

export function CardSections({ c, o, active, input, request, measure }: Props) {
  const node = useRef<HTMLDivElement>(null);
  const [opened, setOpen] = useState(
    () => c.session.cardSections.get(o.id) ?? new Set<string>(),
  );
  const [adding, add] = useState<"actions" | "views">();
  const t = c.m.tables!;
  const attributes = o.accessBy === "Attributes";
  const readers = attributes
    ? t.attributes.filter((a) => grants(a, o.id, "Read"))
    : t.roles.filter((r) => r.grants[o.id]?.includes("R"));
  const fields = items(c).filter((x) => x.values[o.id]?.trim());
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
      fields: List,
      access: attributes ? Tags : Users,
    }[id];
    const open = opened.has(id) || active === id;
    const field = id === "access" && attributes ? "permissions" : id;
    const summary =
      names.join(", ") || (id === "access" && !attributes ? o.access : "");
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
          <span
            className={s.summary}
            data-field={id === "fields" ? undefined : field}
            title={summary}
          >
            {!open && summary}
          </span>
          <button
            className={s.plus + " nodrag"}
            aria-label={"Add " + noun}
            title={"Add " + noun + " to " + o.name}
            onClick={() => {
              toggle(id, true);
              if (id === "fields" || id === "access")
                request({ object: o.id, type: id });
              else add(id);
            }}
          >
            <Plus />
          </button>
        </div>
        {open && (
          <div className={s.details + " nodrag nopan nowheel"}>
            {active === id && id !== "fields" ? input(id) : body}
          </div>
        )}
      </div>
    );
  }
  function list(id: "actions" | "views") {
    const names = split(o[id]);
    const noun = id === "actions" ? "action" : "view";
    const save = (next: string[]) =>
      c.patch(o.id, { [id]: next.join(id === "views" ? "\n" : ", ") });
    return group(
      id,
      id === "actions" ? "Actions" : "Views",
      noun,
      names,
      <>
        {adding === id && (
          <InlineEdit
            label={"New " + noun}
            value=""
            finish={(v) => {
              add(undefined);
              if (v && split(v).length) save([...names, ...split(v)]);
            }}
          />
        )}
        {names.map((name, i) => (
          <button
            className={s.chip}
            key={i}
            onClick={() =>
              c.ask({
                title: "Edit " + noun,
                label: noun === "action" ? "Action name" : "View name",
                value: name,
                submit: "Save",
                save: (v) => save(names.map((x, j) => (j === i ? v : x))),
                remove: () => save(names.filter((_, j) => j !== i)),
              })
            }
          >
            {name}
          </button>
        ))}
        {!names.length && adding !== id && <small>No {id} yet</small>}
      </>,
    );
  }
  return (
    <div className={s.groups} ref={node}>
      {list("actions")}
      {list("views")}
      {group(
        "fields",
        "Fields",
        "field",
        fields.map((x) => x.name),
        <>
          {!fields.length && <small>No fields yet</small>}
          {fields.map((x) => (
            <button
              key={x.id}
              className={s.value}
              onClick={() =>
                request({ object: o.id, type: "fields", field: x.id })
              }
            >
              <strong>{x.name}</strong>
              <span>{x.values[o.id]}</span>
            </button>
          ))}
        </>,
      )}
      {group(
        "access",
        attributes ? "Attributes" : "Roles",
        attributes ? "attribute" : "role",
        readers.map((x) => x.name),
        <>
          {!attributes && (
            <small
              className={s.readLabel}
              data-field="access"
              title="Double-click to edit the access label"
            >
              {o.access || "Set access label"}
            </small>
          )}
          <small className={s.readLabel}>Can read</small>
          {readers.map((x) => (
            <span className={s.chip} key={x.id}>
              <b style={{ background: x.color }} />
              {x.name}
            </span>
          ))}
          {!readers.length && <small>No readers</small>}
          <button className={s.manage} onClick={() => c.showPermissions(o.id)}>
            Edit permissions
          </button>
        </>,
      )}
    </div>
  );
}
