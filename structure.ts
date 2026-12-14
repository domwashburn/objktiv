import {
  key,
  uid,
  type Field,
  type Model,
  type Obj,
  type LocalObject,
  type Link,
} from "./model";
import { draftObject } from "./records";
import { place } from "./sections";

export function patchObject(m: Model, id: string, patch: Partial<Obj>): Model {
  return {
    ...m,
    objects: m.objects.map((x) => (x.id === id ? { ...x, ...patch } : x)),
  };
}

export function flatten(fields: Field[]): Field[] {
  return fields.flatMap((row) => [row, ...flatten(row.children ?? [])]);
}

export type Related = { entry: LocalObject; owners: Obj[] };

// Each use is stored with its owner so older projects and per-object CSV
// exports remain readable. Identity survives a rename, reload or duplication.
export function relatedObjects(m: Model): Related[] {
  const byId = new Map<string, Related>();
  for (const owner of m.objects) {
    for (const entry of owner.localObjects ?? []) {
      const related = byId.get(entry.id);
      if (related) related.owners.push(owner);
      else byId.set(entry.id, { entry, owners: [owner] });
    }
  }
  return [...byId.values()];
}

export function ownerNames(owners: Obj[]) {
  return owners.map((o) => o.name.trim() || "Untitled").join(", ");
}

export function relatedSearch(m: Model, name: string, all = relatedObjects(m)) {
  const term = name.trim().toLowerCase();
  const rank = (entry: LocalObject) => Number(key(entry) !== term);
  const cards = m.objects
    .filter((x) => key(x).includes(term))
    .sort((a, b) => rank(a) - rank(b));
  // A legacy unlinked entry can be resolved from its owner's "Link card"
  // action. Where a card already exists, suggest that card for new uses.
  const cardNames = new Set(cards.map(key));
  const shared = all
    .filter(
      ({ entry }) => key(entry).includes(term) && !cardNames.has(key(entry)),
    )
    .sort((a, b) => rank(a.entry) - rank(b.entry));
  return {
    shared,
    cards,
    exactShared: shared.filter(({ entry }) => key(entry) === term),
    exactCards: cards.filter((x) => key(x) === term),
  };
}

export function addRelated(m: Model, owner: Obj, entry: LocalObject) {
  const rows = owner.localObjects ?? [];
  if (rows.some((x) => x.id === entry.id || key(x) === key(entry))) return m;
  return patchObject(m, owner.id, { localObjects: [...rows, entry] });
}

export function updateRelated(m: Model, entry: LocalObject): Model {
  return {
    ...m,
    objects: m.objects.map((o) =>
      o.localObjects?.some((x) => x.id === entry.id)
        ? {
            ...o,
            localObjects: o.localObjects.map((x) =>
              x.id === entry.id ? entry : x,
            ),
          }
        : o,
    ),
  };
}

// Create one card and one relationship per use. Only intentional aliases
// should survive a later rename of the target card.
export function connectEntries(
  m: Model,
  origin: Obj,
  name: string,
  selected: Related[],
  {
    existing,
    draft,
    includeOrigin,
    label = "",
    reverse = false,
  }: {
    existing?: Obj;
    draft?: boolean;
    includeOrigin?: boolean;
    label?: string;
    reverse?: boolean;
  } = {},
) {
  const target = existing ?? {
    ...draftObject(m, origin.section),
    name,
    definition:
      selected.length === 1 ? (selected[0].entry.definition ?? "") : "",
  };
  const uses: { owner: Obj; entry?: LocalObject }[] = selected.flatMap(
    ({ entry, owners }) => owners.map((owner) => ({ owner, entry })),
  );
  if (
    !uses.length ||
    (includeOrigin && !uses.some(({ owner }) => owner.id === origin.id))
  )
    uses.push({ owner: origin });
  const links: Link[] = [...m.links];
  for (const { owner, entry } of uses) {
    if (owner.id === target.id) continue;
    const flipped = reverse && owner.id === origin.id;
    const localName =
      entry && key(entry) !== key(target) ? entry.name : undefined;
    const verb = owner.id === origin.id ? label.trim() : "";
    const prior =
      localName || verb
        ? -1
        : links.findIndex(
            (l) =>
              !l.localName &&
              ((l.source === owner.id && l.target === target.id) ||
                (l.source === target.id && l.target === owner.id)),
          );
    if (prior >= 0) {
      const previous = links[prior];
      if (entry?.definition && entry.definition !== previous.relationshipNotes)
        links[prior] = {
          ...previous,
          relationshipNotes: [previous.relationshipNotes, entry.definition]
            .filter(Boolean)
            .join("\n"),
        };
      continue;
    }
    links.push({
      id: uid(),
      source: flipped ? target.id : owner.id,
      target: flipped ? owner.id : target.id,
      label: verb,
      localName,
      relationshipNotes: entry?.definition,
    });
  }
  const remove = new Set(selected.map(({ entry }) => entry.id));
  const objects = m.objects.map((o) =>
    o.localObjects?.some((x) => remove.has(x.id))
      ? { ...o, localObjects: o.localObjects.filter((x) => !remove.has(x.id)) }
      : o,
  );
  if (!existing) objects.push(target);
  const next = { ...m, objects, links };
  return existing || draft ? next : place(next, target.id, target.section);
}
