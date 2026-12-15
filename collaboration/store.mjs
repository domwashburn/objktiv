import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { applyChanges } from "../changes.ts";
import { validate, sameJSON } from "../modelSchema.ts";

export class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function requireThat(
  ok,
  status = 400,
  message = "Check your request and try again.",
) {
  if (!ok) throw new Problem(status, message);
}
export const maxBytes = 16 * 1024 * 1024;

export function checked(id, model) {
  try {
    const file = validate({
      format: "ooux",
      version: 1,
      projectId: id,
      exportedAt: new Date().toISOString(),
      model,
    });
    if (sameJSON(model, file.model)) return model;
  } catch {}
  throw new Problem(
    422,
    "This change would leave the model inconsistent. Reload and try again.",
  );
}
export function storage(filename) {
  const db = new DatabaseSync(filename);
  // Upgrade existing grants in place, including outstanding editor invitations.
  if (
    db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='editors'",
      )
      .get()
  ) {
    db.exec(`BEGIN IMMEDIATE;
      ALTER TABLE editors RENAME TO members;
      ALTER TABLE members ADD COLUMN role TEXT NOT NULL DEFAULT 'editor' CHECK(role IN ('viewer','editor'));
      COMMIT;`);
  }
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    PRAGMA busy_timeout=3000;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY,email TEXT NOT NULL,expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,owner TEXT NOT NULL,title TEXT NOT NULL, revision INTEGER NOT NULL, model TEXT NOT NULL,
      updated INTEGER NOT NULL, checkpoint INTEGER NOT NULL DEFAULT 0, creation TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS accounts (
      email TEXT PRIMARY KEY, betaAt INTEGER
    );
    CREATE INDEX IF NOT EXISTS sessionsByEmail ON sessions(email,expires);
    CREATE INDEX IF NOT EXISTS byOwner ON projects(owner);
    CREATE TABLE IF NOT EXISTS suspensions (
      email TEXT PRIMARY KEY REFERENCES accounts(email), suspendedAt INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS admin_events (
      id INTEGER PRIMARY KEY, at INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS local_counts (
      hash TEXT PRIMARY KEY, bucket INTEGER NOT NULL, updated INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS countExpiry ON local_counts(updated);
    CREATE TABLE IF NOT EXISTS location_opens (
      day INTEGER NOT NULL, country TEXT NOT NULL, state TEXT NOT NULL,
      opens INTEGER NOT NULL, PRIMARY KEY(day,country,state)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS identities (
      issuer TEXT NOT NULL, client TEXT NOT NULL, subject TEXT NOT NULL,
      email TEXT NOT NULL REFERENCES accounts(email),
      PRIMARY KEY(issuer,client,subject), UNIQUE(issuer,client,email)
    );
    CREATE TABLE IF NOT EXISTS beta_invites (
      id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, tail TEXT NOT NULL, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS beta_history (
      id TEXT PRIMARY KEY, tail TEXT NOT NULL, status TEXT NOT NULL,
      closedAt INTEGER NOT NULL, usedBy TEXT
    );
    -- Preserve owners and signed-in editors from the pre-beta schema.
    INSERT OR IGNORE INTO accounts SELECT DISTINCT owner,unixepoch()*1000 FROM projects;
    INSERT OR IGNORE INTO accounts SELECT DISTINCT email,NULL FROM sessions WHERE expires>unixepoch()*1000;
    CREATE TABLE IF NOT EXISTS members (
      project TEXT REFERENCES projects(id) ON DELETE CASCADE, email TEXT NOT NULL, joined INTEGER,
      role TEXT NOT NULL DEFAULT 'editor' CHECK(role IN ('viewer','editor')),
      PRIMARY KEY(project,email)
    );
    CREATE INDEX IF NOT EXISTS byEmail ON members(email);
    CREATE TABLE IF NOT EXISTS edits (
      project TEXT REFERENCES projects(id) ON DELETE CASCADE, revision INTEGER NOT NULL, ops TEXT NOT NULL,
      PRIMARY KEY(project,revision)
    );
    CREATE TABLE IF NOT EXISTS versions (
      id TEXT PRIMARY KEY,projectId TEXT REFERENCES projects(id) ON DELETE CASCADE,revision INTEGER NOT NULL,
      kind TEXT NOT NULL,name TEXT NOT NULL,note TEXT NOT NULL,createdAt INTEGER NOT NULL,model TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS byProject ON versions(projectId,createdAt);
  `);
  const statements = new Map();
  function sql(query) {
    if (!statements.has(query)) statements.set(query, db.prepare(query));
    return statements.get(query);
  }
  function write(task) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const value = task();
      db.exec("COMMIT");
      return value;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  function record(actor, action, target) {
    sql("INSERT INTO admin_events(at,actor,action,target) VALUES(?,?,?,?)").run(
      Date.now(),
      actor,
      action,
      target,
    );
    sql(
      "DELETE FROM admin_events WHERE id <= (SELECT MAX(id)-100 FROM admin_events)",
    ).run();
  }
  const suspended = (email) =>
    !!sql("SELECT 1 FROM suspensions WHERE email=?").get(email);
  const meta = (id) =>
    sql(
      "SELECT owner,title,revision,updated,checkpoint FROM projects WHERE id=?",
    ).get(id);
  const member = (id, email) =>
    sql("SELECT joined,role FROM members WHERE project=? AND email=?").get(
      id,
      email,
    );
  function access(id, email, ownerOnly = false) {
    const p = meta(id);
    const role = p?.owner === email ? "owner" : member(id, email)?.role;
    requireThat(
      p && role && (!ownerOnly || role === "owner"),
      403,
      ownerOnly
        ? "Only the owner can do that."
        : "Sign in with an invited email address to open this project.",
    );
    return { ...p, role };
  }
  function create(id, email, model, creation) {
    const existing = sql("SELECT owner, creation FROM projects WHERE id=?").get(
      id,
    );
    if (existing) {
      requireThat(
        existing.owner === email && existing.creation === creation,
        409,
        "A shared model already uses this project ID. Open the original link.",
      );
      return;
    }
    checked(id, model);
    sql(
      "INSERT INTO projects(id,owner,title,revision,model,updated,creation) VALUES(?,?,?,1,?,?,?)",
    ).run(id, email, model.title, JSON.stringify(model), Date.now(), creation);
  }
  function members(id) {
    return {
      owner: meta(id).owner,
      members: sql(
        "SELECT email, joined, role FROM members WHERE project=? ORDER BY email",
      ).all(id),
    };
  }
  function transfer(id, email) {
    const p = meta(id);
    const next = member(id, email);
    requireThat(next?.joined, 400, "The new owner must join first.");
    requireThat(
      next.role === "editor",
      403,
      "Make this viewer an editor before transferring ownership.",
    );
    write(() => {
      sql("DELETE FROM members WHERE project=? AND email=?").run(id, email);
      sql(
        "INSERT INTO members(project,email,joined,role) VALUES (?,?,?,'editor')",
      ).run(id, p.owner, Date.now());
      sql("UPDATE projects SET owner=? WHERE id=?").run(email, id);
    });
  }
  // Journal only changed fields between compact snapshots. The server can
  // restart after any acknowledgement without losing accepted edits.
  const sizeBounds = new WeakMap();
  function load(id) {
    const row = sql("SELECT model,revision FROM projects WHERE id=?").get(id);
    let model = JSON.parse(row.model);
    for (const { ops } of sql(
      "SELECT ops FROM edits WHERE project=? ORDER BY revision",
    ).iterate(id))
      model = applyChanges(model, JSON.parse(ops));
    const doc = { model, revision: row.revision };
    sizeBounds.set(doc, Buffer.byteLength(JSON.stringify(model)));
    return doc;
  }
  function snapshot(id, doc, kind, name, note = "", createdAt = Date.now()) {
    const entry = {
      id: randomUUID(),
      projectId: id,
      revision: doc.revision,
      kind,
      name,
      note,
      createdAt,
    };
    sql("INSERT INTO versions VALUES(?,?,?,?,?,?,?,?)").run(
      entry.id,
      id,
      doc.revision,
      kind,
      name,
      note,
      createdAt,
      JSON.stringify(doc.model),
    );
    sql("UPDATE projects SET checkpoint=? WHERE id=?").run(Date.now(), id);
    if (kind === "automatic")
      sql(
        "DELETE FROM versions WHERE projectId=? AND kind='automatic' AND id NOT IN (SELECT id FROM versions WHERE projectId=? AND kind='automatic' ORDER BY createdAt DESC,revision DESC LIMIT 10)",
      ).run(id, id);
    return entry;
  }
  function commit(id, doc, model, ops) {
    const now = Date.now(),
      rev = doc.revision + 1;
    const { updated, checkpoint } = meta(id);
    const delta = ops && JSON.stringify(ops);
    const compact = !ops || rev % 100 === 0 || delta.length > 65536;
    // Keep the initial and reconnect frames within the client size budget.
    const bound =
      (sizeBounds.get(doc) ?? maxBytes) +
      (delta ? Buffer.byteLength(delta) : 0);
    const data = compact || bound > maxBytes ? JSON.stringify(model) : null;
    const size = data ? Buffer.byteLength(data) : bound;
    requireThat(
      size <= maxBytes,
      413,
      "The model exceeds the shared project limit.",
    );
    write(() => {
      if (!ops) snapshot(id, doc, "restore", "Before restore", doc.model.title);
      else if (now - checkpoint >= 1800000)
        snapshot(id, doc, "automatic", "Autosave", "", updated);
      if (compact) {
        sql("UPDATE projects SET model=? WHERE id=?").run(data, id);
        sql("DELETE FROM edits WHERE project=?").run(id);
      } else sql("INSERT INTO edits VALUES(?,?,?)").run(id, rev, delta);
      sql("UPDATE projects SET revision=?,updated=?,title=? WHERE id=?").run(
        rev,
        now,
        model.title,
        id,
      );
    });
    sizeBounds.set(doc, size);
    doc.revision = rev;
    doc.model = model;
  }
  return {
    sql,
    write,
    record,
    suspended,
    access,
    member,
    create,
    load,
    members,
    transfer,
    snapshot,
    commit,
    close: () => db.close(),
  };
}
