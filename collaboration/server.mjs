import { inbox } from "./inbox.mjs";
import { createServer } from "node:http";
import {
  createReadStream,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { resolve, extname } from "node:path";
import { WebSocketServer, WebSocket } from "ws";
import { applyChanges, ConcurrentEdit } from "../changes.ts";
import { storage, requireThat, Problem, checked, maxBytes } from "./store.mjs";
import { auth, address } from "./auth.mjs";
import { beta } from "./beta.mjs";
import { administration } from "./admin.mjs";
import { geography } from "./geography.mjs";
import { oauth } from "./oauth.mjs";

const port = Number(process.env.PORT || 5273);
const publicOrigin = process.env.OBJECTIFY_ORIGIN;
const origin = publicOrigin || "http://127.0.0.1:" + port;
if (
  publicOrigin &&
  (!origin.startsWith("https://") ||
    new URL(origin).origin !== origin ||
    !process.env.SMTP_URL ||
    !process.env.MAIL_FROM)
)
  throw Error(
    "A public origin requires an exact HTTPS origin, SMTP_URL and MAIL_FROM. The local inbox cannot be published.",
  );
const host = new URL(origin).host;
const root = resolve("dist-live");
const directory = resolve(process.env.OBJECTIFY_DATA || ".objectify-live");
mkdirSync(directory, { recursive: true, mode: 0o700 });
const siteFiles = new Set(
  readdirSync(root, { recursive: true })
    .filter((name) => statSync(resolve(root, name)).isFile())
    .map((name) => "/" + name),
);
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};
const store = storage(resolve(directory, "collaboration.sqlite"));
const { sql } = store;
const locations = geography(store, process.env.OBJECTIFY_GEO_KEY);
// Give the installed shell a separate cache version when reporting is enabled.
// The browser only needs the switch. The proxy key stays on the server.
const overrides = new Map();
if (locations.enabled) {
  const asset = (name) => readFileSync(resolve(root, name), "utf8");
  overrides.set(
    "/index.html",
    Buffer.from(
      asset("index.html").replace("<html ", "<html data-location-stats "),
    ),
  );
  overrides.set(
    "/sw.js",
    Buffer.from(
      asset("sw.js").replace(
        'const VERSION = "',
        'const VERSION = "locations-',
      ),
    ),
  );
}
const { SMTP_URL, MAIL_FROM } = process.env;
if (SMTP_URL && !MAIL_FROM) throw Error("Set MAIL_FROM for SMTP delivery.");
const smtp = SMTP_URL
  ? (await import("nodemailer")).default.createTransport(SMTP_URL)
  : null;
const account = auth(store, origin, smtp);
const access = beta(store, account, process.env.OBJECTIFY_BETA_ADMIN);
const login = oauth(origin);
const session = (email) => ({
  email,
  local: account.local,
  providers: login.providers,
  ...access.flags(email),
});
function signIn(user, hash, res) {
  account.signIn(user, hash, res);
  if (hash) disconnect((ws) => ws.hash === hash, "Session changed");
  return session(user.email);
}
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;
const endpoint = (req) => new URL(req.url, origin).pathname;
const validHost = (req) =>
  req.headers.host === host &&
  (Boolean(publicOrigin) ||
    (!req.headers.forwarded &&
      !req.headers["x-forwarded-for"] &&
      !req.headers["x-forwarded-host"]));
const sameSite = (req) => validHost(req) && req.headers.origin === origin;
const rooms = new Map();
function docFor(id) {
  return rooms.get(id)?.doc ?? store.load(id);
}
function emit(ws, data) {
  if (ws.readyState !== WebSocket.OPEN) return;
  if (ws.bufferedAmount > maxBytes) {
    ws.terminate();
    return;
  }
  ws.send(JSON.stringify(data));
}
function broadcast(id, data) {
  const room = rooms.get(id);
  if (room) for (const peer of room.peers) emit(peer, data);
}
function present(id) {
  const room = rooms.get(id);
  if (!room) return;
  const online = [
    ...new Set(
      [...room.peers].filter((w) => w.readyState === 1).map((w) => w.email),
    ),
  ];
  const people = store.members(id);
  const roles = new Map(people.members.map((m) => [m.email, m.role]));
  roles.set(people.owner, "owner");
  for (const peer of room.peers) {
    const role = roles.get(peer.email);
    if (!role) continue;
    if (role !== peer.role) {
      peer.role = role;
      emit(peer, { type: "role", role });
    }
    // Viewing the current model doesn't grant access to the invite list.
    if (role !== "viewer") emit(peer, { type: "people", ...people, online });
  }
}
function disconnect(test, reason) {
  for (const room of rooms.values())
    for (const ws of room.peers) if (test(ws)) ws.close(4403, reason);
}
function requireRevision(body, doc) {
  requireThat(
    body.revision === doc.revision,
    409,
    "Someone edited this model. Reopen history and try again.",
  );
}
async function route(action, body, req, res) {
  const { email, hash } = account.identify(req);
  if (action === "session") return session(email);
  if (action === "oauth/start") {
    account.limit("oauth:" + req.socket.remoteAddress, 100);
    return login.start(body, res);
  }
  if (action === "code")
    return account.request(address(body.email), req.socket.remoteAddress);
  if (action === "verify")
    return signIn({ email: account.verify(body) }, hash, res);
  if (action === "logout") {
    account.signOut(hash, res);
    disconnect((ws) => ws.hash === hash, "Signed out");
    return {};
  }
  requireThat(
    email && (!body.as || body.as === email),
    401,
    "Sign in to continue.",
  );
  if (action === "local-count") return admin.report(email, body);
  if (action.startsWith("admin/")) return admin.manage(action, email, body);
  if (action.startsWith("beta/"))
    return access.manage(action, email, body, req.socket.remoteAddress);
  if (action === "library")
    return {
      items:
        sql(`SELECT p.id,p.title,p.owner,p.updated as updatedAt, COALESCE(m.role,'owner') AS role
          FROM projects p LEFT JOIN members m ON m.project=p.id AND m.email=?
          WHERE p.owner=? OR m.email IS NOT NULL ORDER BY p.updated DESC`).all(
          email,
          email,
        ),
    };
  const { id } = body;
  requireThat(typeof id === "string" && uuid.test(id));
  if (action === "create") {
    access.requireCreator(email);
    const creation = createHash("sha256")
      .update(JSON.stringify(body.model ?? {}))
      .digest("hex");
    store.create(id, email, body.model, creation);
    return { id };
  }
  const ownerOnly = [
    "invite",
    "role",
    "remove",
    "transfer",
    "restore",
    "edit-version",
  ].includes(action);
  const project = store.access(id, email, ownerOnly);
  if (action === "access")
    return { email, owner: project.owner, role: project.role };
  requireThat(
    project.role !== "viewer",
    403,
    "You have view-only access to this model.",
  );
  if (action === "invite" || action === "role") {
    const to = address(body.email);
    requireThat(to !== email, 400, "You already own this project.");
    const role = body.role;
    requireThat(
      ["viewer", "editor"].includes(role),
      400,
      "Choose Viewer or Editor.",
    );
    if (action === "role") {
      requireThat(
        sql("UPDATE members SET role=? WHERE project=? AND email=?").run(
          role,
          id,
          to,
        ).changes,
        404,
        "This person no longer has access.",
      );
      present(id);
      return {};
    }
    access.requireCreator(email);
    const prior = store.member(id, to);
    requireThat(
      !prior || (!prior.joined && prior.role === role),
      409,
      "This person already has access. Change their role under People with access.",
    );
    account.limit("invite:" + email, 50);
    account.limit("recipient:" + id + to, 5);
    const added = sql(
      "INSERT OR IGNORE INTO members(project,email,role) VALUES(?,?,?)",
    ).run(id, to, role).changes;
    try {
      await account.invite(to, email, id, role);
    } catch (e) {
      if (added)
        sql(
          "DELETE FROM members WHERE project=? AND email=? AND role=? AND joined IS NULL",
        ).run(id, to, role);
      throw e;
    } finally {
      present(id);
    }
    return {};
  }
  if (action === "remove") {
    const to = address(body.email);
    requireThat(
      sql("DELETE FROM members WHERE project=? AND email=?").run(id, to)
        .changes,
      404,
      "This person no longer has access.",
    );
    disconnect((ws) => ws.id === id && ws.email === to, "Access removed");
    present(id);
    return {};
  }
  if (action === "transfer") {
    const to = address(body.email);
    const member = store.member(id, to);
    requireThat(member?.joined, 400, "The new owner must join first.");
    requireThat(
      member.role === "editor",
      403,
      "Make this viewer an editor before transferring ownership.",
    );
    requireThat(
      access.canOwn(to),
      403,
      "This editor needs beta access to own a shared model. They can enter a code in Projects.",
    );
    store.transfer(id, to);
    present(id);
    return {};
  }
  if (action === "versions")
    return {
      entries: sql(
        "SELECT id,projectId,revision,kind,name,note,createdAt FROM versions WHERE projectId=? ORDER BY createdAt DESC,revision DESC",
      ).all(id),
    };
  if (
    action === "save-version" ||
    (action === "edit-version" && body.details)
  ) {
    const { name, note } = body.details ?? {};
    requireThat(
      typeof name === "string" &&
        name.trim().length &&
        name.length <= 200 &&
        typeof note === "string" &&
        note.length <= 4000,
    );
    if (action === "save-version") {
      const doc = docFor(id);
      requireRevision(body, doc);
      const saved = store.write(() =>
        store.snapshot(id, doc, "named", name, note),
      );
      broadcast(id, { type: "versions" });
      return saved;
    }
  }
  const v = body.version;
  requireThat(typeof v === "string" && uuid.test(v));
  const row = sql("SELECT * FROM versions WHERE projectId=? AND id=?").get(
    id,
    v,
  );
  requireThat(row, 404, "This version has been removed.");
  if (action === "version") return { model: JSON.parse(row.model) };
  if (action === "edit-version") {
    if (body.details)
      sql("UPDATE versions SET kind='named',name=?,note=? WHERE id=?").run(
        body.details.name,
        body.details.note,
        v,
      );
    else sql("DELETE FROM versions WHERE id=?").run(v);
    broadcast(id, { type: "versions" });
    return {};
  }
  if (action === "restore") {
    const doc = docFor(id);
    requireRevision(body, doc);
    store.commit(id, doc, JSON.parse(row.model));
    broadcast(id, { type: "snapshot", ...doc, restored: true });
    return {};
  }
  throw new Problem(404, "Unknown action.");
}
async function handle(req, res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "no-store");
  requireThat(validHost(req), 403);
  const path = endpoint(req);
  if (
    req.method === "GET" &&
    /^\/auth\/(google|chatgpt)\/callback$/.test(path)
  ) {
    const { hash } = account.identify(req);
    const destination = await login.finish(req, res, (user) =>
      signIn(user, hash, res),
    );
    res.writeHead(303, { Location: destination });
    res.end();
    return;
  }
  if (path === "/local-inbox" && account.local && req.method === "GET") {
    // Only this loopback test server has an inbox. No secrets in app JSON,
    // links, logs or permanent storage. Never return mail to other origins.
    requireThat(
      !req.headers["sec-fetch-site"] ||
        ["same-origin", "none"].includes(req.headers["sec-fetch-site"]),
      403,
    );
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    );
    res.end(inbox(account.inbox()));
    return;
  }
  if (path.startsWith("/api/")) {
    requireThat(
      req.method === "POST" &&
        sameSite(req) &&
        req.headers["content-type"] === "application/json",
      403,
    );
    const limit = path === "/api/create" ? maxBytes : 24000;
    let length = 0;
    const chunks = [];
    for await (const chunk of req) {
      length += chunk.length;
      requireThat(
        length <= limit,
        413,
        "The project is too large for sharing.",
      );
      chunks.push(chunk);
    }
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks));
    } catch {}
    requireThat(body && typeof body === "object" && !Array.isArray(body));
    if (path === "/api/open") {
      requireThat(Object.keys(body).length === 0);
      // Handle this before account lookup so it never sees a session identity.
      locations.record(req.headers);
      res.writeHead(204);
      res.end();
      return;
    }
    const result = await route(path.slice(5), body, req, res);
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(result));
    return;
  }
  requireThat(["GET", "HEAD"].includes(req.method), 405);
  const file = siteFiles.has(path)
    ? path
    : /^\/(?:admin\/?|p\/[a-f0-9-]{36}\/?(?:table|agents(?:\/.*)?)?|table|agents(?:\/.*)?)?$/.test(
          path,
        )
      ? "/index.html"
      : null;
  requireThat(file, 404, "Not found.");
  const full = resolve(root, "." + file);
  res.setHeader(
    "Content-Type",
    types[extname(file)] ?? "application/octet-stream",
  );
  const override = overrides.get(file);
  res.setHeader("Content-Length", override?.length ?? statSync(full).size);
  res.setHeader(
    "Cache-Control",
    file.startsWith("/assets/")
      ? "public, max-age=31536000, immutable"
      : "no-cache",
  );
  if (req.method === "HEAD") res.end();
  else if (override) res.end(override);
  else
    createReadStream(full)
      .on("error", () => res.destroy())
      .pipe(res);
}
const server = createServer((req, res) =>
  handle(req, res).catch((err) => {
    if (!(err instanceof Problem)) console.error("Request failed", err.message);
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.writeHead(err.status ?? 500, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        error:
          err instanceof Problem ? err.message : "Unable to complete request.",
      }),
    );
  }),
);
const sockets = new WebSocketServer({
  noServer: true,
  maxPayload: maxBytes * 2 + 8192,
  perMessageDeflate: false,
});
const admin = administration(
  store,
  account,
  access,
  sockets,
  disconnect,
  locations,
);
server.on("upgrade", (req, socket, head) => {
  socket.on("error", () => socket.destroy());
  try {
    const id = endpoint(req).split("/")[2];
    requireThat(
      sameSite(req) && uuid.test(id) && endpoint(req) === "/live/" + id,
      403,
    );
    const { email, expires, hash } = account.identify(req);
    requireThat(email, 401);
    const { role } = store.access(id, email);
    sockets.handleUpgrade(req, socket, head, (ws) =>
      connect(ws, id, email, hash, expires, role),
    );
  } catch {
    socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
  }
});
function connect(ws, id, email, hash, expires, role) {
  Object.assign(ws, { id, email, hash, expires, role, alive: true });
  ws.on("error", () => ws.terminate());
  ws.on("pong", () => {
    ws.alive = true;
  });
  sql(
    "UPDATE members SET joined=? WHERE project=? AND email=? AND joined IS NULL",
  ).run(Date.now(), id, email);
  const room = rooms.get(id) ?? { peers: new Set(), doc: store.load(id) };
  rooms.set(id, room);
  room.peers.add(ws);
  const doc = room.doc;
  emit(ws, { type: "snapshot", email, role, ...doc });
  present(id);
  ws.on("close", () => {
    room.peers.delete(ws);
    if (room.peers.size === 0) rooms.delete(id);
    else present(id);
  });
  let count = 0,
    start = Date.now();
  ws.on("message", (raw, binary) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    try {
      if (expires <= Date.now()) return ws.close(4403, "Sign in again");
      if (Date.now() - start > 1000) {
        count = 0;
        start = Date.now();
      }
      if (++count > 60 || binary) return ws.close(1008, "Invalid message");
      const access = store.access(id, email);
      if (access.role === "viewer")
        return emit(ws, { type: "role", role: "viewer" });
      const { type, revision, ops, tx } = JSON.parse(raw.toString());
      requireThat(
        type === "edit" &&
          typeof tx === "string" &&
          uuid.test(tx) &&
          Array.isArray(ops) &&
          ops.length,
      );
      if (revision !== doc.revision) return emit(ws, { type: "retry" });
      const next = applyChanges(doc.model, ops);
      if (next !== doc.model) {
        checked(id, next);
        store.commit(id, doc, next, ops);
        broadcast(id, { type: "edit", revision: doc.revision, ops, tx });
      } else emit(ws, { type: "retry" });
    } catch (e) {
      if (e.status === 403) return ws.close(4403, "Access removed");
      if (!(
        e instanceof Problem ||
        e instanceof ConcurrentEdit ||
        e instanceof SyntaxError
      ))
        console.error("Edit failed", e.message);
      emit(ws, {
        type: "conflict",
        message:
          e instanceof Problem
            ? e.message
            : "This change could not be applied.",
      });
    }
  });
}
const pulse = setInterval(() => {
  for (const ws of sockets.clients) {
    if (!ws.alive) {
      ws.terminate();
      continue;
    }
    if (Date.now() >= ws.expires) {
      ws.close(4403, "Sign in again");
      continue;
    }
    ws.alive = false;
    ws.ping();
  }
}, 15000);
pulse.unref();
server.listen(port, "127.0.0.1", () =>
  console.log(
    "Objectify multiplayer",
    origin,
    account.local
      ? "\nLocal test inbox " + origin + "/local-inbox"
      : "\nMail delivery via SMTP",
  ),
);
