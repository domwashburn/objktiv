import { useState } from "react";
import { Check, Plus, Users } from "lucide-react";
import type { Item } from "../modeling";
import type { Context } from "../main";
import { colors, uid, type Model, type Obj } from "../model";
import {
  actionAccess,
  assignPermissions,
  actionColumns,
  enabled,
  gated,
  permissionsFor,
  presets,
  type Group,
  type Operation,
} from "../access";
import { Dialog } from "./Workspace";
import { navigateCells } from "./Cells";
import ui from "./ui.module.scss";
import s from "./GrantEditor.module.scss";

export type GrantRequest = {
  object: string;
  type: Group;
  id?: string;
};

const normalize = (name: string) => name.trim().toLowerCase();
function patch(m: Model, id: string, values: Partial<Obj>) {
  return {
    ...m,
    objects: m.objects.map((o) => (o.id === id ? { ...o, ...values } : o)),
  };
}
function options(m: Model, group: Group) {
  const list = m.tables![group];
  return [
    ...list,
    ...presets[group].filter(
      (p) =>
        !list.some(
          (x) =>
            normalize(x.name) === normalize(p.name) ||
            (group === "roles" &&
              normalize(x.name) === normalize(p.name) + "s"),
        ),
    ),
  ];
}

export function GrantEditor({
  c,
  request,
  close,
}: {
  c: Context;
  request: GrantRequest;
  close: () => void;
}) {
  const original = c.m.objects.find((o) => o.id === request.object)!;
  const group =
    request.type === "roles" && gated(original) ? "attributes" : request.type;
  const attributes = group === "attributes";
  const noun = attributes ? "access level" : "role";
  const [draft, stage] = useState(() =>
    enabled(original, group)
      ? c.m
      : patch(c.m, original.id, {
          accessBy: "Both",
          scopes: { ...original.scopes, [group]: [] },
        }),
  );
  const o = draft.objects.find((o) => o.id === request.object)!;
  const t = draft.tables!;
  const { columns, defaults: permissions, additional } = actionColumns(t, o);

  const [name, rename] = useState("");
  const [roleName, roleInput] = useState("");
  const [dirty, touch] = useState(false);
  const rows = options(draft, group);
  const eligible = o.scopes?.eligible ?? [];

  function change(m: Model) {
    touch(true);
    stage(m);
  }
  function setScope(accessBy: Obj["accessBy"]) {
    change(patch(draft, o.id, { accessBy }));
  }
  function toggleEligible(name: string) {
    const old = t.roles.find((r) => normalize(r.name) === normalize(name));
    const id = old?.id ?? uid();
    const entry = {
      id,
      name: name.trim(),
      order: t.roles.length,
      grants: {},
      color:
        presets.roles.find((p) => p.name === name)?.color ??
        colors[t.roles.length % colors.length],
    };
    const tables = old ? t : { ...t, roles: [...t.roles, entry] };
    const next = eligible.includes(id)
      ? eligible.filter((x) => x !== id)
      : [...eligible, id];
    change(
      patch({ ...draft, tables }, o.id, {
        scopes: { ...o.scopes, eligible: next },
      }),
    );
    roleInput("");
  }
  function assign(name: string, ops: readonly Operation[], id?: string) {
    return assignPermissions(draft, o, group, name, ops, id);
  }
  function remove(id: string) {
    const ids = t[group]
      .filter((x) => enabled(o, group, x.id) && x.id !== id)
      .map((x) => x.id);
    change(patch(draft, o.id, { scopes: { ...o.scopes, [group]: ids } }));
  }
  function actionChange(
    action: Item,
    name: string,
    id: string | undefined,
    on: boolean,
  ) {
    // Activating an individual action never grants object-wide rights.
    const model = id && enabled(o, group, id) ? draft : assign(name, [], id);
    const tables = model.tables!;
    const obj = model.objects.find((x) => x.id === o.id)!;
    const key = id ?? tables[group].at(-1)!.id;

    const grants = actionAccess(tables, obj, action);
    const next =
      grants.selected.includes(key) === on ? action : grants.toggle(key, group);
    change({
      ...model,
      tables: {
        ...tables,
        actions: tables.actions.map((a) => (a.id === next.id ? next : a)),
      },
    });
  }
  function add() {
    if (!name.trim() || duplicate) return;
    change(assign(name, ["Read"]));
    rename("");
  }
  const duplicate = rows.some((x) => normalize(x.name) === normalize(name));
  const missingRoles = o.accessBy === "Selected roles" && !eligible.length;
  return (
    <Dialog
      title={
        (attributes ? "Access level" : "Role") + " permissions · " + o.name
      }
      close={close}
      className={s.dialog}
    >
      {attributes ? (
        <div className={s.scope}>
          <div className={s.mode}>
            <strong>
              <Users /> Role scope
            </strong>
            <select
              aria-label="Role scope"
              value={o.accessBy}
              onChange={(e) => setScope(e.target.value as Obj["accessBy"])}
            >
              <option value="Attributes">Access levels only</option>
              <option>All roles</option>
              <option>Selected roles</option>
              <option value="Both">Roles or access levels</option>
            </select>
          </div>
          {o.accessBy === "Selected roles" && (
            <>
              <div className={s.choices}>
                {options(draft, "roles").map((r) => {
                  const checked = "id" in r && eligible.includes(r.id);
                  return (
                    <button
                      key={"id" in r ? r.id : r.name}
                      aria-pressed={checked}
                      onClick={() => toggleEligible(r.name)}
                    >
                      <i style={{ background: r.color }} />
                      {r.name}
                      {checked && <Check />}
                    </button>
                  );
                })}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (roleName.trim()) toggleEligible(roleName);
                  }}
                >
                  <input
                    aria-label="New eligible role"
                    placeholder="New role…"
                    value={roleName}
                    onChange={(e) => roleInput(e.target.value)}
                  />
                  <button
                    disabled={!roleName.trim()}
                    aria-label="Add eligible role"
                  >
                    <Plus />
                  </button>
                </form>
              </div>
            </>
          )}
          <small>
            {o.accessBy === "All roles"
              ? "Anyone with a role can use the permissions of their access levels on this record."
              : o.accessBy === "Selected roles"
                ? "Only people with a selected role can use the permissions below."
                : o.accessBy === "Both"
                  ? "A role or an access level can grant access independently."
                  : "Only access levels on this record grant access."}
          </small>
        </div>
      ) : (
        <small>
          {original.accessBy === "Attributes"
            ? "Adding a role lets it grant access alongside this object’s access levels."
            : "Role permissions apply to this object only."}
        </small>
      )}
      <div className={s.frame}>
        <table
          aria-label={attributes ? "Access level matrix" : "Role matrix"}
          onKeyDown={navigateCells}
        >
          <thead>
            <tr>
              <th />
              {!!permissions.length && (
                <th colSpan={permissions.length}>Default actions</th>
              )}
              {!!additional.length && (
                <th data-group="actions" colSpan={additional.length}>
                  {o.name} actions
                </th>
              )}
            </tr>
            <tr>
              <th>{attributes ? "Access level" : "Role"}</th>
              {permissions.map(({ op, name }) => (
                <th key={op} title={op}>
                  {name}
                </th>
              ))}
              {additional.map(({ action, access }) => (
                <th
                  key={action.id}
                  title={
                    access.operation
                      ? "Inherits " + access.operation
                      : "Custom action"
                  }
                >
                  {action.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const id = "id" in row ? row.id : undefined;
              const current = "id" in row ? permissionsFor(row, o.id) : [];
              const active =
                !!id &&
                enabled(o, group, id) &&
                (!!current.length ||
                  columns.some(({ access }) => access.selected.includes(id)));
              const defaults = current.length
                ? current
                : (presets[group].find((p) => p.name === row.name)
                    ?.permissions ?? ["Read"]);
              return (
                <tr
                  key={id ?? row.name}
                  data-row={id ?? row.name}
                  data-active={active}
                  data-focus={!!id && id === request.id}
                >
                  <td>
                    <label
                      title={
                        active
                          ? "Remove from this object"
                          : "Add with " + defaults.join(", ")
                      }
                    >
                      <input
                        type="checkbox"
                        aria-label={"Include " + row.name}
                        checked={active}
                        onChange={() =>
                          active
                            ? remove(id!)
                            : change(assign(row.name, defaults, id))
                        }
                      />
                      <i style={{ background: row.color }} />
                      {row.name}
                    </label>
                  </td>
                  {permissions.map(({ op, name }) => (
                    <td key={op}>
                      <label title={row.name + " · " + name}>
                        <input
                          type="checkbox"
                          aria-label={row.name + " " + name}
                          checked={active && current.includes(op)}
                          onChange={(e) =>
                            change(
                              assign(
                                row.name,
                                e.target.checked
                                  ? [...(active ? current : []), op]
                                  : current.filter((x) => x !== op),
                                id,
                              ),
                            )
                          }
                        />
                      </label>
                    </td>
                  ))}
                  {additional.map(({ action, access }) => {
                    const changed = !!id && access.changed(id);
                    return (
                      <td key={action.id} data-changed={active && changed}>
                        <label
                          title={
                            row.name +
                            " · " +
                            action.name +
                            (changed ? " · Override" : "")
                          }
                        >
                          <input
                            type="checkbox"
                            aria-label={row.name + " action " + action.name}
                            checked={active && access.selected.includes(id!)}
                            onChange={(e) =>
                              actionChange(
                                action,
                                row.name,
                                id,
                                e.target.checked,
                              )
                            }
                          />
                        </label>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <form
        className={s.add}
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input
          aria-label={attributes ? "Access level name" : "Role name"}
          placeholder={"New " + noun + " name…"}
          value={name}
          onChange={(e) => rename(e.target.value)}
        />
        <button disabled={!name.trim() || duplicate}>
          <Plus /> Add {noun}
        </button>
      </form>
      <small>
        {duplicate
          ? "That " + noun + " is already in the grid."
          : "Select a name to use its defaults, or check individual cells. New names start with Read."}
      </small>
      <footer>
        {missingRoles && <small role="alert">Choose at least one role.</small>}
        <button onClick={close}>Cancel</button>
        <button
          className={ui.primary}
          disabled={
            !dirty ||
            missingRoles ||
            !!name.trim() ||
            (o.accessBy === "Selected roles" && !!roleName.trim())
          }
          onClick={() => {
            c.update(draft);
            close();
          }}
        >
          <Check /> Save permissions
        </button>
      </footer>
    </Dialog>
  );
}
