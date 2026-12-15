-- Apply once to an isolated database as its owner. The runtime only needs DML.
BEGIN;
CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY,email TEXT NOT NULL,expires BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,owner TEXT NOT NULL,title TEXT NOT NULL, revision BIGINT NOT NULL, model TEXT NOT NULL,
  updated BIGINT NOT NULL, checkpoint BIGINT NOT NULL DEFAULT 0, creation TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS accounts (
  email TEXT PRIMARY KEY, betaAt BIGINT
);
CREATE INDEX IF NOT EXISTS sessionsByEmail ON sessions(email,expires);
CREATE INDEX IF NOT EXISTS byOwner ON projects(owner);
CREATE TABLE IF NOT EXISTS suspensions (
  email TEXT PRIMARY KEY REFERENCES accounts(email), suspendedAt BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, at BIGINT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS local_counts (
  hash TEXT PRIMARY KEY, bucket BIGINT NOT NULL, updated BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS countExpiry ON local_counts(updated);
CREATE TABLE IF NOT EXISTS location_opens (
  day BIGINT NOT NULL, country TEXT NOT NULL, state TEXT NOT NULL,
  opens INTEGER NOT NULL, PRIMARY KEY(day,country,state)
);
CREATE TABLE IF NOT EXISTS identities (
  issuer TEXT NOT NULL, client TEXT NOT NULL, subject TEXT NOT NULL,
  email TEXT NOT NULL REFERENCES accounts(email),
  PRIMARY KEY(issuer,client,subject), UNIQUE(issuer,client,email)
);
CREATE TABLE IF NOT EXISTS beta_invites (
  id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, tail TEXT NOT NULL, expires BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS beta_history (
  id TEXT PRIMARY KEY, tail TEXT NOT NULL, status TEXT NOT NULL,
  closedAt BIGINT NOT NULL, usedBy TEXT
);
CREATE TABLE IF NOT EXISTS members (
  project TEXT REFERENCES projects(id) ON DELETE CASCADE, email TEXT NOT NULL, joined BIGINT,
  role TEXT NOT NULL DEFAULT 'editor' CHECK(role IN ('viewer','editor')),
  PRIMARY KEY(project,email)
);
CREATE INDEX IF NOT EXISTS byEmail ON members(email);
CREATE TABLE IF NOT EXISTS edits (
  project TEXT REFERENCES projects(id) ON DELETE CASCADE, revision BIGINT NOT NULL, ops TEXT NOT NULL,
  PRIMARY KEY(project,revision)
);
CREATE TABLE IF NOT EXISTS versions (
  id TEXT PRIMARY KEY,projectId TEXT REFERENCES projects(id) ON DELETE CASCADE,revision BIGINT NOT NULL,
  kind TEXT NOT NULL,name TEXT NOT NULL,note TEXT NOT NULL,createdAt BIGINT NOT NULL,model TEXT NOT NULL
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
COMMIT;
