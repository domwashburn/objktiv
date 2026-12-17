import { arrange, restoreFrames, type Frame } from "./sections";
import Papa from "papaparse";
import csv from "./example.csv?raw";
import {
  PanelsTopLeft,
  Users,
  Folder,
  Link2,
  History,
  ShieldCheck,
  Download,
  Store,
  Package,
  ShoppingBag,
  UserRound,
  Layers,
  CreditCard,
  MapPin,
  Box,
  Tag,
  FileText,
  Truck,
  Calendar,
  Heart,
  Building,
  MessageCircle,
  Ticket,
} from "lucide-react";
export const icons = {
  PanelsTopLeft,
  Users,
  Folder,
  Link2,
  History,
  ShieldCheck,
  Download,
  Store,
  Package,
  ShoppingBag,
  UserRound,
  Layers,
  CreditCard,
  MapPin,
  Box,
  Tag,
  FileText,
  Truck,
  Calendar,
  Heart,
  Building,
  MessageCircle,
  Ticket,
};
export const colors = [
  "#6b35ff",
  "#088fd1",
  "#eb299e",
  "#00a995",
  "#e57317",
  "#68718a",
  "#2e5af5",
];
import { maxAttributeLevels } from "./modelSchema";
export { maxAttributeLevels };
export type Field = {
  id: string;
  name: string;
  preset?: "metadata" | "state";
  children?: Field[];
  allowedValues?: string[];
};
// The same id on different cards represents one shared related object.
export type LocalObject = { id: string; name: string; definition?: string };
export type Obj = {
  fields?: Field[];
  localObjects?: LocalObject[];
  id: string;
  name: string;
  plural?: string;
  aliases?: string;
  notes?: string;
  color?: string;
  definition: string;
  actions: string;
  views: string;
  access: string;
  accessBy?: "Roles" | "Attributes" | "Both" | "All roles" | "Selected roles";
  // Adding a second source from a card opts in only the selected entries.
  scopes?: Partial<Record<"roles" | "attributes" | "eligible", string[]>>;
  section: string;
  icon: string;
  x: number;
  y: number;
  image?: string;
  url?: string;
  collapsed?: boolean;
  openSections?: Partial<
    Record<
      "fields" | "related" | "actions" | "views" | "attributes" | "roles",
      boolean
    >
  >;
};
export type Link = {
  localName?: string;
  relationshipNotes?: string;
  id: string;
  source: string;
  target: string;
  label: string;
  fromCard?: string;
  toCard?: string;
  dashed?: boolean;
  color?: string;
  direction?: string;
};
export type Model = {
  tables?: import("./modeling").Tables;
  title: string;
  sections: string[];
  frames: Frame[];
  sequence?: number;
  objects: Obj[];
  links: Link[];
};
export const uid = () => crypto.randomUUID();
export function starterFields(existing: Field[] = []): Field[] {
  const result = [...existing];
  for (const preset of ["metadata", "state"] as const) {
    if (
      result.some(
        (f) => f.preset === preset || f.name.trim().toLowerCase() === preset,
      )
    )
      continue;
    const group: Field = {
      id: uid(),
      preset,
      name: preset === "metadata" ? "Metadata" : "State",
    };
    fillDefaults(group, false);
    result.push(group);
  }
  return result;
}
const statusValues = ["Draft", "Published", "Archived"];
export function uniqueValues(values: string[]) {
  const seen = new Set<string>();
  return values
    .map((v) => v.trim())
    .filter((v) => {
      if (!v || seen.has(v.toLowerCase())) return false;
      seen.add(v.toLowerCase());
      return true;
    });
}

export function fillDefaults(group: Field, values = true) {
  let changed = false;
  function ensure(name: string): Field {
    const rows = (group.children ??= []);
    const existing = rows.find(
      (x) => x.name.trim().toLowerCase() === name.toLowerCase(),
    );
    if (existing) return existing;
    const row = { id: uid(), name };
    rows.push(row);
    changed = true;
    return row;
  }
  if (group.preset === "metadata") {
    for (const name of [
      "Date created",
      "Created by",
      "Last edited",
      "Last edited by",
    ])
      ensure(name);
  } else if (group.preset === "state") {
    const status = ensure("Status");
    if (values && !status.children?.length) {
      const current = status.allowedValues ?? [];
      const next = uniqueValues([...current, ...statusValues]);
      if (next.length !== current.length) {
        status.allowedValues = next;
        changed = true;
      }
    }
  }
  return changed;
}

// Only the old State preset generated choices as children. Leave similarly
// named user-defined groups and any nested field definitions alone.
function migrateStatus(field: Field): Field {
  const entries = field.children;
  if (
    key(field) !== "status" ||
    !entries?.length ||
    entries.some((x) => x.children?.length || x.allowedValues?.length) ||
    !entries.every((x) => statusValues.includes(x.name))
  )
    return field;
  const { children, ...rest } = field;
  return {
    ...rest,
    allowedValues: uniqueValues([
      ...(field.allowedValues ?? []),
      ...entries.map((x) => x.name),
    ]),
  };
}

// Older models and CSV files allowed arbitrary nesting. Keep every name and
// id in reading order, hoisting only entries below the supported depth.
function limitFields(rows: Field[], level = 1): Field[] {
  return rows.flatMap((row) => {
    if (!row.children?.length) return [row];
    const { children, ...field } = row;
    const next = limitFields(
      row.preset === "state" ? children.map(migrateStatus) : children,
      level + 1,
    );
    return level >= maxAttributeLevels
      ? [field, ...next]
      : [{ ...field, children: next }];
  });
}
export const split = (v: string) =>
  v
    .split(/[,\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
export const key = (o: Pick<Obj, "name" | "id">) =>
  o.name.trim().toLowerCase() || o.id;
export const example: Model = {
  title: "File management",
  sections: ["Workspace", "Content", "Sharing", "People", "Activity"],
  frames: [],
  objects: [],
  links: [],
};
for (const { parent, label, x, y, ...o } of Papa.parse<any>(csv, {
  header: true,
  skipEmptyLines: true,
}).data) {
  o.views = o.views.replaceAll(", ", "\n");
  example.objects.push({
    ...o,
    fields: starterFields(),
    x: +x,
    y: +y,
  });
  if (parent)
    example.links.push({ id: "l" + o.id, source: parent, target: o.id, label });
}
export function download(m: Model) {
  const rows = [
    {
      kind: "model",
      name: m.title,
      tables: JSON.stringify(m.tables),
      sections: JSON.stringify(m.sections),
      frames: JSON.stringify(m.frames),
      sequence: m.sequence ?? 0,
    },
    ...m.objects.map((o) => ({
      ...o,
      scopes: JSON.stringify(o.scopes),
      fields: JSON.stringify(o.fields),
      localObjects: JSON.stringify(o.localObjects),
      kind: "object",
    })),
    ...m.links.map((l) => ({ ...l, kind: "link" })),
  ];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(
      [
        Papa.unparse(rows, {
          columns: [...new Set(rows.flatMap(Object.keys))],
        }),
      ],
      { type: "text/csv" },
    ),
  );
  a.download = m.title + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export function readCSV(s: string): Model {
  const { data, errors } = Papa.parse<any>(s, {
    header: true,
    skipEmptyLines: true,
  });
  if (errors.length || !data.length) throw Error();
  const meta = data.find((r) => r.kind === "model");
  const objects = data
    .filter((r) => !r.kind || r.kind === "object")
    .map((r, i) => ({
      id: r.id || uid(),
      name: r.name,
      plural: r.plural,
      aliases: r.aliases,
      notes: r.notes,
      color: r.color,
      definition: r.definition || "",
      actions: r.actions || "",
      views: r.views || "",
      access: r.access || "",
      accessBy: (["Both", "Attributes", "All roles", "Selected roles"].includes(
        r.accessBy,
      )
        ? r.accessBy
        : "Roles") as Obj["accessBy"],
      fields: r.fields ? parseEntries(r.fields, true) : undefined,
      localObjects: r.localObjects
        ? parseEntries(r.localObjects, false)
        : undefined,
      scopes: r.scopes ? JSON.parse(r.scopes) : undefined,
      section: r.section || "",
      icon: r.icon || "Box",
      x: +r.x || 0,
      y: +r.y || (!r.y ? 270 * i : 0),
      collapsed: r.collapsed === "true",
      image: r.image?.startsWith("data:image/") ? r.image : "",
      url: r.url || "",
    }));
  const links = data
    .filter((r) => r.kind === "link")
    .map((r) => ({
      id: r.id || uid(),
      source: r.source,
      fromCard: r.fromCard,
      toCard: r.toCard,
      target: r.target,
      label: r.label || "",
      localName: r.localName || undefined,
      relationshipNotes: r.relationshipNotes || undefined,
      color: r.color,
      direction: r.direction,
      dashed: r.dashed === "true",
    }));
  const sections = meta
    ? JSON.parse(meta.sections)
    : [...new Set(objects.map((o) => o.section).filter(Boolean))];
  if (
    !Array.isArray(sections) ||
    sections.some((s) => typeof s !== "string") ||
    (!objects.length && !meta) ||
    objects.some((o) => !o.name || !isFinite(o.x + o.y)) ||
    new Set(objects.map((o) => o.id)).size !== objects.length ||
    links.some(
      (l) =>
        ![l.source, l.target].every((id) => objects.some((o) => o.id === id)),
    )
  )
    throw Error();
  return restoreFrames({
    tables: meta?.tables ? JSON.parse(meta.tables) : undefined,
    title: meta?.name || "Imported model",
    objects,
    links,
    sections,
    sequence: Number.isSafeInteger(+meta?.sequence) ? +meta.sequence : 0,
    frames: meta?.frames ? JSON.parse(meta.frames) : [],
  });
}
export function layout(m: Model) {
  const levels = new Map<string, number>();
  const waiting = new Set(m.objects.map((o) => o.id));
  while (waiting.size) {
    const ready = [...waiting].filter(
      (id) => !m.links.some((l) => l.target === id && waiting.has(l.source)),
    );
    for (const id of ready.length ? ready : [[...waiting][0]]) {
      levels.set(
        id,
        Math.max(
          0,
          ...m.links
            .filter((l) => l.target === id)
            .map((l) => (levels.get(l.source) ?? -1) + 1),
        ),
      );
      waiting.delete(id);
    }
  }
  if (m.sections.length) return arrange(m, levels);
  return {
    ...m,
    objects: m.objects.map((o) => {
      const row = m.objects.filter(
        (a) => levels.get(a.id) === levels.get(o.id),
      );
      return {
        ...o,
        x: 380 * (row.indexOf(o) - (row.length - 1) / 2),
        y: 270 * levels.get(o.id)!,
      };
    }),
  };
}
example.links.push(
  { id: "11", source: "3", target: "5", label: "", dashed: true },
  { id: "12", source: "7", target: "8", label: "writes", dashed: true },
);

const originalPositions = example.objects;
export function initialize(m: Model) {
  m = {
    ...m,
    objects: m.objects.map((o) =>
      o.fields ? { ...o, fields: limitFields(o.fields) } : o,
    ),
  };
  const original =
    !m.frames &&
    m.objects.length === originalPositions.length &&
    m.objects.every((o) =>
      originalPositions.some(
        (t) =>
          t.id === o.id &&
          t.section === o.section &&
          o.x === t.x &&
          o.y === t.y,
      ),
    );
  return original ? layout(m) : restoreFrames(m);
}
Object.assign(example, layout(example));

function parseEntries(json: string, nested: boolean) {
  const entries: (Field & LocalObject)[] = JSON.parse(json);
  const ids = new Set<string>();
  function validate(rows: unknown) {
    if (!Array.isArray(rows)) throw Error("Invalid object details");
    for (const row of rows) {
      if (
        !row ||
        typeof row.id !== "string" ||
        !row.id ||
        ids.has(row.id) ||
        typeof row.name !== "string" ||
        !row.name.trim() ||
        (row.definition !== undefined && typeof row.definition !== "string")
      )
        throw Error("Invalid entry");
      ids.add(row.id);
      if (
        row.preset !== undefined &&
        !["metadata", "state"].includes(row.preset)
      )
        throw Error("Invalid starter group");
      if (nested && row.children !== undefined) validate(row.children);
      if (
        nested &&
        row.allowedValues !== undefined &&
        (!Array.isArray(row.allowedValues) ||
          row.allowedValues.some(
            (v: unknown) => typeof v !== "string" || !v.trim(),
          ))
      )
        throw Error("Invalid allowed values");
    }
  }
  validate(entries);
  return entries;
}
