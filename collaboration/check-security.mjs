import "./check-motion.mjs";
import { identityColors, identityInk } from "../identity.ts";
import { validatedActivity } from "./activity.mjs";
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { request as httpRequest } from "node:http";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket } from "ws";
import { hostedHeaders, safePath, siteFiles } from "./security.mjs";
import { neonConnection } from "./postgres.mjs";
import { application } from "./app.mjs";
import { sqlite } from "./sqlite.mjs";
import { temporaryDatabase, testStore } from "./test-db.mjs";

for (let size = 5; size <= 10; size++) {
  const group = Array.from(
    { length: size },
    (_, i) => "person" + i + "@example.test",
  );
  const colors = identityColors(group);
  assert.deepEqual(colors, identityColors(group.reverse()));
  assert.equal(new Set(Object.values(colors)).size, size);
  for (const color of Object.values(colors)) {
    const [r, g, b] = color
      .slice(1)
      .match(/../g)
      .map((s) => parseInt(s, 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    assert.ok(
      (identityInk(color) === "#fff"
        ? 1.05 / (lum + 0.05)
        : (lum + 0.05) / 0.05) >= 4.5,
    );
  }
}
{
  const data = {
    camera: { x: 2, y: 3, zoom: 1 },
    gather: "countdown",
    spotlight: randomUUID(),
    motion: {
      sent: 15,
      points: [
        [0, 1, 1, 1],
        [15, 2, 3, 1],
      ],
    },
  };
  const pointer = {
    cursor: { x: 2, y: 3 },
    camera: { x: 9, y: 4, zoom: 1 },
    pointerMotion: {
      sent: 15,
      points: [
        [0, 1, 2, 0],
        [15, 2, 3, 0],
      ],
    },
  };
  assert.deepEqual(validatedActivity(pointer, undefined, "viewer"), pointer);
  assert.deepEqual(
    validatedActivity({ holding: true }, undefined, "viewer"),
    {},
  );
  assert.deepEqual(validatedActivity({ holding: true }, undefined, "editor"), {
    holding: true,
  });
  const resize = {
    kind: "frame",
    id: "example",
    x: 1,
    y: 2,
    width: 500,
    height: 330,
    compact: false,
    resize: true,
    edge: "nw",
  };
  assert.deepEqual(
    validatedActivity({ ...pointer, action: resize }, undefined, "editor"),
    { ...pointer, action: resize },
  );
  assert.equal(
    validatedActivity(
      { action: { ...resize, edge: "bogus" } },
      undefined,
      "editor",
    ).action.edge,
    undefined,
  );
  assert.deepEqual(
    validatedActivity({ ...pointer, action: resize }, undefined, "viewer"),
    pointer,
  );
  for (const points of [
    [[15, 2, 3, 1]],
    [[15, 9, 4, 0]],
    [[16, 2, 3, 0]],
    [
      [0, Infinity, 3, 0],
      [15, 2, 3, 0],
    ],
    Array(9).fill([15, 2, 3, 0]),
  ])
    assert.equal(
      validatedActivity(
        { ...pointer, pointerMotion: { sent: 15, points } },
        undefined,
        "editor",
      ).pointerMotion,
      undefined,
    );
  assert.deepEqual(validatedActivity(data, undefined, "editor"), data);
  assert.equal(validatedActivity(data, undefined, "viewer").gather, undefined);
  for (const points of [
    [[0, 0, 0, 1]],
    [
      [15, 1, 1, 1],
      [15, 2, 3, 1],
    ],
    [[16, 2, 3, 1]],
    Array(9).fill([15, 2, 3, 1]),
  ]) {
    assert.equal(
      validatedActivity(
        { ...data, motion: { sent: 15, points } },
        undefined,
        "editor",
      ).motion,
      undefined,
    );
  }
}
console.log(
  "Collaborator colors, contrast, Gather roles and bounded motion samples passed",
);

// No inherited credentials or mail transport in this process.
for (const name of Object.keys(process.env))
  if (
    /^(?:VERCEL|DATABASE_URL|NEON_AUTH_|SMTP_|MAIL_FROM|GOOGLE_|OPENAI_|OBJECTIFY_(?!TEST))/.test(
      name,
    )
  )
    delete process.env[name];
const { default: unconfigured } = await import("../api/server.mjs");
const site = siteFiles("dist-live");
assert(site.has("/index.html") && site.has("/sw.js"));
assert(site.has("/robots.txt"));
assert.equal(
  (await readFile("dist-live/robots.txt", "utf8")).trim(),
  "User-agent: *\nDisallow: /",
);
assert.match(
  await readFile("dist-live/index.html", "utf8"),
  /<meta name="robots" content="noindex, nofollow, noarchive"/,
);
assert.match(hostedHeaders["X-Robots-Tag"], /\bnoindex\b/);
const config = JSON.parse(await readFile("vercel.json", "utf8"));
// Vercel traces .mjs but the original .ts files must also be shipped
// for the native Node loader used by API modules.
const included = config.functions["api/server.mjs"].includeFiles
  .slice(1, -1)
  .split(",");
for (const name of [
  "changes.ts",
  "identity.ts",
  "modelSchema.ts",
  "collaboration/countRanges.ts",
])
  assert(included.includes(name), "Missing server module " + name);
const deployed = Object.fromEntries(
  config.headers
    .find((rule) => rule.source === "/(.*)")
    .headers.map((h) => [h.key, h.value]),
);
assert.deepEqual(deployed, hostedHeaders);
const probes = [
  "/.env",
  "/.env.local",
  "/.git/HEAD",
  "/git/config",
  "/.vercel/project.json",
  "/.objectify-live/collaboration.sqlite",
  "/agents/.env",
  "/%2egit/config",
  "/assets/app.js.map",
];
for (const path of probes) {
  assert(!safePath(path));
  assert(!site.has(path));
}
const directory = await mkdtemp(join(tmpdir(), "objectify-files-"));
try {
  await writeFile(join(directory, ".env"), "fake fixture");
  assert.throws(() => siteFiles(directory));
  await rm(join(directory, ".env"));
  await symlink(join(directory, ".env"), join(directory, "index.html"));
  assert.throws(() => siteFiles(directory));
} finally {
  await rm(directory, { recursive: true, force: true });
}
const secure = neonConnection(
  "postgresql://user:test@ep-test.neon.tech/db?sslmode=disable",
);
assert.equal(secure.ssl.rejectUnauthorized, true);
assert.equal(secure.enableChannelBinding, true);
assert.throws(() => neonConnection("postgresql://user:test@example.test/db"));
unconfigured.listen(0, "127.0.0.1");
await once(unconfigured, "listening");
try {
  const response = await fetch(
    "http://127.0.0.1:" + unconfigured.address().port + "/api/session",
    { method: "POST" },
  );
  assert.equal(response.status, 503);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert(!(await response.text()).includes("inbox"));
} finally {
  unconfigured.close();
}
console.log(
  "Asset allowlist, deployment headers, TLS and unconfigured hosted API passed",
);

// Exercise the hosted entry point with no session, external traffic or mail.
const pilot = {
  VERCEL_ENV: "preview",
  VERCEL_URL: "deployment.example.test",
  OBJECTIFY_ORIGIN: "https://test.ooux.design",
  OBJECTIFY_BETA_ADMIN: "pilot@example.test",
  DATABASE_URL: "postgresql://user:test@ep-test-pooler.neon.tech/db",
  DATABASE_URL_UNPOOLED: "postgresql://user:test@ep-test.neon.tech/db",
  NEON_AUTH_BASE_URL:
    "https://ep-test.neonauth.us-east-1.aws.neon.tech/db/auth",
};
Object.assign(process.env, pilot);
const { default: hosted } = await import("../api/server.mjs?pilot");
for (const key of Object.keys(pilot)) delete process.env[key];
hosted.listen(0, "127.0.0.1");
await once(hosted, "listening");
function pilotRequest(
  path,
  host = "test.ooux.design",
  origin = pilot.OBJECTIFY_ORIGIN,
) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port: hosted.address().port,
        path,
        method: "POST",
        headers: {
          Host: host,
          Origin: origin,
          "Content-Type": "application/json",
        },
      },
      async (res) => {
        let body = "";
        for await (const chunk of res) body += chunk;
        resolve({ status: res.statusCode, body });
      },
    );
    req.on("error", reject);
    req.end("{}");
  });
}
try {
  const response = await pilotRequest("/api/session");
  assert.equal(response.status, 200);
  assert.deepEqual(JSON.parse(response.body), {
    local: false,
    manualInvites: true,
    providers: [],
  });
  assert.equal(
    (await pilotRequest("/api/session", pilot.VERCEL_URL)).status,
    403,
  );
  assert.equal(
    (await pilotRequest("/api/session", undefined, "https://app.ooux.design"))
      .status,
    403,
  );
  for (const path of ["/api/admin/overview", "/api/library", "/api/access"])
    assert.equal((await pilotRequest(path)).status, 401);
} finally {
  hosted.close();
}
console.log("Beta domain, sign-in mode and private access checks passed");

const pg = !!process.env.OBJECTIFY_TEST_SOCKET;
const drop = pg && (await temporaryDatabase());
const stores = pg ? [testStore(), testStore()] : [sqlite(":memory:")];
const servers = [];
const sockets = [];
const owner = "owner@example.test",
  reader = "other@example.test";
const id = randomUUID();
const model = {
  title: "Private",
  objects: [],
  frames: [],
  links: [],
  sections: [],
  tables: {
    defaultsSeeded: true,
    agents: [],
    attributes: [],
    actions: [],
    views: [],
    roles: [],
    sections: [],
    columns: [],
  },
};
let membershipReads = 0,
  notifications = 0;
async function start(store, index) {
  const sql = store.sql,
    broadcast = store.broadcast;
  store.sql = (query) => {
    if (query.includes("FROM presence l JOIN sessions")) membershipReads++;
    return sql(query);
  };
  store.broadcast = async (event) => {
    notifications++;
    await broadcast?.(event);
  };
  const port = 24000 + Math.floor(Math.random() * 16000);
  const origin = "http://127.0.0.1:" + port;
  const app = application({ store, origin });
  app.server.listen(port, "127.0.0.1");
  await once(app.server, "listening");
  servers.push({ ...app, origin, index });
}
function post(app, action, data = {}, cookie = "", origin = app.origin) {
  return fetch(app.origin + "/api/" + action, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
      Cookie: cookie,
    },
    body: JSON.stringify(data),
  });
}
async function challenge(server, email) {
  const response = await post(server, "code", { email });
  assert.equal(response.status, 200);
  const { challenge } = await response.json();
  const code = server.account
    .inbox()
    .find((m) => m.email === email && m.text.match(/^\d{6}/))
    .text.slice(0, 6);
  return { code, challenge };
}
function cookie(response) {
  const header = response.headers.get("set-cookie");
  assert.match(header, /HttpOnly; SameSite=Lax; Path=\//);
  return header.split(";")[0];
}
function ws(server, token, origin = server.origin) {
  const socket = new WebSocket(
    server.origin.replace("http:", "ws:") + "/live/" + id,
    { origin, headers: { Cookie: token } },
  );
  sockets.push(socket);
  return socket;
}
function frame(socket, match) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(Error("Expected a live frame")),
      6000,
    );
    function receive(data) {
      const value = JSON.parse(data);
      if (!match(value)) return;
      clearTimeout(timeout);
      socket.off("message", receive);
      resolve(value);
    }
    socket.on("message", receive);
  });
}
function write(socket, revision, before, value) {
  socket.send(
    JSON.stringify({
      type: "edit",
      revision,
      tx: randomUUID(),
      ops: [{ path: ["title"], before, value }],
    }),
  );
}
try {
  for (const [i, store] of stores.entries()) await start(store, i);
  if (pg) {
    const privileges = await stores[0]
      .sql(
        `SELECT
      has_schema_privilege(current_user,'public','CREATE') AS ddl,
      has_table_privilege(current_user,'projects','DELETE') AS erase,
      has_table_privilege(current_user,'identities','UPDATE') AS relink`,
      )
      .get();
    assert.deepEqual(privileges, { ddl: false, erase: false, relink: false });
  }
  const a = servers[0],
    b = servers.at(-1);
  assert.equal(
    (await post(a, "session", {}, "", "https://other.invalid")).status,
    403,
  );
  assert.equal(
    (await post(a, "session", { text: "x".repeat(24000) })).status,
    413,
  );
  for (const path of probes) {
    const response = await fetch(a.origin + path);
    assert.equal(response.status, 404);
    assert.match(response.headers.get("cache-control"), /no-store/);
  }
  assert.equal((await post(a, "admin/users")).status, 401);
  const first = await challenge(a, owner);
  const login = await Promise.all([
    post(a, "verify", first),
    post(b, "verify", first),
  ]);
  assert.deepEqual(login.map((r) => r.status).sort(), [200, 401]);
  const admin = cookie(login.find((r) => r.ok));
  const attempt = await challenge(a, reader);
  for (let i = 0; i < 5; i++) {
    const response = await post(i % 2 ? a : b, "verify", {
      ...attempt,
      code: attempt.code === "000000" ? "000001" : "000000",
    });
    assert.equal(response.status, 401);
  }
  assert.equal((await post(b, "verify", attempt)).status, 401);
  const guest = cookie(await post(b, "verify", await challenge(a, reader)));
  assert.equal((await post(a, "create", { id, model }, admin)).status, 200);
  assert.equal((await post(b, "access", { id }, guest)).status, 403);
  const rejected = ws(a, admin, "https://other.invalid");
  const [error] = await once(rejected, "error");
  assert.match(error.message, /403/);
  assert.equal(
    (await post(a, "invite", { id, email: reader, role: "editor" }, admin))
      .status,
    200,
  );
  const edit = ws(b, guest);
  await frame(edit, (m) => m.type === "snapshot");
  const live = ws(a, admin);
  await frame(live, (m) => m.type === "snapshot");
  const moving = frame(edit, (m) => m.type === "activity");
  live.send(
    JSON.stringify({
      type: "activity",
      email: reader,
      cursor: { x: 9, y: -3 },
      camera: { x: 0, y: 0, zoom: 400 },
      spotlight: "invalid",
      action: { kind: "move", id: "missing", x: 0, y: 1 },
    }),
  );
  const pointer = await moving;
  assert.equal(pointer.email, owner);
  assert.deepEqual(pointer.data, { cursor: { x: 9, y: -3 } });
  membershipReads = notifications = 0;
  for (let x = 1; x <= 10; x++) {
    const delivered = frame(
      edit,
      (m) => m.type === "activity" && m.data.cursor?.x === x,
    );
    const pointerMotion = { sent: x * 72, points: [[x * 72, x, 4, 0]] };
    live.send(
      JSON.stringify({ type: "activity", cursor: { x, y: 4 }, pointerMotion }),
    );
    assert.deepEqual((await delivered).data.pointerMotion, pointerMotion);
  }
  console.log(
    "10 cursor packets,",
    membershipReads,
    "membership reads,",
    notifications,
    "cross-worker notifications",
  );
  assert.ok(membershipReads < 5);
  assert.equal(notifications, pg ? 10 : 0);
  if (pg) {
    const store = stores[0];
    const send = store.broadcast;
    const slow = Promise.withResolvers();
    const started = Promise.withResolvers();
    store.broadcast = async (packet) => {
      if (packet.data.cursor?.x === 11) {
        started.resolve();
        await slow.promise;
      }
      await send(packet);
    };
    const old = frame(edit, (m) => m.data?.cursor?.x === 11);
    const fresh = frame(edit, (m) => m.data?.cursor?.x === 12);
    live.send(JSON.stringify({ type: "activity", cursor: { x: 11, y: 3 } }));
    await started.promise;
    live.send(JSON.stringify({ type: "activity", cursor: { x: 12, y: 3 } }));
    try {
      const newer = await fresh;
      slow.resolve();
      assert.ok(newer.seq > (await old).seq);
      console.log(
        "A stalled cross-worker notification did not block a fresh position",
      );
    } finally {
      slow.resolve();
      store.broadcast = send;
    }
  }
  assert.equal((await stores[0].load(id)).revision, 1);
  const received = frame(edit, (m) => m.revision === 2);
  write(live, 1, "Private", "Team");
  assert.equal((await received).type, "edit");
  const next = frame(live, (m) => m.revision === 3);
  write(edit, 2, "Team", "Edited");
  assert.equal((await next).type, "edit");
  const demoted = frame(edit, (m) => m.type === "role" && m.role === "viewer");
  assert.equal(
    (await post(a, "role", { id, email: reader, role: "viewer" }, admin))
      .status,
    200,
  );
  await demoted;
  const passive = frame(live, (m) => m.type === "activity");
  edit.send(
    JSON.stringify({
      type: "activity",
      cursor: { x: 1, y: 2 },
      laser: true,
      camera: { x: 21, y: 19, zoom: 1.5 },
      action: {
        kind: "create",
        id: randomUUID(),
        x: 2,
        y: 8,
        name: "blocked",
        definition: "",
      },
    }),
  );
  assert.deepEqual((await passive).data, {
    cursor: { x: 1, y: 2 },
    laser: true,
    camera: { x: 21, y: 19, zoom: 1.5 },
  });
  const denied = frame(edit, (m) => m.type === "role");
  write(edit, 3, "Edited", "Blocked");
  assert.equal((await denied).role, "viewer");
  const client = randomUUID();
  const read = { id, client, as: reader, revision: 3 };
  const view = await (await post(b, "sync", read, guest)).json();
  assert.equal(view.frames[0].role, "viewer");
  const previewWatch = await post(b, "sync", { ...read, watch: true }, guest);
  assert.equal(previewWatch.status, 200);
  const stream = previewWatch.body
    .pipeThrough(new TextDecoderStream())
    .getReader();
  const line = async () => {
    let buffer = "";
    while (!buffer.includes("\n")) {
      const chunk = await stream.read();
      assert(!chunk.done);
      buffer += chunk.value;
    }
    return JSON.parse(buffer.split("\n")[0]);
  };
  assert.equal((await line()).type, "ready");
  const sender = { id, client: randomUUID(), as: owner, revision: 3 };
  await (await post(a, "sync", sender, admin)).json();
  const publish = {
    ...sender,
    seq: 1,
    activity: { cursor: { x: 72, y: -25 }, email: reader },
  };
  assert.equal((await post(a, "sync", publish, admin)).status, 200);
  const previewUpdate = await line();
  assert.equal(previewUpdate.email, owner);
  assert.deepEqual(previewUpdate.data, { cursor: { x: 72, y: -25 } });
  assert.equal((await stores[0].load(id)).revision, 3);
  const viaFallback = frame(
    live,
    (m) => m.type === "activity" && m.email === reader,
  );
  assert.equal(
    (
      await post(
        b,
        "sync",
        {
          ...read,
          seq: 2,
          activity: {
            cursor: { x: 9, y: 4 },
            action: { kind: "record", id: "missing" },
          },
        },
        guest,
      )
    ).status,
    200,
  );
  assert.deepEqual((await viaFallback).data, { cursor: { x: 9, y: 4 } });
  await stream.cancel();
  await post(a, "sync", { ...sender, leave: true }, admin);
  assert.equal(
    view.frames.some((f) => f.type === "people"),
    false,
  );
  assert.equal(
    (
      await post(
        a,
        "sync",
        {
          ...read,
          tx: randomUUID(),
          stamp: view.stamp,
          role: "owner",
          ops: [{ path: ["title"], before: "Edited", value: "Forbidden" }],
        },
        guest,
      )
    ).status,
    403,
  );
  assert.equal((await post(b, "sync", read, admin)).status, 401);
  assert.equal(
    (
      await post(
        b,
        "unshare",
        { id, as: reader, revision: 3, to: randomUUID() },
        guest,
      )
    ).status,
    403,
  );
  const closed = once(edit, "close");
  assert.equal(
    (await post(a, "remove", { id, email: reader }, admin)).status,
    200,
  );
  assert.equal((await closed)[0], 4403);
  assert.equal(
    (await post(b, "sync", { ...read, watch: true }, guest)).status,
    403,
  );
  assert.equal(
    (await post(b, "sync", { ...read, seq: 3, activity: {} }, guest)).status,
    403,
  );
  assert.equal((await post(b, "access", { id }, guest)).status, 403);
  assert.equal((await stores[0].load(id)).model.title, "Edited");
  // Keep the first model open for the logout test. Retire another model
  // while both transports are connected to a different worker.
  const other = randomUUID(),
    to = randomUUID();
  assert.equal(
    (await post(a, "create", { id: other, model }, admin)).status,
    200,
  );
  assert.equal(
    (
      await post(
        a,
        "invite",
        { id: other, email: reader, role: "editor" },
        admin,
      )
    ).status,
    200,
  );
  const peer = new WebSocket(
    b.origin.replace("http:", "ws:") + "/live/" + other,
    {
      origin: b.origin,
      headers: { Cookie: guest },
    },
  );
  sockets.push(peer);
  await frame(peer, (m) => m.type === "snapshot");
  const update = { id: other, as: owner, revision: 1, to };
  const prepare = async () =>
    (await (await post(a, "prepare-local", update, admin)).json()).stamp;
  const stale = await prepare();
  assert.equal(
    (
      await post(
        b,
        "save-version",
        { id: other, revision: 1, details: { name: "V1", note: "" } },
        guest,
      )
    ).status,
    200,
  );
  assert.equal(
    (await post(a, "unshare", { ...update, stamp: stale }, admin)).status,
    409,
  );
  const stamp = await prepare();
  const watch = {
    ...read,
    id: other,
    client: randomUUID(),
    revision: 1,
    role: "editor",
  };
  const initial = await (await post(b, "sync", watch, guest)).json();
  const pending = post(b, "sync", { ...watch, stamp: initial.stamp }, guest);
  const stopped = once(peer, "close");
  assert.equal(
    (await post(a, "unshare", { ...update, stamp }, admin)).status,
    200,
  );
  assert.equal((await pending).status, 403);
  assert.equal((await stopped)[0], 4403);
  assert.equal(
    (await (await post(b, "move-status", update, admin)).json()).moved,
    true,
  );
  assert.equal(
    (
      await (
        await post(b, "move-status", { ...update, as: reader }, guest)
      ).json()
    ).moved,
    false,
  );
  assert.equal((await post(a, "access", { id: other }, admin)).status, 403);
  assert.equal((await post(b, "versions", { id: other }, guest)).status, 403);
  assert.equal((await post(a, "access", { id }, admin)).status, 200);
  const signedOut = once(live, "close");
  assert.equal((await post(b, "logout", {}, admin)).status, 200);
  assert.equal((await signedOut)[0], 4403);
  assert.equal((await post(a, "access", { id }, admin)).status, 401);
  for (let i = 0; i < 6; i++)
    assert.equal(
      (await post(i % 2 ? a : b, "code", { email: "limited@example.test" }))
        .status,
      200,
    );
  assert.equal(
    (await post(b, "code", { email: "limited@example.test" })).status,
    429,
  );
  console.log(
    pg ? "Two Postgres workers" : "SQLite",
    "passed origin, OTP, throttling, write, downgrade, revocation and session checks",
  );
} finally {
  for (const socket of sockets) socket.terminate();
  for (const app of servers) {
    app.server.close();
    await app.shutdown();
  }
  for (const store of stores) await store.close();
  if (drop) await drop();
}
