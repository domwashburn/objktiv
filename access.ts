import { colors, uid, type Obj, type Model } from "./model";
import type { Item, Role, Tables } from "./modeling";

export const crud = ["Create", "Read", "Update", "Delete"] as const;
export const operations = [...crud, "Comment"] as const;
export type Operation = (typeof operations)[number];
export type Group = "attributes" | "roles";
// CRUD uses single-letter codes in existing models. Keep Comment distinct from Create.
export const roleCode = (op: Operation) => (op === "Comment" ? "M" : op[0]);
export type Attribute = {
  id: string;
  name: string;
  color: string;
  defaults: Operation[];
  overrides: Record<string, Partial<Record<Operation, boolean>>>;
};

type Preset = {
  name: string;
  color: string;
  permissions: readonly Operation[];
};
export const presets: Record<Group, Preset[]> = {
  attributes: [
    { name: "Owner", color: "#6b35ff", permissions: operations },
    {
      name: "Creator",
      color: "#eb299e",
      permissions: ["Read", "Update", "Comment"],
    },
    {
      name: "Contributor",
      color: "#008e81",
      permissions: ["Create", "Read", "Update", "Comment"],
    },
    { name: "Viewer", color: "#088fd1", permissions: ["Read"] },
    { name: "Commenter", color: "#e57317", permissions: ["Read", "Comment"] },
    {
      name: "Editor",
      color: "#2e5af5",
      permissions: ["Read", "Update", "Comment"],
    },
    { name: "Reviewer", color: "#aa3187", permissions: ["Read", "Comment"] },
  ],
  roles: [
    { name: "Admin", color: "#612bf5", permissions: operations },
    {
      name: "User",
      color: "#008e81",
      permissions: ["Create", "Read", "Update"],
    },
    { name: "Guest", color: "#68718a", permissions: ["Read"] },
  ],
};

export function starterAttributes(): Attribute[] {
  // Editor and Reviewer are available on demand, with no model-wide grants.
  return presets.attributes.slice(0, 5).map(({ name, color, permissions }) => ({
    id: uid(),
    name,
    color,
    defaults: [...permissions],
    overrides: {},
  }));
}

export const grants = (a: Attribute, object: string, op: Operation) =>
  a.overrides[object]?.[op] ?? a.defaults.includes(op);

// Exceptions follow default changes for every other permission.
export function setGrant(
  a: Attribute,
  object: string,
  op: Operation,
  on: boolean,
): Attribute {
  const overrides = { ...a.overrides };
  const defaults = object
    ? a.defaults
    : operations.filter((k) => (k === op ? on : a.defaults.includes(k)));
  for (const id of object ? [object] : Object.keys(overrides)) {
    const changes = { ...overrides[id] };
    if (object) changes[op] = on;
    if (changes[op] === defaults.includes(op)) delete changes[op];
    if (Object.keys(changes).length) overrides[id] = changes;
    else delete overrides[id];
  }
  return { ...a, defaults, overrides };
}

export const modeNames = {
  Roles: "Roles",
  Attributes: "Access levels",
  "All roles": "All roles + access levels",
  "Selected roles": "Selected roles + access levels",
  Both: "Roles or access levels",
};

export function gated(o: Obj) {
  return o.accessBy === "All roles" || o.accessBy === "Selected roles";
}
export function qualifies(o: Obj, role?: Role) {
  return (
    !gated(o) ||
    (!!role &&
      (o.accessBy === "All roles" || !!o.scopes?.eligible?.includes(role.id)))
  );
}
export function requirement(o: Obj, t: Tables) {
  if (o.accessBy === "All roles") return "Any role";
  const selected = t.roles.filter((r) => qualifies(o, r));
  return selected.map((r) => r.name).join(", ") || "No eligible roles";
}

export function enabled(o: Obj, group: Group, id?: string) {
  const active =
    group === "attributes"
      ? !!o.accessBy && o.accessBy !== "Roles"
      : !o.accessBy || o.accessBy === "Roles" || o.accessBy === "Both";
  return active && (!id || (o.scopes?.[group]?.includes(id) ?? true));
}

export function include(o: Obj, group: Group, id: string): Obj {
  if (enabled(o, group, id)) return o;
  const active = enabled(o, group);
  const previous = active ? (o.scopes?.[group] ?? []) : [];
  return {
    ...o,
    accessBy: active ? o.accessBy : "Both",
    scopes: { ...o.scopes, [group]: [...previous, id] },
  };
}

export function principals(t: Tables, o: Obj) {
  const attributes = t.attributes.filter((a) => enabled(o, "attributes", a.id));
  const roles = t.roles
    .filter((r) => enabled(o, "roles", r.id))
    .sort((a, b) => a.order - b.order);
  return { attributes, roles };
}

export function permissionsFor(x: Attribute | Role, id: string) {
  return "defaults" in x
    ? operations.filter((op) => grants(x, id, op))
    : operations.filter((op) => x.grants[id]?.includes(roleCode(op)));
}

export function assignPermissions(
  m: Model,
  o: Obj,
  group: Group,
  name: string,
  permissions: readonly Operation[],
  existingId?: string,
): Model {
  const t = m.tables!;
  const match = (x: { name: string }) =>
    x.name.trim().toLowerCase() === name.trim().toLowerCase();
  const old = t[group].find((x) =>
    existingId ? x.id === existingId : match(x),
  );
  const id = old?.id ?? uid();
  const color =
    presets[group].find(match)?.color ??
    colors[t[group].length % colors.length];
  const entry = { id, name: name.trim(), color };
  let tables: Tables;
  if (group === "attributes") {
    const original: Attribute = t.attributes.find((x) => x.id === id) ?? {
      ...entry,
      defaults: [],
      overrides: {},
    };
    const next = operations.reduce(
      (a, op) => setGrant(a, o.id, op, permissions.includes(op)),
      original,
    );
    tables = {
      ...t,
      attributes: old
        ? t.attributes.map((a) => (a.id === id ? next : a))
        : [...t.attributes, next],
    };
  } else {
    const original: Role = t.roles.find((x) => x.id === id) ?? {
      ...entry,
      order: t.roles.length,
      grants: {},
    };
    const value = operations
      .filter((op) => permissions.includes(op))
      .map(roleCode)
      .join("");
    const next = { ...original, grants: { ...original.grants, [o.id]: value } };
    tables = {
      ...t,
      roles: old
        ? t.roles.map((r) => (r.id === id ? next : r))
        : [...t.roles, next],
    };
  }
  return {
    ...m,
    tables,
    objects: m.objects.map((x) => (x.id === o.id ? include(o, group, id) : x)),
  };
}

function roleAllows(
  o: Obj,
  role: Role,
  op?: Operation,
  item?: Item,
  view = false,
) {
  if (view) return role.grants[o.id]?.includes("R");
  const override = item?.actionOverrides?.roles?.[role.id];
  if (op && override !== undefined) return override;
  if (item?.roles?.length) return item.roles.includes(role.id);
  return op && role.grants[o.id]?.includes(roleCode(op));
}

// A role and record attributes contribute independently only in Both mode.
export function sources(
  o: Obj,
  role: Role | undefined,
  held: Attribute[],
  permission: Operation | Item,
  view = false,
) {
  if (!qualifies(o, role)) return [];
  const item = typeof permission === "string" ? undefined : permission;
  const op = operations.find((k) => k === (item ? item.kind : permission));
  const result: (Role | Attribute)[] = held.filter((a) => {
    if (!enabled(o, "attributes", a.id)) return false;
    if (view)
      return (
        grants(a, o.id, "Read") && (item?.attributes?.includes(a.id) ?? true)
      );
    return op
      ? (item?.actionOverrides?.attributes?.[a.id] ?? grants(a, o.id, op))
      : item?.attributes?.includes(a.id);
  });
  if (
    role &&
    enabled(o, "roles", role.id) &&
    roleAllows(o, role, op, item, view)
  )
    result.push(role);
  return result;
}

export const canRead = (o: Obj, role?: Role, a?: Attribute) =>
  (!role && !a) || sources(o, role, a ? [a] : [], "Read").length > 0;

// Cards, the Actions table and the matrix all edit the same effective grants.
export function actionAccess(t: Tables, o: Obj, action: Item) {
  const { attributes, roles } = principals(t, o);
  const choices = [...attributes, ...roles];
  const operation = operations.find((op) => op === action.kind);
  const allowed = (item: Item) => [
    ...sources({ ...o, accessBy: "Attributes" }, undefined, attributes, item),
    ...roles.filter((role) => roleAllows(o, role, operation, item)),
  ];
  const selected = allowed(action).map((x) => x.id);
  const groupOf = (id: string): Group =>
    roles.some((x) => x.id === id) ? "roles" : "attributes";
  const changed = (id: string) => {
    const group = groupOf(id);
    return (
      !!operation &&
      ((group === "roles" && !!action.roles?.length) ||
        Object.hasOwn(action.actionOverrides?.[group] ?? {}, id))
    );
  };
  function toggle(id: string, key = groupOf(id)) {
    const on = !selected.includes(id);
    const current = action[key] ?? [];
    if (!operation)
      return {
        ...action,
        [key]: on ? [...current, id] : current.filter((other) => other !== id),
      };
    const next = { ...action.actionOverrides?.[key] };
    const inherited = allowed({ ...action, actionOverrides: undefined });
    if (inherited.some((x) => x.id === id) === on) delete next[id];
    else next[id] = on;
    return {
      ...action,
      actionOverrides: { ...action.actionOverrides, [key]: next },
    };
  }
  function reset() {
    const next = { ...action.actionOverrides };
    for (const x of choices) {
      const key = groupOf(x.id);
      if (next[key]) {
        next[key] = { ...next[key] };
        delete next[key]![x.id];
      }
    }
    return {
      ...action,
      ...(roles.length && { roles: undefined }),
      actionOverrides: next,
    };
  }
  return { choices, selected, operation, changed, toggle, reset };
}

// A default row represents its operation, even after a rename. Keep the
// underlying grant separate when the action has an explicit exception.
export function actionColumns(t: Tables, o: Obj) {
  const columns = t.actions
    .filter((a) => a.object === o.id)
    .map((action) => ({ action, access: actionAccess(t, o, action) }));
  const shared = new Set<string>();
  const defaults = operations.flatMap((op) => {
    const column = columns.find(({ action }) => action.defaultAction === op);
    if (!column) return [];
    const { action, access } = column;
    const override = access.choices.some((x) => access.changed(x.id));
    if (!override) shared.add(action.id);
    return [{ op, name: override ? op : action.name }];
  });
  const additional = columns.filter(({ action }) => !shared.has(action.id));
  return { columns, defaults, additional };
}
