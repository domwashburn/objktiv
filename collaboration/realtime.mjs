import { WebSocketServer, WebSocket } from "ws";
import { randomUUID, createHash } from "node:crypto";
import { applyChanges, ConcurrentEdit } from "../changes.ts";
import { requireThat, Problem, checked, maxBytes } from "./store.mjs";

const ttl = 45000;
function emit(ws, data) {
  if (ws.readyState !== WebSocket.OPEN) return;
  if (ws.bufferedAmount > maxBytes) return ws.terminate();
  ws.send(JSON.stringify(data));
}

export function realtime({ server, store, account, sameSite, uuid }) {
  const { sql } = store;
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: store.limit * 2 + 8192,
    perMessageDeflate: false,
  });
  const rooms = new Map();
  const waiting = new Map();
  let unlisten;
  let idle;
  function stopListening() {
    if (sockets.clients.size || waiting.size) return;
    unlisten?.();
    unlisten = undefined;
  }
  function wake(id, notice) {
    for (const waiter of waiting.values())
      if (!id || waiter.id === id) waiter.finish(notice);
  }
  function disconnect(test, reason, code = 4403) {
    for (const ws of sockets.clients) if (test(ws)) ws.close(code, reason);
    for (const waiter of waiting.values()) if (test(waiter)) waiter.finish();
  }

  // Process events in order on this worker. The database lock orders commits
  // across workers. A cached document can only be used at its exact revision.
  function enqueue(room, task, joining) {
    const result = room.queue.then(task);
    room.queue = result.catch((err) => {
      if (joining && !room.peers.has(joining)) {
        if (err instanceof Problem && err.status === 403)
          joining.close(4403, "Access removed");
        else if (err instanceof Problem && err.status === 429)
          joining.close(4403, "Close another shared tab before joining.");
        else joining.terminate();
        return;
      }
      console.error("Live synchronization interrupted");
      for (const peer of room.peers) peer.terminate();
    });
    return room.queue;
  }
  async function document(room, revision) {
    if (room.doc?.revision === revision) return room.doc;
    return store.load(room.id);
  }
  const authorized = (id) =>
    sql(`SELECT l.id, s.email, p.revision,
      CASE WHEN p.owner=s.email THEN 'owner' ELSE m.role END AS role
      FROM presence l JOIN sessions s ON s.hash=l.session JOIN projects p ON p.id=l.project
      LEFT JOIN members m ON m.project=p.id AND m.email=s.email
      WHERE l.project=? AND l.expires>? AND s.expires>? AND NOT EXISTS
      (SELECT 1 FROM suspensions b WHERE b.email=s.email)`).all(
      id,
      Date.now(),
      Date.now(),
    );

  async function people(id, rows) {
    const active = (rows ?? (await authorized(id))).filter((row) => row.role);
    return {
      ...(await store.members(id)),
      online: [...new Set(active.map((row) => row.email))].sort(),
    };
  }

  // Even notifications that arrive after a missed revocation are harmless.
  // Only a currently authenticated member gets frames, including on reconnect.
  async function sync(room, versions = false) {
    if (!room.peers.size) return;
    const { id } = room;
    const state = await store.write(async () => {
      const rows = await authorized(id);
      const members = rows.filter((row) => row.role);
      if (!members.length) return { rows };
      const { doc, ops } = await store.follow(
        id,
        room.doc,
        members[0].revision,
      );
      return { rows, doc, ops, people: await people(id, members) };
    }, id);
    room.doc = state.doc;
    for (const ws of room.peers) {
      const member = state.rows.find(
        (row) => row.id === ws.key && row.email === ws.email,
      );
      if (!member?.role || ws.expires <= Date.now()) {
        ws.close(4403, member ? "Access removed" : "Signed out");
        continue;
      }
      const { role } = member;
      if (ws.revision !== state.doc.revision) {
        if (
          state.ops &&
          ws.revision === state.doc.revision - 1 &&
          ws.role === role
        ) {
          emit(ws, {
            type: "edit",
            revision: state.doc.revision,
            ops: state.ops,
            tx: randomUUID(),
          });
        } else
          emit(ws, { type: "snapshot", email: ws.email, role, ...state.doc });
        ws.revision = state.doc.revision;
      } else if (role !== ws.role) emit(ws, { type: "role", role });
      ws.role = role;
      if (role === "viewer") {
        ws.people = undefined;
        continue;
      }
      const people = JSON.stringify(state.people);
      if (ws.people !== people) {
        emit(ws, { type: "people", ...state.people });
        ws.people = people;
      }
      if (versions) emit(ws, { type: "versions" });
    }
  }
  function refresh(notice) {
    if (notice === "sessions") {
      wake();
      return Promise.all(
        [...rooms.values()].map((room) => enqueue(room, () => sync(room))),
      );
    }
    if (notice.startsWith("deleted:")) {
      const id = notice.slice(8);
      disconnect(
        (peer) => peer.id === id,
        "This shared model was deleted.",
        4410,
      );
      return;
    }
    if (notice.startsWith("closed:")) {
      const id = notice.slice(7);
      disconnect(
        (peer) => peer.id === id,
        "Sharing stopped. This link is no longer active.",
      );
      return;
    }
    const versions = notice.startsWith("versions:");
    const id = versions ? notice.slice(9) : notice;
    wake(id, notice);
    const room = rooms.get(id);
    if (room) return enqueue(room, () => sync(room, versions));
  }
  function listen() {
    clearTimeout(idle);
    if (unlisten || !store.listen) return;
    unlisten = store.listen(refresh, () => {
      unlisten = undefined;
      // Reconnect from a new, authorized snapshot if the notification stream fails.
      for (const ws of sockets.clients) ws.terminate();
      wake();
    });
  }

  async function commit(id, doc, ops) {
    requireThat(Array.isArray(ops) && ops.length);
    const next = applyChanges(doc.model, ops);
    if (next === doc.model) return;
    checked(id, next);
    const accepted = await store.commit(id, doc, next, ops);
    await store.signal?.(id);
    return accepted;
  }

  // WebSocket upgrades can be blocked while ordinary HTTPS still works.
  // Wait for the same notifications without holding a database transaction.
  // Recheck the session and role under the project lock after every wake.
  async function poll(req, res, body, user) {
    const { id, client, revision, ops, tx, stamp } = body;
    requireThat(
      body.as === user.email &&
        typeof client === "string" &&
        uuid.test(client) &&
        Number.isSafeInteger(revision) &&
        revision >= 0,
    );
    const key =
      "http:" +
      createHash("sha256")
        .update(user.hash + id + client)
        .digest("hex");
    if (body.leave === true) {
      if ((await sql("DELETE FROM presence WHERE id=?").run(key)).changes) {
        await store.signal?.(id);
        await refresh(id);
      }
      return {};
    }
    if (ops !== undefined) requireThat(typeof tx === "string" && uuid.test(tx));
    const read = async () => {
      const current = await account.identify(req);
      requireThat(current.email === user.email, 401, "Sign in again.");
      const project = await store.access(id, user.email);
      const { role } = project;
      const frames = [];
      const now = Date.now();
      const joined = !(
        await sql("UPDATE presence SET expires=? WHERE id=? AND expires>?").run(
          now + ttl,
          key,
          now,
        )
      ).changes;
      if (joined) {
        await join(id, key, user);
      }
      let edited = false;
      if (ops !== undefined) {
        requireThat(
          role !== "viewer",
          403,
          "You have view-only access to this model.",
        );
        if (revision === project.revision) {
          try {
            const next = await commit(id, await store.load(id), ops);
            if (next) {
              edited = true;
              frames.push({ type: "edit", ops, revision: next.revision, tx });
            }
          } catch (e) {
            if (e instanceof ConcurrentEdit)
              throw new Problem(409, "This change could not be applied.");
            throw e;
          }
        }
      }
      if (
        !edited &&
        (revision !== project.revision || body.role !== role || !stamp)
      ) {
        const patch =
          stamp &&
          revision + 1 === project.revision &&
          body.role === role &&
          (await sql(
            "SELECT ops FROM edits WHERE project=? AND revision=?",
          ).get(id, project.revision));
        if (patch)
          frames.push({
            type: "edit",
            ops: JSON.parse(patch.ops),
            revision: project.revision,
            tx: randomUUID(),
          });
        else
          frames.push({
            type: "snapshot",
            role,
            email: user.email,
            ...(await store.load(id)),
          });
      }
      if (ops !== undefined && !edited) frames.push({ type: "retry" });
      const roster = role === "viewer" ? null : await people(id);
      const tag = createHash("sha256")
        .update(JSON.stringify([roster, role, project.checkpoint]))
        .digest("hex");
      if (roster && tag !== stamp) frames.push({ type: "people", ...roster });
      return { frames, stamp: tag, changed: joined || edited };
    };
    let finish;
    const event = new Promise((resolve) => {
      finish = resolve;
    });
    const waiter = { ...user, id, finish };
    waiting.get(key)?.finish();
    waiting.set(key, waiter);
    const ended = () => finish();
    res.once("close", ended);
    const timeout = setTimeout(ended, 11000);
    listen();
    try {
      let result = await store.write(read, id);
      if (!result.frames.length && result.stamp === stamp && !res.destroyed) {
        const notice = await event;
        if (res.destroyed) return {};
        result = await store.write(read, id);
        if (notice === "versions:" + id)
          result.frames.push({ type: "versions" });
      }
      if (result.changed) await refresh(id);
      return { frames: result.frames, stamp: result.stamp };
    } finally {
      clearTimeout(timeout);
      res.off("close", ended);
      if (waiting.get(key) === waiter) waiting.delete(key);
      if (!waiting.size && !sockets.clients.size && unlisten) {
        clearTimeout(idle);
        idle = setTimeout(stopListening, 3000);
        idle.unref();
      }
    }
  }

  async function edit(room, ws, raw) {
    if (ws.readyState !== WebSocket.OPEN) return;
    const { id } = room;
    try {
      const { type, revision, ops, tx } = JSON.parse(raw.toString());
      requireThat(
        type === "edit" &&
          typeof tx === "string" &&
          uuid.test(tx) &&
          Array.isArray(ops) &&
          ops.length &&
          Number.isSafeInteger(revision),
      );
      const { message, doc, peers } = await store.write(async () => {
        const peers = await authorized(id);
        const member = peers.find(
          (row) => row.id === ws.key && row.email === ws.email,
        );
        requireThat(member?.role, 403);
        if (member.role === "viewer")
          return { message: { type: "role", role: "viewer" } };
        if (revision !== member.revision) return { message: { type: "retry" } };
        const doc = await document(room, revision);
        const accepted = await commit(id, doc, ops);
        if (!accepted) return { message: { type: "retry" } };
        return { doc: accepted, peers };
      }, id);
      if (message) {
        if (message.type === "retry") await sync(room);
        return emit(ws, message);
      }
      room.doc = doc;
      wake(id);
      // Acknowledge only committed changes. Lagging clients get a fresh
      // snapshot instead of an out-of-order patch.
      let behind = false;
      for (const peer of room.peers) {
        const row = peers.find((p) => p.id === peer.key);
        if (!row?.role || peer.expires <= Date.now()) {
          peer.close(4403, "Access removed");
          continue;
        }
        if (peer.revision !== revision || row.role !== peer.role) {
          behind = true;
          continue;
        }
        emit(peer, { type: "edit", revision: doc.revision, ops, tx });
        peer.revision = doc.revision;
      }
      if (behind) await sync(room);
    } catch (e) {
      if (e.status === 403) return ws.close(4403, "Access removed");
      if (!(
        e instanceof Problem ||
        e instanceof ConcurrentEdit ||
        e instanceof SyntaxError
      ))
        return ws.terminate();
      emit(ws, {
        type: "conflict",
        message:
          e instanceof Problem
            ? e.message
            : "This change could not be applied.",
      });
    }
  }
  async function join(id, key, user) {
    await sql("DELETE FROM presence WHERE expires<=?").run(Date.now());
    const { n } = await sql(
      "SELECT count(*) AS n FROM presence WHERE session=?",
    ).get(user.hash);
    requireThat(n < 12, 429, "Close another shared tab before joining.");
    await sql("INSERT INTO presence VALUES(?,?,?,?)").run(
      key,
      id,
      user.hash,
      Date.now() + ttl,
    );
    await sql(
      "UPDATE members SET joined=? WHERE project=? AND email=? AND joined IS NULL",
    ).run(Date.now(), id, user.email);
    await store.signal?.(id);
  }
  function connect(ws, id, user) {
    const room = rooms.get(id) ?? {
      id,
      peers: new Set(),
      queue: Promise.resolve(),
    };
    rooms.set(id, room);
    room.connections = (room.connections ?? 0) + 1;
    Object.assign(ws, { id, ...user, key: randomUUID(), alive: true });
    ws.on("error", () => ws.terminate());
    ws.on("pong", () => {
      ws.alive = true;
    });
    ws.on("close", () => {
      enqueue(room, async () => {
        room.peers.delete(ws);
        if (--room.connections === 0 && rooms.get(id) === room)
          rooms.delete(id);
        stopListening();
        await sql("DELETE FROM presence WHERE id=?").run(ws.key);
        await store.signal?.(id);
        wake(id);
        await sync(room);
      });
    });
    let count = 0,
      start = Date.now(),
      pending = false;
    ws.on("message", (raw, binary) => {
      if (Date.now() - start > 1000) {
        count = 0;
        start = Date.now();
      }
      if (++count > 30 || binary || pending)
        return ws.close(1008, "Invalid message");
      pending = true;
      enqueue(room, () => edit(room, ws, raw)).finally(() => {
        pending = false;
      });
    });
    listen();
    enqueue(
      room,
      async () => {
        if (ws.readyState !== WebSocket.OPEN) return;
        await store.write(async () => {
          await store.access(id, user.email);
          await join(id, ws.key, user);
        }, id);
        wake(id);
        room.peers.add(ws);
        await sync(room);
      },
      ws,
    );
  }
  server.on("upgrade", async (req, socket, head) => {
    socket.on("error", () => socket.destroy());
    try {
      const id = req.url.split("/")[2];
      requireThat(
        sameSite(req) && uuid.test(id) && req.url === "/live/" + id,
        403,
      );
      const user = await account.identify(req);
      requireThat(user.email, 401);
      await store.access(id, user.email);
      sockets.handleUpgrade(req, socket, head, (ws) => connect(ws, id, user));
    } catch {
      socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    }
  });
  const pulse = setInterval(() => {
    for (const room of rooms.values())
      enqueue(room, async () => {
        for (const ws of room.peers) {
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
          await sql("UPDATE presence SET expires=? WHERE id=?").run(
            Date.now() + ttl,
            ws.key,
          );
        }
        await sync(room);
      });
  }, 15000);
  pulse.unref();
  server.on("close", () => {
    clearInterval(pulse);
    unlisten?.();
  });
  async function shutdown() {
    clearInterval(pulse);
    clearTimeout(idle);
    wake();
    unlisten?.();
    unlisten = undefined;
    const active = [...sockets.clients];
    for (const ws of active) ws.terminate();
    await Promise.all(
      [...rooms.values()].map(async (room) => {
        await room.queue;
        for (const ws of active.filter((ws) => ws.id === room.id))
          await sql("DELETE FROM presence WHERE id=?").run(ws.key);
        await store.signal?.(room.id);
      }),
    );
  }
  return { sockets, disconnect, refresh, shutdown, poll, people };
}
