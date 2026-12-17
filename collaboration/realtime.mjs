import { validatedActivity } from "./activity.mjs";
import { identityColors } from "../identity.ts";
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
  const streams = new Map();
  function liveRoom(id) {
    let room = rooms.get(id);
    if (!room) {
      room = {
        id,
        peers: new Set(),
        streams: new Set(),
        connections: 0,
        generation: 0,
        queue: Promise.resolve(),
      };
      rooms.set(id, room);
    }
    return room;
  }
  function release(room) {
    if (!room.connections && !room.streams.size && rooms.get(room.id) === room)
      rooms.delete(room.id);
    stopListening();
  }
  let unlisten;
  let idle;
  function stopListening() {
    if (sockets.clients.size || waiting.size || streams.size) return;
    unlisten?.();
    unlisten = undefined;
  }
  function wake(id, notice) {
    for (const waiter of waiting.values())
      if (!id || waiter.id === id) waiter.finish(notice);
  }
  function invalidate(room) {
    room.generation++;
    room.routes = undefined;
  }
  function disconnect(test, reason, code = 4403) {
    for (const room of rooms.values()) invalidate(room);
    for (const ws of sockets.clients) if (test(ws)) ws.close(code, reason);
    for (const waiter of waiting.values()) if (test(waiter)) waiter.finish();
    for (const stream of streams.values()) if (test(stream)) stream.res.end();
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
      CASE WHEN l.expires<s.expires THEN l.expires ELSE s.expires END AS expiry,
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

  function roster(people, role) {
    const { online, owner, members } = people;
    const colors = identityColors([owner, ...members.map((m) => m.email)]);
    const participants = online.map((email) => ({
      email,
      color: colors[email],
      role:
        email === owner
          ? "owner"
          : members.find((m) => m.email === email)?.role,
    }));
    return role === "viewer"
      ? { type: "presence", participants }
      : { type: "people", ...people, participants, colors };
  }

  // Only coordinates can use the short-lived routing table. Edits, text,
  // invitations, selections and HTTP requests always recheck permissions.
  // Presence, session and membership notifications invalidate it immediately.
  function routes(room, rows, started) {
    const members = new Map();
    let until = started + 1000;
    for (const row of rows) {
      if (!row.role) continue;
      until = Math.min(until, row.expiry);
      members.set(row.id, row);
    }
    room.routes = { members, until };
    return members;
  }
  function coordinatesOnly(data) {
    return (
      !data.action &&
      !data.selected &&
      !data.spotlight &&
      !data.gather &&
      !data.holding
    );
  }

  // Postgres is only needed to reach listeners on a different worker.
  function needsBroadcast(room, members, source) {
    if (!store.broadcast) return false;
    const remote = new Set(members.keys());
    remote.delete(source);
    if (room) {
      for (const peer of room.peers)
        if (peer.readyState === WebSocket.OPEN) remote.delete(peer.key);
      for (const stream of room.streams)
        if (!stream.res.writableEnded) remote.delete(stream.key);
    }
    return remote.size > 0;
  }

  // Allow a newer position past one slow notification, but keep at most
  // one unsent packet per socket when Postgres is busy. Peers ignore older
  // sequence numbers even when the notifications arrive out of order.
  async function forward(room, packet) {
    room.forwarding ??= new Map();
    const { key } = packet;
    const queue = room.forwarding.get(key) ?? { pending: 0 };
    if (queue.pending >= 2) {
      queue.latest = packet;
      return;
    }
    room.forwarding.set(key, queue);
    queue.pending++;
    do {
      await store.broadcast(packet).catch(() => {});
      packet = queue.latest;
      queue.latest = undefined;
    } while (packet);
    if (!--queue.pending) room.forwarding.delete(key);
  }

  // Coalesce by connection outside the document commit queue.
  function relay(event, local = false, currentMembers) {
    const room = rooms.get(event.id);
    if (!room || !(room.peers.size || room.streams.size)) return;
    room.activity ??= new Map();
    const prior = room.activity.get(event.key);
    if (!prior || prior.event.seq < event.seq)
      room.activity.set(event.key, { event, local });
    if (room.sending) return;
    room.sending = true;
    void (async () => {
      try {
        while (room.activity.size && (room.peers.size || room.streams.size)) {
          const started = Date.now();
          const generation = room.generation;
          let members;
          if (currentMembers) {
            members = currentMembers;
            currentMembers = undefined;
          } else if (
            room.routes?.until > started &&
            Array.from(room.activity.values()).every(
              ({ event }) =>
                coordinatesOnly(event.data) &&
                room.routes.members.has(event.key),
            )
          ) {
            members = room.routes.members;
          } else {
            const rows = await authorized(room.id);
            // Never repopulate a route that was revoked during an async read.
            if (room.generation !== generation) continue;
            members = routes(room, rows, started);
          }
          // HTTP-only workers do not run the socket snapshot loop. Validate
          // targets against the current revision before delivering any preview.
          const revision = members.values().next().value?.revision;
          if (
            revision !== undefined &&
            !room.peers.size &&
            room.doc?.revision !== revision &&
            Array.from(room.activity.values()).some(
              ({ event }) => event.data.action || event.data.selected,
            )
          ) {
            const doc = await store.load(room.id);
            if (!room.peers.size) room.doc = doc;
            continue;
          }
          const batch = [...room.activity.values()];
          room.activity.clear();
          for (const { event, local } of batch) {
            const sender = members.get(event.key);
            if (!sender) continue;
            // Incoming socket coordinates were already size-checked and
            // sanitized. Revalidate remote data and role-sensitive fields.
            const data =
              local && coordinatesOnly(event.data)
                ? event.data
                : validatedActivity(event.data, room.doc?.model, sender.role);
            if (
              event.revision !== sender.revision ||
              room.doc?.revision !== sender.revision
            )
              delete data.action;
            const packet = { ...event, data };
            if (local && needsBroadcast(room, members, event.key))
              void forward(room, packet);
            const frame = JSON.stringify({
              type: "activity",
              email: sender.email,
              ...packet,
            });
            for (const stream of room.streams) {
              const member = members.get(stream.key);
              if (member?.email !== stream.email) {
                stream.res.end();
                continue;
              }
              if (
                stream.key !== event.key &&
                !stream.res.writableEnded &&
                !stream.res.writableNeedDrain
              )
                stream.res.write(frame + "\n");
            }
            for (const peer of room.peers) {
              const member = members.get(peer.key);
              if (
                !member ||
                member.email !== peer.email ||
                peer.key === event.key ||
                peer.bufferedAmount > 65536 ||
                peer.expires <= Date.now()
              )
                continue;
              if (peer.readyState === WebSocket.OPEN) peer.send(frame);
            }
          }
        }
      } catch {
        room.activity.clear();
      } finally {
        room.sending = false;
      }
    })();
  }
  function incoming(room, ws, raw) {
    let data;
    try {
      data = JSON.parse(raw.toString());
    } catch {
      return false;
    }
    if (data?.type !== "activity") return false;
    if (
      !room.peers.has(ws) ||
      !room.doc ||
      !ws.role ||
      ++ws.activityCount > 32 ||
      ws.expires <= Date.now()
    )
      return true;
    relay(
      {
        id: room.id,
        key: ws.key,
        seq: ++ws.sequence,
        revision: ws.revision,
        data: validatedActivity(data, room.doc.model, ws.role),
      },
      true,
    );
    return true;
  }

  // Even notifications that arrive after a missed revocation are harmless.
  // Only a currently authenticated member gets frames, including on reconnect.
  async function sync(room, versions = false) {
    if (!room.peers.size) return;
    const { id, generation } = room;
    const started = Date.now();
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
    if (room.generation === generation) routes(room, state.rows, started);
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
      const message = roster(state.people, role);
      message.connections = state.rows
        .filter((r) => r.role)
        .map((r) => r.id)
        .sort();
      const people = JSON.stringify(message);
      if (ws.people !== people) {
        emit(ws, message);
        ws.people = people;
      }
      if (role === "viewer") continue;
      if (versions) emit(ws, { type: "versions" });
    }
  }
  function refresh(notice) {
    if (notice === "sessions") {
      for (const room of rooms.values()) invalidate(room);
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
    if (room) {
      invalidate(room);
      return enqueue(room, () => sync(room, versions));
    }
  }
  function listen() {
    clearTimeout(idle);
    if (unlisten || !store.listen) return;
    unlisten = store.listen(
      refresh,
      () => {
        unlisten = undefined;
        for (const room of rooms.values()) invalidate(room);
        // Reconnect from a new, authorized snapshot if the notification stream fails.
        for (const ws of sockets.clients) ws.terminate();
        for (const stream of streams.values()) stream.res.end();
        wake();
      },
      relay,
    );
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

  // The regular sync poll owns presence and revisions. This separate response
  // stays open across edits and carries only ephemeral newline-delimited frames.
  async function activityStream(res, id, key, user) {
    const room = liveRoom(id);
    const stream = { ...user, id, key, res };
    streams.get(key)?.res.end();
    streams.set(key, stream);
    room.streams.add(stream);
    listen();
    const closed = new Promise((resolve) => res.once("close", resolve));
    const timeout = setTimeout(() => res.end(), 120000);
    const heartbeat = setInterval(() => {
      if (!res.writableEnded && !res.writableNeedDrain) res.write("\n");
    }, 10000);
    try {
      res.writeHead(200, {
        "Content-Type": "application/x-ndjson",
        "Cache-Control": "private, no-store, no-transform",
        "X-Accel-Buffering": "no",
      });
      res.write('{"type":"ready"}\n');
      await closed;
    } finally {
      clearTimeout(timeout);
      clearInterval(heartbeat);
      room.streams.delete(stream);
      if (streams.get(key) === stream) streams.delete(key);
      release(room);
    }
  }

  const rates = new Map();
  async function httpActivity(res, body, user, key) {
    const { id, revision, seq, activity } = body;
    requireThat(
      !body.ops &&
        !body.leave &&
        Buffer.byteLength(JSON.stringify(body)) <= 5500,
    );
    const rows = await authorized(id);
    const member = rows.find((r) => r.id === key && r.email === user.email);
    requireThat(member?.role, 403);
    if (body.watch === true) {
      if (res.destroyed) return;
      return activityStream(res, id, key, user);
    }
    requireThat(
      activity &&
        typeof activity === "object" &&
        Number.isSafeInteger(seq) &&
        seq > 0,
    );
    const now = Date.now();
    let rate = rates.get(key);
    if (!rate || now - rate.start >= 1000) {
      rate = { start: now, count: 0 };
      rates.set(key, rate);
    }
    requireThat(++rate.count <= 32, 429);
    // A POST may land on a worker without any listeners. Strip untrusted
    // fields here and check target IDs again on each receiving worker.
    const data = validatedActivity(activity, undefined, member.role);
    if (revision !== member.revision) delete data.action;
    const packet = { id, key, revision, seq, data };
    const members = new Map(rows.filter((r) => r.role).map((r) => [r.id, r]));
    relay(packet, false, members);
    if (needsBroadcast(rooms.get(id), members, key))
      await store.broadcast(packet);
    return {};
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
    if (body.watch === true || body.activity !== undefined)
      return httpActivity(res, body, user, key);
    if (body.leave === true) {
      streams.get(key)?.res.end();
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
      const active = (await authorized(id)).filter((r) => r.role);
      const list = roster(await people(id, active), role);
      list.connections = active.map((r) => r.id).sort();
      const tag = createHash("sha256")
        .update(JSON.stringify([list, role, project.checkpoint]))
        .digest("hex");
      if (tag !== stamp) frames.push(list);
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
    const room = liveRoom(id);
    room.connections++;
    Object.assign(ws, {
      id,
      ...user,
      key: randomUUID(),
      alive: true,
      sequence: 0,
      activityCount: 0,
    });
    ws.on("error", () => ws.terminate());
    ws.on("pong", () => {
      ws.alive = true;
    });
    ws.on("close", () => {
      invalidate(room);
      enqueue(room, async () => {
        room.peers.delete(ws);
        room.connections--;
        release(room);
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
        count = ws.activityCount = 0;
        start = Date.now();
      }
      if (!binary && raw.length <= 4608 && incoming(room, ws, raw)) return;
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
        invalidate(room);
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
    for (const [key, rate] of rates)
      if (Date.now() - rate.start > 1000) rates.delete(key);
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
    for (const stream of streams.values()) stream.res.end();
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
