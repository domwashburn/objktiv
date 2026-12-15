import type { Model } from "./model";

// Paths select records by stable ID so unrelated inserts, deletes and moves
// never redirect an edit to the row that happened to occupy the old index.
type Key = string | [string];
export type Change = { path: Key[]; before?: unknown; value?: unknown };
export class ConcurrentEdit extends Error {}
type Row = { id: string };
type Fields = Record<string, unknown>;
const record = (x: unknown): x is Fields =>
  x != null && typeof x === "object" && !Array.isArray(x);
const rows = (xs: unknown[]): xs is Row[] =>
  xs.every((x) => record(x) && typeof x.id === "string") &&
  new Set(xs.map((x) => (x as Row).id)).size === xs.length;
function keys(a: Fields, b: Fields) {
  return new Set([...Object.keys(a), ...Object.keys(b)]);
}
// JSON omits optional fields whose values are undefined.
function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((x, i) => equal(x, b[i]));
  if (record(a) && record(b)) {
    for (const k of keys(a, b)) if (!equal(a[k], b[k])) return false;
    return true;
  }
  return false;
}

export function changes(from: Model, to: Model) {
  const result: Change[] = [];
  function visit(a: unknown, b: unknown, path: Key[]) {
    if (a === b) return;
    if (record(a) && record(b)) {
      for (const key of keys(a, b))
        if (a[key] !== b[key]) visit(a[key], b[key], [...path, key]);
      return;
    }
    if (Array.isArray(a) && Array.isArray(b)) {
      if (rows(a) && rows(b)) {
        const before = new Map(a.map((x) => [x.id, x])),
          after = new Map(b.map((x) => [x.id, x]));
        const order = [
          ...a.filter((x) => after.has(x.id)),
          ...b.filter((x) => !before.has(x.id)),
        ];
        // Explicit row reorders are atomic. Ordinary field edits and appends
        // commute even if the other person inserted a different record.
        if (order.every((x, i) => x.id === b[i].id)) {
          for (const x of a)
            if (x !== after.get(x.id))
              visit(x, after.get(x.id), [...path, [x.id]]);
          for (const x of b)
            if (!before.has(x.id)) visit(undefined, x, [...path, [x.id]]);
          return;
        }
      }
      if (equal(a, b)) return;
    }
    result.push({ path, before: a, value: b });
  }
  visit(from, to, []);
  return result;
}

// Copy just the affected containers. Never mutate the previous revision, even
// if an entire batch must be rejected. A replay after a lost ack is idempotent.
export function applyChanges(
  model: Model,
  ops: Change[],
  force = false,
): Model {
  if (!Array.isArray(ops) || ops.length > 20000) throw new ConcurrentEdit();
  let next: unknown = model;
  for (const op of ops) {
    if (
      !op ||
      !Array.isArray(op.path) ||
      !op.path.length ||
      op.path.length > 32 ||
      Object.keys(op).some((k) => !["path", "before", "value"].includes(k))
    )
      throw new ConcurrentEdit();
    function apply(value: unknown, i: number): unknown {
      if (i === op.path.length) {
        if (equal(value, op.value)) return value;
        if (!force && !equal(value, op.before)) throw new ConcurrentEdit();
        return op.value;
      }
      const k = op.path[i];
      if (
        Array.isArray(k) &&
        k.length === 1 &&
        typeof k[0] === "string" &&
        Array.isArray(value)
      ) {
        const index = value.findIndex((x) => x?.id === k[0]);
        const item = apply(value[index], i + 1);
        if (item === value[index]) return value;
        const copy = value.slice();
        if (item === undefined) copy.splice(index, 1);
        else {
          if (!record(item) || item.id !== k[0]) throw new ConcurrentEdit();
          copy[index === -1 ? copy.length : index] = item;
        }
        return copy;
      }
      if (
        typeof k !== "string" ||
        !record(value) ||
        Object.hasOwn(Object.prototype, k) ||
        k === "prototype"
      )
        throw new ConcurrentEdit();
      const v = apply(value[k], i + 1);
      if (v === value[k]) return value;
      const copy = { ...value };
      if (v === undefined) delete copy[k];
      else copy[k] = v;
      return copy;
    }
    next = apply(next, 0);
  }
  return next as Model;
}
