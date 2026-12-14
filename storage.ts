import type { Model } from "./model";
import worker from "@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url";
import wasm from "@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url";
async function connect() {
  const d = await import("@duckdb/duckdb-wasm");
  const db = new d.AsyncDuckDB(new d.VoidLogger(), new Worker(worker));
  try {
    await db.instantiate(wasm);
    return await db.connect();
  } catch (error) {
    await db.terminate();
    throw error;
  }
}
let connection: Awaited<ReturnType<typeof connect>> | undefined;

const quote = (s: string) => "'" + s.replaceAll("'", "''") + "'";
let pending = Promise.resolve();
let current: Model | undefined;
// Keep the analytical tables in the worker. IndexedDB holds the durable snapshot including media.
export function search(m: Model, q: string) {
  // The offline installer already downloads DuckDB. Start the worker on
  // the first actual query and allow another attempt if setup was interrupted.
  if (!q) return Promise.resolve([]);
  const task = pending.then(async () => {
    const db = (connection ??= await connect());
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
