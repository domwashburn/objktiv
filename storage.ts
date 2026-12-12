import type { Model } from "./model";
import worker from "@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url";
import wasm from "@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url";
const local = new Promise<IDBDatabase>((resolve, reject) => {
  const r = indexedDB.open("objectify", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("models");
  r.onsuccess = () => resolve(r.result);
  r.onerror = reject;
});
export async function load() {
  const db = await local;
  return new Promise<Model | undefined>((resolve, reject) => {
    const r = db.transaction("models").objectStore("models").get("active");
    r.onsuccess = () => resolve(r.result);
    r.onerror = reject;
  });
}
export async function save(m: Model) {
  const t = (await local).transaction("models", "readwrite");
  t.objectStore("models").put(m, "active");
  return new Promise<void>((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onabort = reject;
  });
}
const connection = import("@duckdb/duckdb-wasm").then(async (d) => {
  const db = new d.AsyncDuckDB(new d.VoidLogger(), new Worker(worker));
  await db.instantiate(wasm);
  return db.connect();
});

const quote = (s: string) => "'" + s.replaceAll("'", "''") + "'";
let pending = Promise.resolve();
let current: Model | undefined;
// Keep the analytical tables in the worker. IndexedDB holds the durable snapshot including media.
export function search(m: Model, q: string) {
  const task = pending.then(async () => {
    const db = await connection;
    if (current !== m) {
      const table = (name: string, columns: string[], rows: string[][]) => {
        const schema = columns.map((col) => '"' + col + '" VARCHAR').join(",");
        return (
          "CREATE OR REPLACE TABLE " +
          name +
          " (" +
          schema +
          ");" +
          (rows.length
            ? "INSERT INTO " +
              name +
              " VALUES " +
              rows
                .map((row) => "(" + row.map(quote).join(",") + ")")
                .join(",") +
              ";"
            : "")
        );
      };
      const sql =
        table(
          "objects",
          ["id", "name", "definition", "section", "views", "actions", "access"],
          m.objects.map((o) => [
            o.id,
            o.name,
            o.definition,
            o.section,
            o.views,
            o.actions,
            o.access,
          ]),
        ) +
        table(
          "relationships",
          ["id", "source", "target", "label"],
          m.links.map((l) => [l.id, l.source, l.target, l.label]),
        ) +
        table(
          "sections",
          ["name"],
          m.sections.map((s) => [s]),
        );
      await db.query(sql);
      current = m;
    }
    if (!q) return [];
    const result = await db.query(
      `SELECT id FROM objects WHERE contains(lower(concat_ws(' ', name, definition, section, views, actions, "access")),lower(${quote(q)}))`,
    );
    return result.toArray().map((r) => r.id as string);
  });
  pending = task.then(
    () => {},
    () => {},
  );
  return task;
}
