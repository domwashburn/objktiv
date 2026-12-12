import { useState } from "react";
import {
  Table2,
  ScanEye,
  Tags,
  Plus,
  Check,
  Minus,
  Pencil,
  RotateCcw,
  Crown,
  PenLine,
  Eye,
  MessageCircle,
  Tag,
  Users,
  ArrowUpRight,
} from "lucide-react";
import type { Context } from "../main";
import { colors, uid, type Obj } from "../model";
import type { Item, Role, Tables } from "../modeling";
import {
  crud,
  grants,
  operations,
  setGrant,
  sources,
  type Attribute,
  type Operation,
} from "../access";
import { navigateCells } from "./Cells";
import { Dialog } from "./Workspace";
import s from "./Access.module.scss";
import ui from "./ui.module.scss";

type Mode = Context["session"]["accessMode"];
const icons = {
  Owner: Crown,
  Creator: PenLine,
  Contributor: Users,
  Viewer: Eye,
  Commenter: MessageCircle,
};
function Mark({ a }: { a: Attribute }) {
  const Icon = Object.hasOwn(icons, a.name)
    ? icons[a.name as keyof typeof icons]
    : Tag;
  return (
    <span className={s.mark} style={{ color: a.color }}>
      <Icon />
    </span>
  );
}
export function AccessBar({
  mode,
  change,
  attributes,
}: {
  mode: Mode;
  change: (v: Mode) => void;
  attributes: () => void;
}) {
  return (
    <div className={s.bar} role="group" aria-label="Access views">
      <button aria-pressed={mode === "Matrix"} onClick={() => change("Matrix")}>
        <Table2 />
        Matrix
      </button>
      <button
        aria-pressed={mode === "Preview"}
        onClick={() => change("Preview")}
      >
        <ScanEye />
        Preview
      </button>
      <button onClick={attributes}>
        <Tags />
        Attribute permissions
        <ArrowUpRight />
      </button>
    </div>
  );
}

function EditAttribute({
  a,
  t,
  close,
  save,
}: {
  a: Attribute;
  t: Tables;
  close: () => void;
  save: (attributes: Attribute[]) => void;
}) {
  const [name, rename] = useState(a.name);
  const [color, paint] = useState(a.color);
  const existing = t.attributes.includes(a);
  const duplicate = t.attributes.some(
    (x) => x !== a && x.name.toLowerCase() === name.trim().toLowerCase(),
  );
  return (
    <Dialog title={existing ? "Edit attribute" : "New attribute"} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim() || duplicate) return;
          const next = { ...a, name: name.trim(), color };
          save(
            existing
              ? t.attributes.map((x) => (x === a ? next : x))
              : [...t.attributes, next],
          );
          close();
        }}
      >
        <div className={s.inputs}>
          <label>
            Attribute name
            <input
              placeholder="e.g. Reviewer"
              value={name}
              onChange={(e) => rename(e.target.value)}
              required
            />
          </label>
          <label>
            Color
            <input
              type="color"
              value={color}
              onChange={(e) => paint(e.target.value)}
            />
          </label>
        </div>
        {duplicate && (
          <small role="alert">This attribute already exists.</small>
        )}
        <small>
          {existing
            ? "Changes apply across all objects."
            : "New attributes start with no permissions. Set them in the grid."}
        </small>
        <footer>
          {existing && (
            <button
              type="button"
              className={ui.danger}
              onClick={() => {
                save(t.attributes.filter((x) => x !== a));
                close();
              }}
            >
              Delete attribute
            </button>
          )}
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className={ui.primary} disabled={!name.trim() || duplicate}>
            {existing ? "Save changes" : "Add attribute"}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

type Scope = { c: Context; object?: Obj; choose: (id: string) => void };
function ObjectPicker({
  c,
  object,
  choose,
  defaults = false,
}: Scope & { defaults?: boolean }) {
  return (
    <label>
      Object
      <select
        aria-label={defaults ? "Permissions for" : "Preview object"}
        value={object?.id ?? ""}
        onChange={(e) => choose(e.target.value)}
      >
        {defaults && <option value="">Attribute defaults</option>}
        {c.m.objects.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Attributes({
  c,
  object,
  choose,
  preview,
}: Scope & { preview: (a?: Attribute) => void }) {
  const t = c.m.tables!;
  const [editing, edit] = useState<Attribute>();
  const id = object?.id ?? "";
  const enabled = !object || object.accessBy === "Attributes";
  const actions = t.actions.filter(
    (x) => x.object === id && x.kind === "Custom",
  );
  const views = t.views.filter((x) => x.object === id);
  function save(patch: Partial<Tables>) {
    c.update({ ...c.m, tables: { ...t, ...patch } });
  }
  function patch(a: Attribute) {
    save({ attributes: t.attributes.map((x) => (x.id === a.id ? a : x)) });
  }
  function assign(row: Item, a: Attribute, on: boolean, view: boolean) {
    const ids = row.attributes ?? (view ? t.attributes.map((x) => x.id) : []);
    const next = on ? [...ids, a.id] : ids.filter((key) => key !== a.id);
    const field = view ? "views" : "actions";
    save({
      [field]: t[field].map((x) =>
        x === row
          ? {
              ...x,
              attributes:
                view && next.length === t.attributes.length ? undefined : next,
            }
          : x,
      ),
    });
  }
  const scope = object?.name ?? "defaults";
  return (
    <div className={s.page}>
      {editing && (
        <EditAttribute
          a={editing}
          t={t}
          close={() => edit(undefined)}
          save={(attributes) => {
            save({ attributes });
            if (attributes.length < t.attributes.length)
              c.notify("Attribute deleted");
          }}
        />
      )}
      <div className={s.heading}>
        <div>
          <h2>Attribute permissions</h2>
          <p>Permissions follow a person’s relationship to each record.</p>
        </div>
        <button
          className={s.cta}
          onClick={() =>
            edit({
              id: uid(),
              name: "",
              color: colors[t.attributes.length % colors.length],
              defaults: [],
              overrides: {},
            })
          }
        >
          <Plus />
          Add attribute
        </button>
      </div>
      <div className={s.toolbar}>
        <ObjectPicker {...{ c, object, choose }} defaults />
        {object && (
          <label>
            Access by
            <select
              aria-label="Access by"
              value={object.accessBy ?? "Roles"}
              onChange={(e) =>
                c.patch(id, { accessBy: e.target.value as Obj["accessBy"] })
              }
            >
              <option>Roles</option>
              <option>Attributes</option>
            </select>
          </label>
        )}
        {object && (
          <button className={s.previewLink} onClick={() => preview()}>
            <ScanEye />
            Preview access
          </button>
        )}
      </div>
      {!enabled && (
        <div className={s.notice}>
          <Users />
          Roles control access to {scope}. Switch to Attributes to use this
          grid.
        </div>
      )}
      <div className={s.frame}>
        <table
          onKeyDown={navigateCells}
          className={s.grid}
          aria-label="Attribute permissions"
        >
          <thead>
            {object && (
              <tr>
                <th />
                <th colSpan={operations.length}>Permissions</th>
                {actions.length > 0 && (
                  <th data-group="actions" colSpan={actions.length}>
                    Actions
                  </th>
                )}
                {views.length > 0 && (
                  <th data-group="views" colSpan={views.length}>
                    Views
                  </th>
                )}
                <th />
              </tr>
            )}
            <tr>
              <th>Attribute</th>
              {operations.map((k) => (
                <th key={k}>{k}</th>
              ))}
              {[...actions, ...views].map((x) => (
                <th key={x.id} title={x.name}>
                  {x.name}
                </th>
              ))}
              <th>{object ? "" : "Overrides"}</th>
            </tr>
          </thead>
          <tbody>
            {t.attributes.map((a) => {
              const changed = a.overrides[id];
              return (
                <tr key={a.id} data-row={a.id}>
                  <td>
                    <button
                      className={s.edit}
                      aria-label={"Edit " + a.name}
                      onClick={() => edit(a)}
                    >
                      <Mark a={a} />
                      <strong>{a.name}</strong>
                      <Pencil />
                    </button>
                  </td>
                  {operations.map((k) => (
                    <td key={k} data-changed={changed?.[k] !== undefined}>
                      <label
                        title={
                          changed?.[k] !== undefined
                            ? "Customized for " + scope
                            : object
                              ? "Uses attribute defaults"
                              : undefined
                        }
                      >
                        <input
                          type="checkbox"
                          disabled={!enabled}
                          aria-label={a.name + " " + k + " " + scope}
                          checked={grants(a, id, k)}
                          onChange={(e) =>
                            patch(setGrant(a, id, k, e.target.checked))
                          }
                        />
                      </label>
                    </td>
                  ))}
                  {[actions, views].map((rows, i) =>
                    rows.map((row) => {
                      const view = i === 1,
                        blocked = view && !grants(a, id, "Read");
                      return (
                        <td key={row.id}>
                          <label
                            title={
                              blocked ? "Read permission is required" : row.name
                            }
                          >
                            <input
                              type="checkbox"
                              disabled={!enabled || blocked}
                              aria-label={
                                a.name +
                                (view ? " view " : " action ") +
                                row.name
                              }
                              checked={
                                !blocked &&
                                (row.attributes?.includes(a.id) ?? view)
                              }
                              onChange={(e) =>
                                assign(row, a, e.target.checked, view)
                              }
                            />
                          </label>
                        </td>
                      );
                    }),
                  )}
                  <td>
                    {object ? (
                      <div className={s.more}>
                        {changed && enabled && (
                          <button
                            title={
                              "Reset " + a.name + " permissions to defaults"
                            }
                            onClick={() => {
                              const overrides = { ...a.overrides };
                              delete overrides[id];
                              patch({ ...a, overrides });
                            }}
                          >
                            <RotateCcw />
                          </button>
                        )}
                        {enabled && (
                          <button
                            title={"Preview as " + a.name}
                            onClick={() => preview(a)}
                          >
                            <ScanEye />
                          </button>
                        )}
                      </div>
                    ) : (
                      <small>{Object.keys(a.overrides).length || "—"}</small>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className={s.caption}>
        {!object
          ? "Choose an object to customize these defaults, assign actions and control individual views."
          : enabled
            ? "Tinted cells override defaults for this object. Views require Read. Role grants do not apply."
            : "Attribute settings are inactive while Roles is selected."}
      </p>
      {object && (
        <button className={s.defaults} onClick={() => choose("")}>
          Edit attribute defaults
          <ArrowUpRight />
        </button>
      )}
    </div>
  );
}

export function Preview({
  c,
  object,
  choose,
  start,
  configure,
}: Scope & { start: string; configure: () => void }) {
  const t = c.m.tables!;
  const [ids, setIds] = useState([start]);
  const [roleId, setRole] = useState(start);
  const held = t.attributes.filter((a) => ids.includes(a.id));
  const role = t.roles.find((r) => r.id === roleId) ?? t.roles[0];
  if (!object)
    return <div className={s.page}>Add an object to preview access.</div>;
  const byAttribute = object.accessBy === "Attributes";
  const actions = t.actions.filter((x) => x.object === object.id);
  const views = t.views.filter((x) => x.object === object.id);
  function result(k: Operation | Item, view = false) {
    const from = sources(object!, role, held, k, view);
    return (
      <div key={typeof k === "string" ? k : k.id} className={s.result}>
        <strong>{typeof k === "string" ? k : k.name}</strong>
        <span>
          {from.map((x) => (
            <span key={x.id}>
              <i style={{ background: x.color }} />
              {x.name}
            </span>
          ))}
        </span>
        <b data-on={!!from.length}>
          {from.length ? (
            <>
              <Check />
              Allowed
            </>
          ) : (
            <>
              <Minus />
              No grant
            </>
          )}
        </b>
      </div>
    );
  }
  return (
    <div className={s.page}>
      <div className={s.heading}>
        <div>
          <h2>Preview access</h2>
          <p>Test one record at a time. Your selections are temporary.</p>
        </div>
      </div>
      <div className={s.toolbar}>
        <ObjectPicker {...{ c, object, choose }} />
        {!byAttribute && (
          <label>
            Role
            <select
              aria-label="Preview role"
              value={role?.id ?? ""}
              onChange={(e) => setRole(e.target.value)}
            >
              {t.roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {byAttribute && (
          <button className={s.previewLink} onClick={configure}>
            <Tags />
            Edit permissions
          </button>
        )}
      </div>
      <div className={s.preview}>
        <section className={s.section}>
          <header>
            {byAttribute ? <Tags /> : <Users />}
            <strong>
              {byAttribute ? "Attributes on this record" : "Role access"}
            </strong>
            {byAttribute && (
              <button disabled={!held.length} onClick={() => setIds([])}>
                Clear
              </button>
            )}
          </header>
          {byAttribute &&
            t.attributes.map((a) => (
              <label key={a.id}>
                <Mark a={a} />
                {a.name}
                <input
                  type="checkbox"
                  aria-label={"Has " + a.name}
                  checked={held.includes(a)}
                  onChange={(e) =>
                    setIds(
                      e.target.checked
                        ? [...ids, a.id]
                        : ids.filter((x) => x !== a.id),
                    )
                  }
                />
              </label>
            ))}
          <p>
            {byAttribute
              ? "Only selected attributes grant access. Roles have no effect on this record."
              : role
                ? "This object uses role permissions. Attributes have no effect."
                : "Add a role in Roles to preview role permissions."}
          </p>
        </section>
        <section className={s.section} aria-live="polite">
          <header>
            <strong>Permissions</strong>
          </header>
          {(byAttribute ? operations : crud).map((k) => result(k))}
          {actions.length > 0 && (
            <header>
              <strong>Actions</strong>
            </header>
          )}
          {actions.map((k) => result(k))}
          {views.length > 0 && (
            <header>
              <strong>Views</strong>
            </header>
          )}
          {views.map((k) => result(k, true))}
        </section>
      </div>
    </div>
  );
}
