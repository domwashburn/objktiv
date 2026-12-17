import { AsyncLocalStorage } from "node:async_hooks";
import pg from "pg";
import {
  randomUUID,
  randomBytes,
  createCipheriv,
  createDecipheriv,
  hkdfSync,
} from "node:crypto";
import { storage } from "./store.mjs";

// Parse only the connection fields we use. URL options cannot turn off TLS,
// change the host, or make the driver read key files on the function host.
export function neonConnection(value) {
  const url = new URL(value);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.hostname.endsWith(".neon.tech") ||
    !url.password ||
    !url.username ||
    !/^\/[\w-]+$/.test(url.pathname) ||
    (url.port && url.port !== "5432")
  )
    throw Error("Expected a Neon Postgres connection.");
  return {
    host: url.hostname,
    port: 5432,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.slice(1),
    ssl: { rejectUnauthorized: true },
    enableChannelBinding: true,
  };
}

const fields = new Map(
  [
    "betaAt",
    "usedBy",
    "closedAt",
    "createdAt",
    "projectId",
    "updatedAt",
    "suspendedAt",
  ].map((key) => [key.toLowerCase(), key]),
);
function rowNames(row) {
  if (!row) return;
  for (const key in row) {
    const name = fields.get(key);
    if (name) {
      row[name] = row[key];
      delete row[key];
    }
  }
  return row;
}

export function postgres(options, direct) {
  const context = new AsyncLocalStorage();
  const instance = randomUUID() + "/";
  // The local socket test database has no password and a random database name.
  const key = hkdfSync(
    "sha256",
    options.password ?? options.database,
    options.database,
    "objectify-activity-v1",
    32,
  );
  async function broadcast(event) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const body = Buffer.concat([
      iv,
      cipher.update(JSON.stringify({ instance, event, at: Date.now() })),
      cipher.final(),
      cipher.getAuthTag(),
    ]);
    if (body.length < 5900)
      await pool.query("SELECT pg_notify('objectify_activity',$1)", [
        body.toString("base64"),
      ]);
  }
  const config = {
    ...options,
    connectionTimeoutMillis: 6000,
    types: {
      getTypeParser(id, format) {
        // Timestamps are integer milliseconds. JSON must see numbers, like SQLite.
        return id === 20 && format !== "binary"
          ? Number
          : pg.types.getTypeParser(id, format);
      },
    },
  };
  const pool = new pg.Pool({
    ...config,
    max: 4,
    idleTimeoutMillis: 15000,
    allowExitOnIdle: true,
  });
  pool.on("error", () => console.error("Idle Postgres connection closed"));
  function sql(query) {
    // Statements in the application are constants, with '?' only for values.
    let index = 0;
    const text = query.replaceAll("?", () => "$" + ++index);
    const run = (values) => (context.getStore() ?? pool).query(text, values);
    return {
      get: async (...args) => rowNames((await run(args)).rows[0]),
      all: async (...args) => (await run(args)).rows.map(rowNames),
      run: async (...args) => ({ changes: (await run(args)).rowCount }),
    };
  }
  async function write(task, lock) {
    if (context.getStore()) return task();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      // Serialize one model (or account) across workers. Check permissions and
      // the revision inside the same transaction as the resulting change.
      if (lock)
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
          [lock],
        );
      const result = await context.run(client, task);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  // PgBouncer cannot hold LISTEN subscriptions. Keep one direct connection
  // only while this worker has sockets. The channel carries no document data.
  function listen(onChange, lost, activity) {
    const client = new pg.Client({ ...config, ...direct });
    let closed = false;
    const stop = () => {
      if (closed) return;
      closed = true;
      client.end().catch(() => {});
    };
    function reset() {
      if (closed) return;
      stop();
      lost();
    }
    client.on("error", reset);
    client.on("end", reset);
    client.on("notification", ({ payload, channel }) => {
      if (channel === "objectify_activity") {
        try {
          const body = Buffer.from(payload, "base64");
          const cipher = createDecipheriv(
            "aes-256-gcm",
            key,
            body.subarray(0, 12),
          );
          cipher.setAuthTag(body.subarray(-16));
          const message = JSON.parse(
            cipher.update(body.subarray(12, -16), "binary", "utf8") +
              cipher.final("utf8"),
          );
          if (
            message.instance !== instance &&
            Math.abs(Date.now() - message.at) < 5000
          )
            activity?.(message.event);
        } catch {
          /* Ignore unauthenticated or malformed notifications. */
        }
        return;
      }
      if (
        !payload ||
        payload.startsWith(instance) ||
        payload.indexOf("/") !== 36
      )
        return;
      onChange(payload.slice(37));
    });
    client
      .connect()
      .then(() =>
        client.query("LISTEN objectify_live; LISTEN objectify_activity"),
      )
      .then(() => {
        if (!closed) onChange("sessions");
      })
      .catch(reset);
    return stop;
  }
  return storage({
    sql,
    // Leave room for the JSON envelope on hosted project and version requests.
    limit: 4 * 1024 * 1024,
    write,
    listen,
    broadcast,
    signal: (id) =>
      sql("SELECT pg_notify('objectify_live',?)").run(instance + id),
    bytes: async () =>
      (await sql("SELECT pg_database_size(current_database()) AS n").get()).n,
    close: () => pool.end(),
  });
}
