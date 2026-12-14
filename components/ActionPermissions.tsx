import { useState, type CSSProperties } from "react";
import { Plus, RotateCcw, Table2, Zap } from "lucide-react";
import {
  actionAccess,
  enabled,
  gated,
  include,
  requirement,
  type Group,
} from "../access";
import type { Context } from "../main";
import { colors, uid, type Obj } from "../model";
import type { Item, Tables } from "../modeling";
import { Popup, RecordOptions } from "./Cells";
import s from "./CardSections.module.scss";

export function ActionPermissions({
  c,
  object,
  action,
}: {
  c: Context;
  object: Obj;
  action: Item;
}) {
  const t = c.m.tables!;
  const [source, setSource] = useState<Group>("attributes");
  const mixed = object.accessBy === "Both";
  const scoped = mixed
    ? source === "attributes"
    : enabled(object, "attributes");
  const group = scoped ? "attributes" : "roles";
  const { choices, selected, operation, changed, toggle, reset } = actionAccess(
    t,
    object,
    action,
  );
  const assigned = choices.filter((x) => selected.includes(x.id));
  const names = assigned.map((x) => x.name).join(", ");
  const visible =
    action.name.length > 10 ||
    (assigned.length >= 2 &&
      assigned[0].name.length + assigned[1].name.length > 19)
      ? 1
      : 2;
  const custom = choices.some((x) => changed(x.id));
  const title = "Permissions for " + action.name;
  function save(item: Item, tables: Tables = t, obj = object) {
    const actions = t.actions.map((x) => (x.id === item.id ? item : x));
    c.update({
      ...c.m,
      objects: c.m.objects.map((o) => (o.id === obj.id ? obj : o)),
      tables: { ...tables, actions },
    });
  }
  function create(name: string) {
    if (
      t[group].some(
        (x) => x.name.trim().toLowerCase() === name.trim().toLowerCase(),
      )
    ) {
      c.notify(
        "Add this " +
          (scoped ? "access level" : "role") +
          " to the object first",
      );
      return;
    }
    const entry = {
      id: uid(),
      name,
      color: colors[choices.length % colors.length],
    };
    const next = scoped
      ? {
          ...t,
          attributes: [
            ...t.attributes,
            { ...entry, defaults: [], overrides: {} },
          ],
        }
      : {
          ...t,
          roles: [...t.roles, { ...entry, order: t.roles.length, grants: {} }],
        };
    save(toggle(entry.id, group), next, include(object, group, entry.id));
  }
  return (
    <Popup
      label={title}
      description={names || "No assignments"}
      panelLabel={title}
      triggerClass={s.grants}
      trigger={
        assigned.length ? (
          <>
            {assigned.slice(0, visible).map((x) => (
              <span
                className={s.pill}
                key={x.id}
                title={names}
                style={{ "--grant": x.color } as CSSProperties}
              >
                <b />
                <span>{x.name}</span>
              </span>
            ))}
            {assigned.length > visible && (
              <span className={s.extra} title={names}>
                +{assigned.length - visible}
              </span>
            )}
          </>
        ) : (
          <span className={s.assign}>
            <Plus /> Assign
          </span>
        )
      }
    >
      {(close) => (
        <>
          <div className={s.permissionHeader}>
            <Zap />
            <strong>{action.name}</strong>
            <small>{object.name}</small>
          </div>
          {gated(object) && (
            <div className={s.permissionHeader}>
              <small>Requires a role · {requirement(object, t)}</small>
            </div>
          )}
          {mixed && (
            <div className={s.permissionHeader}>
              <button
                aria-pressed={scoped}
                onClick={() => setSource("attributes")}
              >
                Access levels
              </button>
              <button aria-pressed={!scoped} onClick={() => setSource("roles")}>
                Roles
              </button>
            </div>
          )}
          <RecordOptions
            key={group}
            label={scoped ? "access levels" : group}
            choices={choices.filter((x) => "defaults" in x === scoped)}
            selected={selected}
            change={(id) => save(toggle(id))}
            create={{
              noun: scoped ? "access level" : "role",
              requireName: true,
              add: (name) => {
                create(name);
                close();
              },
            }}
          />
          <div className={s.permissionTools}>
            <button
              onClick={() => {
                close();
                c.showPermissions(object.id, action.id);
              }}
            >
              <Table2 /> Action matrix
            </button>
            {operation &&
              (custom ? (
                <button
                  onClick={() => save(reset())}
                  title={
                    "Use " + operation + " permissions from " + object.name
                  }
                >
                  <RotateCcw /> Use {operation} defaults
                </button>
              ) : (
                <small>Uses {operation} permissions</small>
              ))}
          </div>
        </>
      )}
    </Popup>
  );
}
