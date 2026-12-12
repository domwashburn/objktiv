import type { Obj } from "./model";
import type { Item, Role } from "./modeling";

export const crud = ["Create", "Read", "Update", "Delete"] as const;
export const operations = [...crud, "Comment"] as const;
export type Operation = (typeof operations)[number];
export type Attribute = {
  id: string;
  name: string;
  color: string;
  defaults: Operation[];
  overrides: Record<string, Partial<Record<Operation, boolean>>>;
};

export function starterAttributes(): Attribute[] {
  const preset = (
    name: string,
    color: string,
    ...defaults: Operation[]
  ): Attribute => ({
    id: crypto.randomUUID(),
    name,
    color,
    defaults,
    overrides: {},
  });
  return [
    preset("Owner", "#6b35ff", ...operations),
    preset("Creator", "#eb299e", "Read", "Update", "Comment"),
    preset("Contributor", "#008e81", "Create", "Read", "Update", "Comment"),
    preset("Viewer", "#088fd1", "Read"),
    preset("Commenter", "#e57317", "Read", "Comment"),
  ];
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

// Every object has exactly one authority. Never fall back to role grants on
// an attribute-controlled record, including when no attributes are held.
export function sources(
  o: Obj,
  role: Role | undefined,
  held: Attribute[],
  permission: Operation | Item,
  view = false,
) {
  const item = typeof permission === "string" ? undefined : permission;
  const op = operations.find((k) => k === (item ? item.kind : permission));
  if (o.accessBy === "Attributes") {
    return held.filter((a) => {
      if (view)
        return (
          grants(a, o.id, "Read") && (item?.attributes?.includes(a.id) ?? true)
        );
      return op ? grants(a, o.id, op) : item?.attributes?.includes(a.id);
    });
  }
  if (!role) return [];
  if (item && !view && item.roles?.length)
    return item.roles.includes(role.id) ? [role] : [];
  const key = view ? "Read" : op;
  return key && key !== "Comment" && role.grants[o.id]?.includes(key[0])
    ? [role]
    : [];
}

export const canRead = (o: Obj, role?: Role, a?: Attribute) =>
  (!role && !a) || sources(o, role, a ? [a] : [], "Read").length > 0;
