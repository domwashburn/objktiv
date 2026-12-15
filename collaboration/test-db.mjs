import pg from "pg";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { postgres } from "./postgres.mjs";

// Test code never reads a deployment connection string. Only a new random
// database on an explicitly supplied local Unix socket is eligible.
function options(database) {
  const host = process.env.OBJECTIFY_TEST_SOCKET;
  if (
    process.env.VERCEL ||
    !host?.startsWith("/") ||
    (database !== "postgres" && !/^objectify_test_[a-f0-9]{24}$/.test(database))
  )
    throw Error("Expected a disposable local Postgres test database.");
  return {
    host,
    database,
    user: process.env.PGUSER,
    port: Number(process.env.PGPORT || 5432),
    ssl: false,
  };
}
export async function temporaryDatabase() {
  const db = "objectify_test_" + randomBytes(12).toString("hex");
  const admin = new pg.Client(options("postgres"));
  await admin.connect();
  await admin.query("CREATE DATABASE " + db);
  await admin.query("CREATE ROLE " + db + " LOGIN");
  const client = new pg.Client(options(db));
  const close = async () => {
    await admin.query("DROP DATABASE " + db + " WITH (FORCE)");
    await admin.query("DROP ROLE " + db);
    await admin.end();
  };
  try {
    await client.connect();
    await client.query(
      await readFile(new URL("./postgres.sql", import.meta.url), "utf8"),
    );
    const grants = await readFile(
      new URL("./grants.sql", import.meta.url),
      "utf8",
    );
    await client.query(grants.replaceAll("objectify_runtime", db));
    process.env.OBJECTIFY_TEST_DATABASE = db;
    return close;
  } catch (err) {
    await close();
    throw err;
  } finally {
    await client.end();
  }
}
export function testStore() {
  const config = options(process.env.OBJECTIFY_TEST_DATABASE);
  config.user = config.database;
  return postgres(config, config);
}

export function inspect(file) {
  if (process.env.OBJECTIFY_TEST_SOCKET) {
    const config = options(process.env.OBJECTIFY_TEST_DATABASE);
    return postgres(config, config);
  }
  const db = new DatabaseSync(file);
  return { sql: (query) => db.prepare(query), close: () => db.close() };
}
