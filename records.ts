import { starterFields, uid, type Field, type Model, type Obj } from "./model";
import { operations } from "./access";
import { place, sectionAt } from "./sections";

export type Drop = {
  position: { x: number; y: number };
  id?: string;
  reverse?: boolean;
};

export type RecordRequest =
  | { kind: "edit"; id: string; order: string[] }
  | { kind: "create"; section: string; drop?: Drop; copy?: Obj };

function copyFields(rows: Field[]): Field[] {
  return rows.map((row) => ({
    ...row,
    id: uid(),
    children: row.children && copyFields(row.children),
  }));
}

export function draftObject(
  m: Model,
  section: string,
  drop?: Drop,
  copy?: Obj,
): Obj {
  const x = drop ? drop.position.x - 142 : 380;
  const y = drop
    ? drop.position.y
    : m.objects.length
      ? Math.max(...m.objects.map((o) => o.y)) + 270
      : 0;
  return {
    name: "",
    section: drop ? sectionAt(m.frames, x + 142, y + 95) : section,
    definition: "",
    actions: operations.join(", "),
    views: "",
    access: "Members",
    accessBy: m.tables!.roles.length ? "Roles" : "Attributes",
    icon: "Box",
    x,
    y,
    ...copy,
    fields: copy ? copy.fields && copyFields(copy.fields) : starterFields(),
    localObjects: copy?.localObjects?.slice(),
    id: uid(),
  };
}

export function draftRecord(m: Model, request: RecordRequest) {
  if (request.kind === "edit") return { model: m, id: request.id };
  const { drop, section, copy } = request;
  const o = draftObject(m, section, drop, copy);
  const links = drop?.id
    ? [
        ...m.links,
        {
          id: uid(),
          label: "",
          source: drop.reverse ? o.id : drop.id,
          target: drop.reverse ? drop.id : o.id,
        },
      ]
    : m.links;
  return { model: { ...m, objects: [...m.objects, o], links }, id: o.id };
}

// Reposition once at commit so changing sections in a draft never resizes live frames.
export function commitRecords(
  before: Model,
  next: Model,
  initial: Obj | undefined,
  request: RecordRequest,
) {
  const previous = new Map(before.objects.map((o) => [o.id, o]));
  let result = next;
  for (const o of next.objects) {
    const old = previous.get(o.id);
    if (old === o) continue;
    const keepPosition =
      request.kind === "create" &&
      initial?.id === o.id &&
      initial.section === o.section &&
      (request.drop || (request.copy && request.copy.name === o.name));
    if (old?.section !== o.section && !keepPosition)
      result = place(result, o.id, o.section);
  }
  return result;
}

export function nextNumber(m: Model) {
  let sequence = m.sequence ?? 0;
  for (const o of m.objects) {
    const suffix = /^New object (\d+)$/i.exec(o.name);
    if (suffix && Number.isSafeInteger(+suffix[1]))
      sequence = Math.max(sequence, +suffix[1]);
  }
  return sequence + 1;
}
