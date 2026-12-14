import { colors, split, uid, type Model, type Obj } from "./model";
import { normalizeAgents, type Agent } from "./agentModel";
import {
  operations,
  starterAttributes,
  type Attribute,
  type Operation,
} from "./access";
export type Item = {
  id: string;
  object: string;
  name: string;
  kind: string;
  // A default keeps its permission kind when its display name changes.
  defaultAction?: Operation;
  description?: string;
  roles?: string[];
  attributes?: string[];
  // Standard actions inherit the object's permission except for these cells.
  actionOverrides?: Partial<
    Record<"roles" | "attributes", Record<string, boolean>>
  >;
  order?: number;
  prototypeUrl?: string;
  image?: string;
};
export type Role = {
  id: string;
  name: string;
  color: string;
  order: number;
  grants: Record<string, string>;
};
export type SectionInfo = {
  id: string;
  name: string;
  color: string;
  order: number;
  description?: string;
};
export type Tables = {
  agents: Agent[];
  attributes: Attribute[];
  // Older models only stored the named actions. Seed the missing rows once.
  defaultsSeeded?: boolean;
  // Each card can order its attributes and roles independently.
  cardOrder?: Record<string, Partial<Record<"roles" | "attributes", string[]>>>;
  actions: Item[];
  views: Item[];
  roles: Role[];
  sections: SectionInfo[];
  columns: {
    id: string;
    tab: string;
    name: string;
    values: Record<string, string>;
  }[];
};
export function item(
  object: string,
  name: string,
  action: boolean,
  order: number,
): Item {
  const kind = action
    ? (operationNamed(name) ??
      (/^(upload|post)$/i.test(name)
        ? "Create"
        : /^(view|preview)$/i.test(name)
          ? "Read"
          : /^(edit|rename|change)$/i.test(name)
            ? "Update"
            : /^remove$/i.test(name)
              ? "Delete"
              : "Custom"))
    : /list/i.test(name)
      ? "List item"
      : /detail/i.test(name)
        ? "Detail"
        : /grid/i.test(name)
          ? "Grid"
          : "Custom";
  return { id: uid(), object, name, kind, order };
}

function operationNamed(name: string) {
  return operations.find(
    (op) => op.toLowerCase() === name.trim().toLowerCase(),
  );
}

function defaultFor(action: Item) {
  if (action.defaultAction === action.kind) return action.defaultAction;
  const op = operationNamed(action.name);
  return op === action.kind ? op : undefined;
}

export function seedDefaults(o: Obj) {
  const names = split(o.actions);
  const present = new Set(names.map(operationNamed));
  const missing = operations.filter((op) => !present.has(op));
  return missing.length
    ? { ...o, actions: [...names, ...missing].join(", ") }
    : o;
}
// Match unchanged names first so insertion and reordering keep the right metadata.
export function reconcile(objects: Obj[], rows: Item[], field: "actions" | "views") {
  let order = rows.reduce((n, r) => Math.max(n, r.order ?? 0), 0);
  const grouped = new Map<string, Item[]>();
  for (const r of rows) {
    if (!grouped.has(r.object)) grouped.set(r.object, []);
    grouped.get(r.object)!.push(r);
  }
  return objects.flatMap((o) => {
    const old = grouped.get(o.id) ?? [],
      names = split(o[field]);
    const matches = names.map((name) => {
      const i = old.findIndex((r) => r.name === name);
      return i < 0 ? undefined : old.splice(i, 1)[0];
    });
    return names.map((name, i) => {
      const row = matches[i] ?? old.shift();
      return row
        ? row.name === name
          ? row
          : { ...row, name }
        : item(o.id, name, field === "actions", ++order);
    });
  });
}
export function normalize(m: Model): Model {
  const t = m.tables;
  const objects = t?.defaultsSeeded ? m.objects : m.objects.map(seedDefaults);
  const roles =
    t?.roles ??
    Array.from(
      new Set(m.objects.map((o) => o.access.trim()).filter(Boolean)),
    ).map((name, order) => ({
      id: uid(),
      name,
      color: colors[order % colors.length],
      order,
      grants: Object.fromEntries(
        m.objects
          .filter((o) => o.access.trim() === name || o.access === "Anyone")
          .map((o) => [o.id, "R"]),
      ),
    }));
  const sections = m.sections.map(
    (name, index) =>
      t?.sections.find((s) => s.name === name) ?? {
        id: uid(),
        name,
        color: colors[index % colors.length],
        order: index,
      },
  );
  const actions = reconcile(objects, t?.actions ?? [], "actions"),
    views = reconcile(m.objects, t?.views ?? [], "views");
  const ids = new Set(
    [...m.objects, ...m.links, ...roles, ...sections, ...actions, ...views].map(
      (r) => r.id,
    ),
  );
  const clean = (values: Record<string, string>) =>
    Object.fromEntries(Object.entries(values).filter(([id]) => ids.has(id)));
  const objectIds = new Set(m.objects.map((o) => o.id));
  const roleIds = new Set(roles.map((r) => r.id));
  const attributes = (t?.attributes ?? starterAttributes())
    .filter((a) => Array.isArray(a.defaults))
    .map((a) => ({
      ...a,
      overrides: Object.fromEntries(
        Object.entries(a.overrides ?? {}).filter(([id]) => objectIds.has(id)),
      ),
    }));
  const attributeIds = new Set(attributes.map((a) => a.id));
  function keepOverrides(
    overrides: Record<string, boolean> | undefined,
    ids: Set<string>,
  ) {
    if (!overrides) return;
    return Object.fromEntries(
      Object.entries(overrides).filter(([id]) => ids.has(id)),
    );
  }
  return {
    ...m,
    objects: objects.map((o) => {
      if (!o.scopes) return o;
      const scopes = { ...o.scopes };
      for (const group of ["roles", "attributes", "eligible"] as const) {
        const valid = group === "attributes" ? attributeIds : roleIds;
        if (scopes[group])
          scopes[group] = scopes[group].filter((id) => valid.has(id));
      }
      return { ...o, scopes };
    }),
    tables: {
      defaultsSeeded: true,
      agents: normalizeAgents(t?.agents, {
        objects: objectIds,
        roles: roleIds,
        attributes: attributeIds,
        actions,
        views,
        sections,
        links: m.links,
      }),
      attributes,
      cardOrder:
        t?.cardOrder &&
        Object.fromEntries(
          Object.entries(t.cardOrder).filter(([id]) => objectIds.has(id)),
        ),
      roles: roles.map((r) => ({ ...r, grants: clean(r.grants) })),
      sections,
      actions: actions.map((a) => ({
        ...a,
        defaultAction: defaultFor(a),
        roles: a.roles?.filter((id) => roleIds.has(id)),
        attributes: a.attributes?.filter((id) => attributeIds.has(id)),
        actionOverrides: a.actionOverrides && {
          roles: keepOverrides(a.actionOverrides.roles, roleIds),
          attributes: keepOverrides(a.actionOverrides.attributes, attributeIds),
        },
      })),
      views: views.map((v) => ({
        ...v,
        attributes: v.attributes?.filter((id) => attributeIds.has(id)),
      })),
      columns: (t?.columns ?? []).map((col) => ({
        ...col,
        values: clean(col.values),
      })),
    },
  };
}
export function withItems(
  m: Model,
  field: "actions" | "views",
  rows: Item[],
): Model {
  return {
    ...m,
    tables: { ...m.tables!, [field]: rows },
    objects: m.objects.map((o) => {
      const names = rows.filter((r) => r.object === o.id).map((r) => r.name);
      return JSON.stringify(split(o[field])) === JSON.stringify(names)
        ? o
        : { ...o, [field]: names.join(field === "actions" ? ", " : "\n") };
    }),
  };
}
