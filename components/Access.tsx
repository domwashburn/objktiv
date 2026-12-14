import { useState } from "react";
import {
  Table2,
  Zap,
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
import type { Item, Tables } from "../modeling";
import {
  actionAccess,
  enabled as uses,
  gated,
  principals,
  qualifies,
  requirement,
  modeNames,
  actionColumns,
  grants,
  operations,
  setGrant,
  sources,
  type Attribute,
  type Operation,
} from "../access";
import { GrantEditor } from "./GrantEditor";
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
  Editor: Pencil,
  Reviewer: ScanEye,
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
        aria-pressed={mode === "Actions"}
        onClick={() => change("Actions")}
      >
        <Zap />
        Action matrix
      </button>
      <button
        aria-pressed={mode === "Preview"}
        onClick={() => change("Preview")}
      >
        <ScanEye />
        Preview
      </button>
      {mode !== "Actions" && (
        <button onClick={attributes}>
          <Tags />
          Access level permissions
          <ArrowUpRight />
        </button>
      )}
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
    <Dialog
      title={existing ? "Edit access level" : "New access level"}
      close={close}
    >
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
            Access level name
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
          <small role="alert">This access level already exists.</small>
        )}
        <small>
          {existing
            ? "Changes apply across all objects."
            : "New access levels start with no permissions. Set them in the grid."}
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
              Delete access level
            </button>
          )}
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className={ui.primary} disabled={!name.trim() || duplicate}>
            {existing ? "Save changes" : "Add access level"}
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
  label = defaults ? "Permissions for" : "Preview object",
}: Scope & { defaults?: boolean; label?: string }) {
  return (
    <label>
      Object
      <select
        aria-label={label}
        value={object?.id ?? ""}
        onChange={(e) => choose(e.target.value)}
      >
        {defaults && <option value="">Access level defaults</option>}
        {c.m.objects.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function ScopeButton({ c, object }: { c: Context; object: Obj }) {
  const attributes = uses(object, "attributes");
  const [open, set] = useState(false);
  return (
    <>
      <button className={s.scopeButton} onClick={() => set(true)}>
        <Users />{" "}
        {gated(object)
          ? "Role scope · " + requirement(object, c.m.tables!)
          : attributes
            ? "Role scope"
            : "Default actions"}{" "}
        <Pencil />
      </button>
      {open && (
        <GrantEditor
          c={c}
          request={{
            object: object.id,
            type: attributes ? "attributes" : "roles",
          }}
          close={() => set(false)}
        />
      )}
    </>
  );
}

export function ActionMatrix({
  c,
  object,
  choose,
  focusId,
}: Scope & { focusId?: string }) {
  if (!object)
    return (
      <div className={s.page}>Add an object to assign action permissions.</div>
    );
  const t = c.m.tables!;
  const scoped = uses(object, "attributes");
  const { attributes, roles } = principals(t, object);
  const choices = [...attributes, ...roles];
  const actions = t.actions.filter((x) => x.object === object.id);
  function save(item: Item) {
    const actions = t.actions.map((row) => (row.id === item.id ? item : row));
    c.update({ ...c.m, tables: { ...t, actions } });
  }
  return (
    <div className={s.page}>
      <div className={s.heading}>
        <div>
          <h2>Action permissions</h2>
          <p>
            Choose which{" "}
            {object.accessBy === "Both"
              ? "roles or access levels"
              : scoped
                ? "access levels"
                : "roles"}{" "}
            allow each action on {object.name}.{" "}
            {gated(object) && "An eligible role is also required."}
          </p>
        </div>
      </div>
      <div className={s.toolbar}>
        <ObjectPicker
          c={c}
          object={object}
          choose={choose}
          label="Action permissions for"
        />
        <ScopeButton c={c} object={object} />
        <button
          className={s.previewLink}
          onClick={() =>
            c.showPermissions(
              object.id,
              undefined,
              scoped ? "attributes" : "roles",
            )
          }
        >
          {scoped ? <Tags /> : <Users />} {scoped ? "Access level" : "Role"}{" "}
          permissions
        </button>
      </div>
      {!actions.length ? (
        <p>
          Add actions to {object.name} on the diagram or in the Actions table.
        </p>
      ) : !choices.length ? (
        <p>
          Add {scoped ? "an access level" : "a role"} to start assigning
          actions.
        </p>
      ) : (
        <>
          <div className={s.frame}>
            <table
              className={s.grid + " " + s.actions}
              aria-label="Action permissions"
              onKeyDown={navigateCells}
            >
              <thead>
                {!!attributes.length && !!roles.length && (
                  <tr>
                    <th />
                    <th colSpan={attributes.length}>Access levels</th>
                    <th data-group="actions" colSpan={roles.length}>
                      Roles
                    </th>
                  </tr>
                )}
                <tr>
                  <th scope="col">Action</th>
                  {choices.map((x) => (
                    <th key={x.id} scope="col" title={x.name}>
                      <span style={{ background: x.color }} />
                      {x.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {actions.map((action) => {
                  const { operation, selected, toggle, reset, changed } =
                    actionAccess(t, object, action);
                  return (
                    <tr key={action.id} data-row={action.id}>
                      <td>
                        <div className={s.actionLabel}>
                          <div>
                            <strong title={action.name}>{action.name}</strong>
                            <small>
                              {operation ?? "Custom"} · {selected.length} of{" "}
                              {choices.length}
                            </small>
                          </div>
                          {choices.some((x) => changed(x.id)) && (
                            <button
                              title={
                                "Reset " +
                                action.name +
                                " to " +
                                operation +
                                " defaults"
                              }
                              onClick={() => save(reset())}
                            >
                              <RotateCcw />
                            </button>
                          )}
                        </div>
                      </td>
                      {choices.map((x, index) => (
                        <td key={x.id} data-changed={changed(x.id)}>
                          <label title={x.name + " · " + action.name}>
                            <input
                              type="checkbox"
                              aria-label={x.name + " action " + action.name}
                              autoFocus={index === 0 && action.id === focusId}
                              checked={selected.includes(x.id)}
                              onChange={() => save(toggle(x.id))}
                            />
                          </label>
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className={s.caption}>
            Standard actions use the object’s permissions. Tinted cells override
            them for one action. Custom actions use only the checks in their
            row.
          </p>
        </>
      )}
    </div>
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
  const enabled = !object || uses(object, "attributes");
  const { defaults, additional: columns } = object
    ? actionColumns(t, object)
    : { defaults: operations.map((op) => ({ op, name: op })), additional: [] };
  const actions = columns.map((x) => x.action);
  const views = t.views.filter((x) => x.object === id);
  function save(patch: Partial<Tables>) {
    c.update({ ...c.m, tables: { ...t, ...patch } });
  }
  function patch(a: Attribute) {
    save({ attributes: t.attributes.map((x) => (x.id === a.id ? a : x)) });
  }
  function assignView(row: Item, a: Attribute, on: boolean) {
    const ids = row.attributes ?? t.attributes.map((x) => x.id);
    const next = on ? [...ids, a.id] : ids.filter((key) => key !== a.id);
    save({
      views: t.views.map((x) =>
        x === row
          ? {
              ...x,
              attributes:
                next.length === t.attributes.length ? undefined : next,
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
            if (
              object?.scopes?.attributes &&
              attributes.length > t.attributes.length
            ) {
              c.update({
                ...c.m,
                tables: { ...t, attributes },
                objects: c.m.objects.map((o) =>
                  o.id === id
                    ? {
                        ...o,
                        scopes: {
                          ...o.scopes,
                          attributes: [
                            ...object.scopes!.attributes!,
                            attributes.at(-1)!.id,
                          ],
                        },
                      }
                    : o,
                ),
              });
            } else save({ attributes });
            if (attributes.length < t.attributes.length)
              c.notify("Access level deleted");
          }}
        />
      )}
      <div className={s.heading}>
        <div>
          <h2>Access level permissions</h2>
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
          Add access level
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
              {Object.entries(modeNames).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        {object && enabled && <ScopeButton c={c} object={object} />}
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
          Roles control access to {scope}. Switch to Access levels to use this
          grid.
        </div>
      )}
      <div className={s.frame}>
        <table
          onKeyDown={navigateCells}
          className={s.grid}
          aria-label="Access level permissions"
        >
          <thead>
            {object && (
              <tr>
                <th />
                {defaults.length > 0 && (
                  <th colSpan={defaults.length}>Default actions</th>
                )}
                {actions.length > 0 && (
                  <th data-group="actions" colSpan={actions.length}>
                    {object.name} actions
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
              <th>Access level</th>
              {defaults.map(({ op, name }) => (
                <th key={op} title={op}>
                  {name}
                </th>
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
            {t.attributes
              .filter(
                (a) => !object || !enabled || uses(object, "attributes", a.id),
              )
              .map((a) => {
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
                    {defaults.map(({ op: k, name }) => (
                      <td key={k} data-changed={changed?.[k] !== undefined}>
                        <label
                          title={
                            changed?.[k] !== undefined
                              ? "Customized for " + scope
                              : object
                                ? "Uses access level defaults"
                                : undefined
                          }
                        >
                          <input
                            type="checkbox"
                            disabled={!enabled}
                            aria-label={a.name + " " + name + " " + scope}
                            checked={grants(a, id, k)}
                            onChange={(e) =>
                              patch(setGrant(a, id, k, e.target.checked))
                            }
                          />
                        </label>
                      </td>
                    ))}
                    {[actions, views].map((rows, i) =>
                      rows.map((row, index) => {
                        const access =
                          i === 0 ? columns[index].access : undefined;
                        const view = i === 1,
                          blocked = view && !grants(a, id, "Read");
                        return (
                          <td key={row.id} data-changed={access?.changed(a.id)}>
                            <label
                              title={
                                blocked
                                  ? "Read permission is required"
                                  : row.name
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
                                  (access
                                    ? access.selected.includes(a.id)
                                    : (row.attributes?.includes(a.id) ?? true))
                                }
                                onChange={(e) =>
                                  access
                                    ? save({
                                        actions: t.actions.map((x) =>
                                          x === row ? access.toggle(a.id) : x,
                                        ),
                                      })
                                    : assignView(row, a, e.target.checked)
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
            ? "Tinted cells override defaults for this object. Views require Read. " +
              (gated(object)
                ? "A qualifying role is required for every grant."
                : object.accessBy === "Both"
                  ? "Role grants also apply."
                  : "Role grants do not apply.")
            : "Access level settings are inactive while Roles is selected."}
      </p>
      {object && (
        <button className={s.defaults} onClick={() => choose("")}>
          Edit access level defaults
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
  const role =
    t.roles.find((r) => r.id === roleId) ??
    (object?.accessBy === "Roles" || !object?.accessBy
      ? t.roles[0]
      : undefined);
  if (!object)
    return <div className={s.page}>Add an object to preview access.</div>;
  const byAttribute = uses(object, "attributes");
  const { defaults, additional } = actionColumns(t, object);
  const actions = additional.map((x) => x.action);
  const views = t.views.filter((x) => x.object === object.id);
  function result(k: Operation | Item, view = false, name?: string) {
    const from = sources(object!, role, held, k, view);
    return (
      <div key={typeof k === "string" ? k : k.id} className={s.result}>
        <strong>{typeof k === "string" ? (name ?? k) : k.name}</strong>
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
        {object.accessBy !== "Attributes" && (
          <label>
            Role
            <select
              aria-label="Preview role"
              value={role?.id ?? ""}
              onChange={(e) => setRole(e.target.value)}
            >
              {byAttribute && <option value="">No role</option>}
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
              {byAttribute ? "Access levels on this record" : "Role access"}
            </strong>
            {byAttribute && (
              <button disabled={!held.length} onClick={() => setIds([])}>
                Clear
              </button>
            )}
          </header>
          {byAttribute &&
            principals(t, object).attributes.map((a) => (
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
            {gated(object)
              ? qualifies(object, role)
                ? "Role requirement met. Grants come from the selected access levels."
                : "Role requirement not met. Eligible roles · " +
                  requirement(object, t)
              : object.accessBy === "Both"
                ? "Grants from the role and selected access levels combine."
                : byAttribute
                  ? "Only selected access levels grant access. Roles have no effect on this record."
                  : role
                    ? "This object uses role permissions. Access levels have no effect."
                    : "Add a role in Roles to preview role permissions."}
          </p>
        </section>
        <section className={s.section} aria-live="polite">
          {defaults.length > 0 && (
            <header>
              <strong>Default actions</strong>
            </header>
          )}
          {defaults.map(({ op, name }) => result(op, false, name))}
          {!defaults.length && !actions.length && (
            <p>No actions on {object.name}.</p>
          )}
          {actions.length > 0 && (
            <header>
              <strong>{object.name} actions</strong>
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
