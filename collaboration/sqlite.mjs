import { DatabaseSync } from "node:sqlite";
import { AsyncLocalStorage } from "node:async_hooks";
import { storage } from "./store.mjs";

export function sqlite(filename) {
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
    INSERT OR IGNORE INTO accounts SELECT DISTINCT owner,unixepoch()*1000 FROM projects WHERE revision>0;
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
    CREATE TABLE IF NOT EXISTS challenges (
      hash TEXT PRIMARY KEY, email TEXT NOT NULL, proof TEXT NOT NULL, expires BIGINT NOT NULL, tries INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS challenge_email ON challenges(email);
    CREATE TABLE IF NOT EXISTS oauth_pending (
      hash TEXT PRIMARY KEY, payload TEXT NOT NULL, expires BIGINT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rate_limits (
      hash TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS rate_expiry ON rate_limits(expires);
    CREATE TABLE IF NOT EXISTS presence (
  id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session TEXT NOT NULL REFERENCES sessions(hash) ON DELETE CASCADE, expires BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS by_room ON presence(project,expires);
CREATE INDEX IF NOT EXISTS by_session ON presence(session);
    DELETE FROM presence;
    `);
  const statements = new Map();

  // Async callers must not interleave statements with another transaction.
  const context = new AsyncLocalStorage();
  let queue = Promise.resolve();
  function exclusive(task) {
    if (context.getStore()) return task();
    const result = queue.then(() => context.run(true, task));
    queue = result.catch(() => {});
    return result;
  }
  function sql(query) {
    if (!statements.has(query)) statements.set(query, db.prepare(query));
    const stmt = statements.get(query);
    return {
      get: (...args) => exclusive(() => stmt.get(...args)),
      all: (...args) => exclusive(() => stmt.all(...args)),
      run: (...args) => exclusive(() => stmt.run(...args)),
    };
  }
  async function write(task) {
    if (context.getStore()) return task();
    return exclusive(async () => {
      db.exec("BEGIN IMMEDIATE");
      try {
        const value = await task();
        db.exec("COMMIT");
        return value;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    });
  }
  return storage({
    sql,
    write,
    close: () => db.close(),
    bytes: async () =>
      (await sql("PRAGMA page_count").get()).page_count *
      (await sql("PRAGMA page_size").get()).page_size,
  });
}
