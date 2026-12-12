import { colors, split, uid, type Model, type Obj } from "./model";
import { starterAttributes, type Attribute } from "./access";
export type Item = {
  id: string;
  object: string;
  name: string;
  kind: string;
  description?: string;
  roles?: string[];
  attributes?: string[];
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
  attributes: Attribute[];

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
    ? /^comment$/i.test(name)
      ? "Comment"
      : /^(create|upload|post)$/i.test(name)
        ? "Create"
        : /^(view|preview|read)$/i.test(name)
          ? "Read"
          : /^(edit|rename|change)$/i.test(name)
            ? "Update"
            : /^(delete|remove)$/i.test(name)
              ? "Delete"
              : "Custom"
    : /list/i.test(name)
      ? "List item"
      : /detail/i.test(name)
        ? "Detail"
        : /grid/i.test(name)
          ? "Grid"
          : "Custom";
  return { id: uid(), object, name, kind, order };
}
// Match unchanged names first so insertion and reordering keep the right metadata.
function reconcile(objects: Obj[], rows: Item[], field: "actions" | "views") {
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
  const actions = reconcile(m.objects, t?.actions ?? [], "actions"),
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
  return {
    ...m,
    tables: {
      attributes,
      roles: roles.map((r) => ({ ...r, grants: clean(r.grants) })),
      sections,
      actions: actions.map((a) => ({
        ...a,
        roles: a.roles?.filter((id) => roleIds.has(id)),
        attributes: a.attributes?.filter((id) => attributeIds.has(id)),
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
