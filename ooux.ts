import * as v from "valibot";
import { operations } from "./access";
import { stages } from "./agentModel";
import { days, events, frequencies } from "./triggers";
import { maxAttributeLevels, type Model, type Field } from "./model";
import { minWidth, minHeight } from "./sections";
import { prepare } from "./projects";

// Keep the file schema independent of the database version. Explicit fields
// ensure a download never includes browser/session data or collaboration ACLs.
const text = v.string();
const id = v.pipe(text, v.nonEmpty());
const optionalText = v.optional(text);
const number = v.pipe(v.number(), v.finite());
const ids = v.array(id);
const optionalIds = v.optional(ids);
const flags = v.record(id, v.boolean());
const values = v.record(id, text);
const image = v.optional(
  v.pipe(
    text,
    v.check((s) => !s || /^data:image\/[a-z0-9.+-]+(?:;[^,]*)?,/i.test(s)),
  ),
);
const named = { id, name: text };
const position = { x: number, y: number };
const order = { roles: optionalIds, attributes: optionalIds };

function unique(rows: { id: string }[]) {
  return new Set(rows.map((row) => row.id)).size === rows.length;
}
function fields(level = 1): v.GenericSchema<Field[]> {
  return v.array(
    v.object({
      ...named,
      preset: v.optional(v.picklist(["metadata", "state"])),
      children: v.optional(
        level < maxAttributeLevels
          ? fields(level + 1)
          : v.pipe(v.array(v.never()), v.empty()),
      ),
      allowedValues: v.optional(v.array(text)),
    }),
  );
}
function distinctFields(rows: Field[]) {
  const all = (list: Field[]): Field[] =>
    list.flatMap((f) => [f, ...all(f.children ?? [])]);
  return unique(all(rows));
}
const object = v.object({
  ...named,
  ...position,
  section: text,
  icon: text,
  definition: text,
  actions: text,
  views: text,
  access: text,
  fields: v.optional(v.pipe(fields(), v.check(distinctFields))),
  localObjects: v.optional(
    v.pipe(
      v.array(v.object({ ...named, definition: optionalText })),
      v.check((rows) => unique(rows)),
    ),
  ),
  plural: optionalText,
  aliases: optionalText,
  notes: optionalText,
  color: optionalText,
  accessBy: v.optional(
    v.picklist(["Roles", "Attributes", "Both", "All roles", "Selected roles"]),
  ),
  scopes: v.optional(v.object({ ...order, eligible: optionalIds })),
  image,
  url: optionalText,
  collapsed: v.optional(v.boolean()),
});
const link = v.object({
  id,
  source: id,
  target: id,
  label: text,
  fromCard: optionalText,
  toCard: optionalText,
  dashed: v.optional(v.boolean()),
  color: optionalText,
  direction: optionalText,
  localName: optionalText,
  relationshipNotes: optionalText,
});
const item = v.object({
  ...named,
  object: id,
  kind: text,
  defaultAction: v.optional(v.picklist(operations)),
  description: optionalText,
  ...order,
  order: v.optional(number),
  prototypeUrl: optionalText,
  image,
  actionOverrides: v.optional(
    v.object({ roles: v.optional(flags), attributes: v.optional(flags) }),
  ),
});
const scope = v.variant("kind", [
  v.object({ kind: v.literal("system") }),
  v.object({ kind: v.literal("section"), section: text }),
  v.object({ kind: v.literal("object"), object: text }),
  v.object({
    kind: v.literal("instance"),
    object: text,
    source: v.picklist(["current", "trigger", "user", "fixed"]),
    recordId: text,
    related: ids,
  }),
]);
const trigger = { id, detail: text };
const triggers = v.array(
  v.variant("kind", [
    v.object({ ...trigger, kind: v.picklist(["chat", "custom"]) }),
    v.object({ ...trigger, kind: v.literal("workflow"), workflow: text }),
    v.object({
      ...trigger,
      kind: v.literal("observe"),
      object: text,
      event: v.picklist(events),
    }),
    v.object({
      ...trigger,
      kind: v.literal("schedule"),
      frequency: v.picklist(frequencies),
      day: v.picklist(days),
      time: text,
      zone: text,
    }),
  ]),
);
const agent = v.object({
  ...named,
  stage: v.picklist(stages),
  purpose: text,
  scope,
  triggers,
  instructions: text,
  guardrails: text,
  users: v.picklist(["none", "any", "roles"]),
  callers: ids,
  agentCallers: v.picklist(["none", "any", "parent", "selected"]),
  invokers: ids,
  approver: text,
  limitToModel: v.boolean(),
  role: text,
  actingFor: v.picklist(["agent", "caller", "person"]),
  person: text,
  personRole: text,
  parent: text,
  contacts: ids,
  access: v.array(
    v.object({
      object: id,
      scope: text,
      attributes: ids,
      actions: v.record(id, v.picklist(["allow", "approval"])),
      views: ids,
    }),
  ),
});
const ordered = { ...named, color: text, order: number };
const tables = v.object({
  defaultsSeeded: v.literal(true),
  agents: v.array(agent),
  attributes: v.array(
    v.object({
      ...named,
      color: text,
      defaults: v.array(v.picklist(operations)),
      overrides: v.record(id, flags),
    }),
  ),
  cardOrder: v.optional(v.record(id, v.object(order))),
  actions: v.array(item),
  views: v.array(item),
  roles: v.array(v.object({ ...ordered, grants: values })),
  sections: v.array(v.object({ ...ordered, description: optionalText })),
  columns: v.array(v.object({ ...named, tab: text, values })),
});
const schema = v.object({
  title: text,
  sections: v.array(text),
  objects: v.array(object),
  links: v.array(link),
  sequence: v.optional(v.pipe(number, v.safeInteger())),
  frames: v.array(
    v.object({
      name: text,
      ...position,
      width: v.pipe(number, v.minValue(minWidth)),
      height: v.pipe(number, v.minValue(minHeight)),
    }),
  ),
  tables,
});
const fileSchema = v.strictObject({
  format: v.literal("ooux"),
  version: v.literal(1),
  projectId: v.pipe(text, v.uuid()),
  exportedAt: v.pipe(
    text,
    v.isoTimestamp(),
    v.check((value) => Number.isFinite(Date.parse(value))),
  ),
  model: schema,
});

export type Snapshot = v.InferOutput<typeof fileSchema>;
export class InvalidSnapshot extends Error {}

function validate(value: unknown): Snapshot {
  const parsed = v.safeParse(fileSchema, value, { abortEarly: true });
  if (!parsed.success)
    throw new InvalidSnapshot(
      "This file is incomplete or damaged. Choose a different .ooux file.",
    );
  const { objects, links, frames, sections, tables: t } = parsed.output.model;
  const objectIds = new Set(objects.map((o) => o.id));
  const names = new Set(sections);
  if (
    ![
      objects,
      links,
      t.agents,
      t.attributes,
      t.actions,
      t.views,
      t.sections,
      t.roles,
      t.columns,
    ].every(unique) ||
    names.size !== sections.length ||
    frames.length !== names.size ||
    new Set(frames.map((f) => f.name)).size !== names.size ||
    frames.some((f) => !names.has(f.name)) ||
    objects.some((o) => o.section && !names.has(o.section)) ||
    links.some((l) => !objectIds.has(l.source) || !objectIds.has(l.target)) ||
    [...t.actions, ...t.views].some((row) => !objectIds.has(row.object))
  )
    throw new InvalidSnapshot(
      "This file has duplicate IDs or missing references. Choose a different .ooux file.",
    );
  return parsed.output;
}

// Compare JSON structurally. Field order is immaterial, but a malformed
// dictionary (e.g. an array of grants) must not silently become an empty one.
function sameJSON(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return (
    Object.keys(right).filter((k) => right[k] !== undefined).length ===
      keys.length &&
    keys.every((k) => Object.hasOwn(right, k) && sameJSON(left[k], right[k]))
  );
}

export async function readSnapshot(file: File) {
  if (!/\.ooux$/i.test(file.name))
    throw new InvalidSnapshot("Choose an .ooux project file.");
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new InvalidSnapshot(
      "Couldn’t read this .ooux file. Try another export.",
    );
  }
  if (data?.format === "ooux" && data.version !== 1)
    throw new InvalidSnapshot(
      "This .ooux format version isn’t supported by this editor.",
    );
  const snapshot = validate(data);
  // Reject files that would lose records, grants or identifiers during setup.
  const prepared = validate({ ...snapshot, model: prepare(snapshot.model) });
  if (!sameJSON(data.model, prepared.model))
    throw new InvalidSnapshot(
      "This file contains inconsistent model data. Please check the original export.",
    );
  return prepared;
}

export function exportSnapshot(
  projectId: string,
  model: Model,
  versionName?: string,
) {
  const file = validate({
    format: "ooux",
    version: 1,
    exportedAt: new Date().toISOString(),
    projectId,
    model: prepare(model),
  });
  const title = [model.title, versionName].filter(Boolean).join(" – ");
  const a = document.createElement("a");
  a.download =
    (title
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, "-")
      .trim()
      .slice(0, 140) || "Untitled") + ".ooux";
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(file)], { type: "application/json" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
