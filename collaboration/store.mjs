import { createHash, randomUUID } from "node:crypto";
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
export function storage(db) {
  const { sql, write, limit = maxBytes } = db;
  async function record(actor, action, target) {
    await sql(
      "INSERT INTO admin_events(at,actor,action,target) VALUES(?,?,?,?)",
    ).run(Date.now(), actor, action, target);
    await sql(
      "DELETE FROM admin_events WHERE id <= (SELECT MAX(id)-100 FROM admin_events)",
    ).run();
  }
  const suspended = async (email) =>
    !!(await sql("SELECT 1 FROM suspensions WHERE email=?").get(email));
  const meta = (id) =>
    sql(
      "SELECT owner,title,revision,updated,checkpoint FROM projects WHERE id=?",
    ).get(id);
  const member = (id, email) =>
    sql("SELECT joined,role FROM members WHERE project=? AND email=?").get(
      id,
      email,
    );
  async function access(id, email, ownerOnly = false) {
    const p = await meta(id);
    if (p?.revision === 0 && (await deleted([id])).length)
      throw new Problem(410, "This shared model was deleted.");
    requireThat(
      p?.revision !== 0,
      403,
      "Sharing stopped. This link is no longer active.",
    );
    const role = p?.owner === email ? "owner" : (await member(id, email))?.role;
    requireThat(
      p && role && (!ownerOnly || role === "owner"),
      403,
      ownerOnly
        ? "Only the owner can do that."
        : "Sign in with an invited email address to open this project.",
    );
    return { ...p, role };
  }
  async function create(id, email, model, creation) {
    const existing = await sql(
      "SELECT owner, creation FROM projects WHERE id=?",
    ).get(id);
    if (existing) {
      requireThat(
        existing.owner === email && existing.creation === creation,
        409,
        "A shared model already uses this project ID. Open the original link.",
      );
      return;
    }
    checked(id, model);
    requireThat(
      Buffer.byteLength(JSON.stringify(model)) <= limit,
      413,
      "The model exceeds the shared project limit.",
    );
    await sql(
      "INSERT INTO projects(id,owner,title,revision,model,updated,creation) VALUES(?,?,?,1,?,?,?)",
    ).run(id, email, model.title, JSON.stringify(model), Date.now(), creation);
  }
  async function members(id) {
    return {
      owner: (await meta(id)).owner,
      members: await sql(
        "SELECT email, joined, role FROM members WHERE project=? ORDER BY email",
      ).all(id),
    };
  }
  const versions = (id) =>
    sql(
      "SELECT id,projectId,revision,kind,name,note,createdAt FROM versions WHERE projectId=? ORDER BY createdAt DESC,revision DESC,id",
    ).all(id);
  const digest = (data) =>
    createHash("sha256").update(JSON.stringify(data)).digest("hex");
  async function manifest(id, revision) {
    const entries = await versions(id);
    return { entries, stamp: digest([id, revision, entries]) };
  }
  // A random destination ID lets only the transferring browser confirm a
  // lost response. Retire the old URL permanently without DELETE on projects.
  async function moved(id, email, to) {
    const row = await sql(
      "SELECT creation FROM projects WHERE id=? AND revision=0",
    ).get(id);
    return row?.creation === digest([id, email, to]);
  }
  async function deleted(ids) {
    if (!ids.length) return [];
    const slots = ids.map(() => "?").join(",");
    const rows = await sql(
      "SELECT id FROM projects WHERE revision=0 AND creation='deleted' AND id IN (" +
        slots +
        ")",
    ).all(...ids);
    return rows.map((row) => row.id);
  }
  async function unshare(id, email, { to, revision, stamp }) {
    const project = await access(id, email, true);
    requireThat(
      project.revision === revision &&
        (await manifest(id, revision)).stamp === stamp,
      409,
      "The model or its versions changed. Sharing is still on. Review the latest changes and try again.",
    );
    await retire(id, digest([id, email, to]));
  }
  async function retire(id, receipt) {
    // This runs inside the same per-project transaction as the access and
    // revision checks. Leave no model, members, identity or history behind.
    await sql("DELETE FROM presence WHERE project=?").run(id);
    await sql("DELETE FROM members WHERE project=?").run(id);
    await sql("DELETE FROM edits WHERE project=?").run(id);
    await sql("DELETE FROM versions WHERE projectId=?").run(id);
    await sql(
      "UPDATE projects SET owner='', title='', revision=0, model='', updated=0, checkpoint=0, creation=? WHERE id=?",
    ).run(receipt, id);
  }
  async function transfer(id, email) {
    const p = await meta(id);
    const next = await member(id, email);
    requireThat(next?.joined, 400, "The new owner must join first.");
    requireThat(
      next.role === "editor",
      403,
      "Make this viewer an editor before transferring ownership.",
    );
    await write(async () => {
      await sql("DELETE FROM members WHERE project=? AND email=?").run(
        id,
        email,
      );
      await sql(
        "INSERT INTO members(project,email,joined,role) VALUES (?,?,?,'editor')",
      ).run(id, p.owner, Date.now());
      await sql("UPDATE projects SET owner=? WHERE id=?").run(email, id);
    });
  }
  // Journal only changed fields between compact snapshots. The server can
  // restart after any acknowledgement without losing accepted edits.
  const sizeBounds = new WeakMap();
  async function load(id) {
    const row = await sql("SELECT model,revision FROM projects WHERE id=?").get(
      id,
    );
    let model = JSON.parse(row.model);
    for (const { ops } of await sql(
      "SELECT ops FROM edits WHERE project=? ORDER BY revision",
    ).all(id))
      model = applyChanges(model, JSON.parse(ops));
    const doc = { model, revision: row.revision };
    sizeBounds.set(doc, Buffer.byteLength(JSON.stringify(model)));
    return doc;
  }
  // A worker notified one revision behind normally needs only the journal row.
  // A restore, compaction or missed batch falls back to a consistent snapshot.
  async function follow(id, previous, revision) {
    if (previous?.revision === revision) return { doc: previous };
    if (previous && previous.revision + 1 === revision) {
      const row = await sql(
        "SELECT ops FROM edits WHERE project=? AND revision=?",
      ).get(id, revision);
      if (row) {
        const ops = JSON.parse(row.ops);
        const doc = { revision, model: applyChanges(previous.model, ops) };
        sizeBounds.set(
          doc,
          (sizeBounds.get(previous) ?? limit) + Buffer.byteLength(row.ops),
        );
        return { doc, ops };
      }
    }
    return { doc: await load(id) };
  }
  async function snapshot(
    id,
    doc,
    kind,
    name,
    note = "",
    createdAt = Date.now(),
  ) {
    const entry = {
      id: randomUUID(),
      projectId: id,
      revision: doc.revision,
      kind,
      name,
      note,
      createdAt,
    };
    await sql("INSERT INTO versions VALUES(?,?,?,?,?,?,?,?)").run(
      entry.id,
      id,
      doc.revision,
      kind,
      name,
      note,
      createdAt,
      JSON.stringify(doc.model),
    );
    await sql("UPDATE projects SET checkpoint=? WHERE id=?").run(
      Date.now(),
      id,
    );
    if (kind === "automatic")
      await sql(
        "DELETE FROM versions WHERE projectId=? AND kind='automatic' AND id NOT IN (SELECT id FROM versions WHERE projectId=? AND kind='automatic' ORDER BY createdAt DESC,revision DESC LIMIT 10)",
      ).run(id, id);
    return entry;
  }
  async function commit(id, doc, model, ops) {
    const now = Date.now(),
      rev = doc.revision + 1;
    const { updated, checkpoint } = await meta(id);
    const delta = ops && JSON.stringify(ops);
    const compact = !ops || rev % 100 === 0 || delta.length > 65536;
    // Keep the initial and reconnect frames within the client size budget.
    const bound =
      (sizeBounds.get(doc) ?? limit) + (delta ? Buffer.byteLength(delta) : 0);
    const data = compact || bound > limit ? JSON.stringify(model) : null;
    const size = data ? Buffer.byteLength(data) : bound;
    requireThat(
      size <= limit,
      413,
      "The model exceeds the shared project limit.",
    );
    await write(async () => {
      if (!ops)
        await snapshot(id, doc, "restore", "Before restore", doc.model.title);
      else if (now - checkpoint >= 1800000)
        await snapshot(id, doc, "automatic", "Autosave", "", updated);
      if (compact) {
        await sql("UPDATE projects SET model=? WHERE id=?").run(data, id);
        await sql("DELETE FROM edits WHERE project=?").run(id);
      } else await sql("INSERT INTO edits VALUES(?,?,?)").run(id, rev, delta);
      await sql(
        "UPDATE projects SET revision=?,updated=?,title=? WHERE id=?",
      ).run(rev, now, model.title, id);
    });
    const next = { revision: rev, model };
    sizeBounds.set(next, size);
    return next;
  }
  return {
    ...db,
    limit,
    follow,
    record,
    suspended,
    access,
    member,
    create,
    load,
    members,
    versions,
    manifest,
    moved,
    unshare,
    retire,
    deleted,
    transfer,
    snapshot,
    commit,
  };
}
