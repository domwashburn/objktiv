import { WebSocketServer, WebSocket } from "ws";
import { randomUUID } from "node:crypto";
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
  let unlisten;
  function disconnect(test, reason) {
    for (const ws of sockets.clients) if (test(ws)) ws.close(4403, reason);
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
      const people = await store.members(id);
      return {
        rows,
        doc,
        ops,
        people: {
          ...people,
          online: [...new Set(members.map((row) => row.email))],
        },
      };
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
    if (notice === "sessions")
      return Promise.all(
        [...rooms.values()].map((room) => enqueue(room, () => sync(room))),
      );
    const versions = notice.startsWith("versions:");
    const room = rooms.get(versions ? notice.slice(9) : notice);
    if (room) return enqueue(room, () => sync(room, versions));
  }
  function listen() {
    if (unlisten || !store.listen) return;
    unlisten = store.listen(refresh, () => {
      unlisten = undefined;
      // Reconnect from a new, authorized snapshot if the notification stream fails.
      for (const ws of sockets.clients) ws.terminate();
    });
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
        const next = applyChanges(doc.model, ops);
        if (next === doc.model) return { message: { type: "retry" } };
        checked(id, next);
        const accepted = await store.commit(id, doc, next, ops);
        await store.signal?.(id);
        return { doc: accepted, peers };
      }, id);
      if (message) {
        if (message.type === "retry") await sync(room);
        return emit(ws, message);
      }
      room.doc = doc;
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
        if (!sockets.clients.size) {
          unlisten?.();
          unlisten = undefined;
        }
        await sql("DELETE FROM presence WHERE id=?").run(ws.key);
        await store.signal?.(id);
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
          await sql("DELETE FROM presence WHERE expires<=?").run(Date.now());
          const { n } = await sql(
            "SELECT count(*) AS n FROM presence WHERE session=?",
          ).get(user.hash);
          requireThat(n < 12, 429);
          await sql("INSERT INTO presence VALUES(?,?,?,?)").run(
            ws.key,
            id,
            user.hash,
            Date.now() + ttl,
          );
          await sql(
            "UPDATE members SET joined=? WHERE project=? AND email=? AND joined IS NULL",
          ).run(Date.now(), id, user.email);
          await store.signal?.(id);
        }, id);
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
  return { sockets, disconnect, refresh, shutdown };
}
