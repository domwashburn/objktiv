import { normalize, seedDefaults } from "../modeling";
import { colors, starterFields, split, uid, type Model, type Obj } from "../model";

const store = [
  ["Customer", "A person who buys from the store.", "UserRound", "Invite"],
  [
    "Order",
    "A purchase placed by a customer at checkout.",
    "ShoppingBag",
    "Cancel",
  ],
  [
    "Payment",
    "A transaction that collects money for an order.",
    "CreditCard",
    "Refund",
  ],
  [
    "Shipment",
    "A package sent to the customer to fulfill an order.",
    "Truck",
    "Track",
  ],
  [
    "Line item",
    "The quantity and price of one product in an order.",
    "Tag",
    "Adjust quantity",
  ],
  ["Product", "An item the store offers for sale.", "Package", "Publish"],
];
export function parseList(text: string) {
  const raw = split(text);
  const unique = new Map<string, string>();
  for (const name of raw)
    if (!unique.has(name.toLowerCase())) unique.set(name.toLowerCase(), name);
  return { names: [...unique.values()], duplicates: raw.length - unique.size };
}
const relationships = [
  ["Customer", "places", "Order"],
  ["Order", "has", "Payment"],
  ["Order", "contains", "Line item"],
  ["Line item", "references", "Product"],
  ["Shipment", "delivers", "Line item"],
  ["Shipment", "goes to", "Customer"],
];
export const templates = [
  { title: "Brain dump", rows: [], links: [], roles: "", attributes: "" },
  {
    title: "Ecommerce",
    rows: store,
    links: relationships,
    roles: "Store manager, Support agent",
    attributes: "Buyer, Recipient",
  },
  {
    title: "Project planning",
    rows: [
      ["Project", "A goal with a set of tasks.", "Folder", "Archive"],
      ["Task", "A unit of work in a project.", "Ticket", "Complete"],
    ],
    links: [["Project", "contains", "Task"]],
    roles: "Project manager",
    attributes: "Assignee",
  },
  {
    title: "Publishing",
    rows: [
      ["Author", "A person who writes articles.", "UserRound", "Invite"],
      ["Article", "A story prepared for publication.", "FileText", "Publish"],
    ],
    links: [["Author", "writes", "Article"]],
    roles: "Publisher",
    attributes: "Reviewer",
  },
];
export function parseSections(text: string) {
  const sections = new Map<string, string>();
  const items = new Map<string, { name: string; section: string }>();
  let duplicates = 0;
  for (const line of text.split(/\r?\n/)) {
    const colon = line.indexOf(":");
    const section = colon < 0 ? "" : line.slice(0, colon).trim();
    const key = section.toLowerCase();
    for (const name of split(line.slice(colon + 1))) {
      const id = name.toLowerCase();
      if (items.has(id)) {
        duplicates++;
        continue;
      }
      if (!sections.has(key)) sections.set(key, section);
      items.set(id, { name, section: sections.get(key)! });
    }
  }
  return {
    items: [...items.values()],
    sections: [...sections.values()],
    duplicates,
  };
}
export type Entry = {
  section?: string;
  id: string;
  name: string;
  definition: string;
  icon: string;
  actions: string;
};
export type Edge = { source: string; target: string; label: string };
export function entry(
  name: string,
  definition = "",
  icon = "Box",
  actions = "",
): Entry {
  return { id: uid(), name, definition, icon, actions };
}
export function startDraft(template: (typeof templates)[number]) {
  const rows = template.rows.map(([name, definition, icon, actions]) =>
    entry(name, definition, icon, actions),
  );
  const id = (name: string) => rows.find((r) => r.name === name)!.id;
  return {
    title: rows.length ? template.title : "",
    text: "",
    rows,
    links: template.links.map(([a, label, b]) => ({
      source: id(a),
      target: id(b),
      label,
    })),
    roles: template.roles,
    attributes: template.attributes,
  };
}
export type Draft = ReturnType<typeof startDraft>;
export function starterMap(base: Model | undefined, draft: Draft): Model {
  const title = draft.title.trim();
  const templateSection = base ? title : "";
  const groups = [
    ...new Set(draft.rows.map((row) => row.section ?? templateSection)),
  ];
  const sections = groups.filter(Boolean);
  const x = base
    ? Math.max(
        0,
        ...base.frames.map((f) => f.x + f.width + 100),
        ...base.objects.map((o) => o.x + 400),
      )
    : 0;
  const across = Math.ceil(Math.sqrt(groups.length));
  let left = x,
    top = 0,
    height = 0;
  const objects: Obj[] = [];
  groups.forEach((section, i) => {
    if (i > 0 && i % across === 0) {
      left = x;
      top += height + 100;
      height = 0;
    }
    const rows = draft.rows.filter(
      (row) => (row.section ?? templateSection) === section,
    );
    const columns = Math.ceil(Math.sqrt(rows.length));
    rows.forEach((row, j) =>
      objects.push({
        ...row, fields:starterFields(),
        name: row.name.trim(),
        definition: row.definition.trim(),
        section,
        views: "",
        access: "",
        x: left + (j % columns) * 440,
        y: top + Math.floor(j / columns) * 330,
      }),
    );
    left += columns * 440 + 90;
    height = Math.max(height, Math.ceil(rows.length / columns) * 330);
  });
  const links = draft.links
    .filter((l) => l.label.trim())
    .map((l) => ({ ...l, id: uid(), label: l.label.trim() }));
  const result = normalize(
    base
      ? {
          ...base,
          sections: [...base.sections, ...sections],
          objects: [...base.objects, ...objects.map(seedDefaults)],
          links: [...base.links, ...links],
        }
      : { title, sections, frames: [], objects, links },
  );
  const tables = result.tables!;
  for (const group of ["roles", "attributes"] as const) {
    for (const name of parseList(draft[group]).names) {
      if (
        tables[group].some(
          (v) => v.name.trim().toLowerCase() === name.toLowerCase(),
        )
      )
        continue;
      const order = tables[group].length;
      const info = { name, id: uid(), color: colors[order % colors.length] };
      if (group === "roles") tables.roles.push({ ...info, order, grants: {} });
      else tables.attributes.push({ ...info, defaults: [], overrides: {} });
    }
  }
  return result;
}
