import { createServer } from "node:http";
import { createHash } from "node:crypto";
import nodemailer from "nodemailer";
import { requireThat, Problem } from "./store.mjs";
import { protect, safePath } from "./security.mjs";
import { realtime } from "./realtime.mjs";
import { auth, address } from "./auth.mjs";
import { neonOtp } from "./neon-otp.mjs";
import { beta } from "./beta.mjs";
import { administration } from "./admin.mjs";
import { geography } from "./geography.mjs";
import { oauth } from "./oauth.mjs";

export function application({
  origin,
  store,
  serve,
  vercel = false,
  neonAuthUrl,
}) {
  const { sql } = store;
  const secure = origin.startsWith("https://");
  const host = new URL(origin).host;
  const locations = geography(
    store,
    vercel ? undefined : process.env.OBJECTIFY_GEO_KEY,
    vercel && process.env.OBJECTIFY_LOCATION_STATS === "1",
  );
  const { SMTP_URL, MAIL_FROM } = process.env;
  if (
    (SMTP_URL && (!MAIL_FROM || neonAuthUrl)) ||
    ((secure || vercel) && !neonAuthUrl && !SMTP_URL) ||
    (vercel &&
      (!secure || !store.listen || serve || !process.env.OBJECTIFY_BETA_ADMIN))
  )
    throw Error("Incomplete mail or database settings.");
  function transport(value) {
    const url = new URL(value);
    if (!["smtp:", "smtps:"].includes(url.protocol) || !url.hostname)
      throw Error("Check the SMTP connection settings.");
    return nodemailer.createTransport({
      host: url.hostname,
      port: Number(url.port || (url.protocol === "smtps:" ? 465 : 587)),
      auth: url.username
        ? {
            user: decodeURIComponent(url.username),
            pass: decodeURIComponent(url.password),
          }
        : undefined,
      secure: url.protocol === "smtps:",
      requireTLS: true,
      tls: { rejectUnauthorized: true },
      disableFileAccess: true,
      disableUrlAccess: true,
      connectionTimeout: 6000,
      greetingTimeout: 6000,
      socketTimeout: 10000,
    });
  }
  const smtp = SMTP_URL ? transport(SMTP_URL) : null;
  const otp = neonAuthUrl ? neonOtp(neonAuthUrl, origin) : null;
  const account = auth(store, origin, smtp, otp);
  const access = beta(store, account, process.env.OBJECTIFY_BETA_ADMIN);
  const login = oauth(origin, store);
  const session = async (email) => ({
    email,
    local: account.local,
    manualInvites: Boolean(otp),
    providers: login.providers,
    ...(await access.flags(email)),
  });
  async function signIn(user, hash, res) {
    await account.signIn(user, hash, res);
    if (hash) disconnect((ws) => ws.hash === hash, "Session changed");
    return session(user.email);
  }
  const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;
  const endpoint = (req) => new URL(req.url, origin).pathname;
  const validHost = (req) =>
    req.headers.host === host &&
    (secure ||
      (!req.headers.forwarded &&
        !req.headers["x-forwarded-for"] &&
        !req.headers["x-forwarded-host"]));
  const sameSite = (req) => validHost(req) && req.headers.origin === origin;
  function requireRevision(body, doc) {
    requireThat(
      body.revision === doc.revision,
      409,
      "Someone edited this model. Reopen history and try again.",
    );
  }
  async function route(action, body, req, res) {
    const ip = vercel
      ? req.headers["x-vercel-forwarded-for"] || "unknown"
      : req.socket.remoteAddress;
    const { email, hash } = await account.identify(req);
    if (action === "session") return session(email);
    if (action === "oauth/start") {
      await account.limit("oauth:" + ip, 100);
      return login.start(body, res);
    }
    if (action === "code") return account.request(address(body.email), ip);
    if (action === "verify")
      return signIn({ email: await account.verify(body, ip) }, hash, res);
    if (action === "logout") {
      await account.signOut(email ? hash : undefined, res);
      if (email) disconnect((ws) => ws.hash === hash, "Signed out");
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
      return access.manage(action, email, body, ip);
    if (action === "library") {
      const { known = [] } = body;
      requireThat(
        Array.isArray(known) &&
          known.length <= 500 &&
          known.every((id) => typeof id === "string" && uuid.test(id)),
      );
      return {
        deleted: await store.deleted(known),
        items:
          await sql(`SELECT p.id,p.title,p.owner,p.revision,p.updated as updatedAt, COALESCE(m.role,'owner') AS role
          FROM projects p LEFT JOIN members m ON m.project=p.id AND m.email=?
          WHERE p.revision>0 AND (p.owner=? OR m.email IS NOT NULL) ORDER BY p.updated DESC`).all(
            email,
            email,
          ),
      };
    }
    const { id } = body;
    requireThat(typeof id === "string" && uuid.test(id));
    if (action === "sync") return live.poll(req, res, body, { email, hash });
    if (action === "invite") {
      await account.limit("invite:" + email, 50);
      await account.limit("recipient:" + id + address(body.email), 5);
    }
    if (action === "create" || action === "save-version")
      await account.limit("uploads:" + email, 60);
    const changed = ![
      "access",
      "create",
      "download",
      "people",
      "version",
      "versions",
      "prepare-local",
      "move-status",
    ].includes(action);
    const notice =
      (action === "delete"
        ? "deleted:"
        : action === "unshare"
          ? "closed:"
          : ["save-version", "edit-version"].includes(action)
            ? "versions:"
            : "") + id;
    const result = await store.write(async () => {
      const current = await account.identify(req);
      requireThat(current.email === email, 401, "Sign in again.");
      const value = await model(action, body, email, id);
      if (changed) await store.signal?.(notice);
      return value;
    }, id);
    if (changed) await live.refresh(notice);
    return result;
  }
  async function model(action, body, email, id) {
    if (action === "create") {
      await access.requireCreator(email);
      const creation = createHash("sha256")
        .update(JSON.stringify(body.model ?? {}))
        .digest("hex");
      await store.create(id, email, body.model, creation);
      return { id };
    }
    if (action === "unshare" || action === "move-status") {
      requireThat(
        body.as === email &&
          typeof body.to === "string" &&
          uuid.test(body.to) &&
          body.to !== id,
      );
      if (action === "move-status")
        return { moved: await store.moved(id, email, body.to) };
      await store.unshare(id, email, body);
      return { moved: true };
    }
    const ownerOnly = [
      "delete",
      "prepare-local",
      "invite",
      "role",
      "remove",
      "transfer",
      "restore",
      "edit-version",
    ].includes(action);
    const project = await store.access(id, email, ownerOnly);
    if (action === "delete") {
      requireThat(body.as === email && body.confirm === true);
      requireThat(
        body.revision === project.revision,
        409,
        "This model changed. Review it before deleting it.",
      );
      await store.retire(id, "deleted");
      return { deleted: true };
    }
    if (action === "access")
      return { email, owner: project.owner, role: project.role };
    if (action === "prepare-local") {
      requireThat(
        body.revision === project.revision,
        409,
        "Wait for the newest changes to sync and try again.",
      );
      return store.manifest(id, project.revision);
    }
    requireThat(
      project.role !== "viewer",
      403,
      "You have view-only access to this model.",
    );
    if (action === "download") return store.load(id);
    if (action === "people") return live.people(id);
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
          (
            await sql(
              "UPDATE members SET role=? WHERE project=? AND email=?",
            ).run(role, id, to)
          ).changes,
          404,
          "This person no longer has access.",
        );
        return {};
      }
      await access.requireCreator(email);
      const prior = await store.member(id, to);
      requireThat(
        !prior || (!prior.joined && prior.role === role),
        409,
        "This person already has access. Change their role under People with access.",
      );
      // The preview grants access by address. Owners deliver the link. With
      // SMTP configured, a failed invitation still rolls back the grant.
      await sql(
        "INSERT INTO members(project,email,role) VALUES(?,?,?) ON CONFLICT DO NOTHING",
      ).run(id, to, role);
      if (otp) return { manualInvites: true };
      await account.invite(to, email, id, role);
      return {};
    }
    if (action === "remove") {
      const to = address(body.email);
      requireThat(
        (
          await sql("DELETE FROM members WHERE project=? AND email=?").run(
            id,
            to,
          )
        ).changes,
        404,
        "This person no longer has access.",
      );
      return {};
    }
    if (action === "transfer") {
      const to = address(body.email);
      const member = await store.member(id, to);
      requireThat(member?.joined, 400, "The new owner must join first.");
      requireThat(
        member.role === "editor",
        403,
        "Make this viewer an editor before transferring ownership.",
      );
      requireThat(
        await access.canOwn(to),
        403,
        "This editor needs beta access to own a shared model. They can enter a code in Projects.",
      );
      await store.transfer(id, to);
      return {};
    }
    if (action === "versions") return { entries: await store.versions(id) };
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
        const doc = await store.load(id);
        requireRevision(body, doc);
        const saved = await store.write(() =>
          store.snapshot(id, doc, "named", name, note),
        );
        return saved;
      }
    }
    const v = body.version;
    requireThat(typeof v === "string" && uuid.test(v));
    const row = await sql(
      "SELECT * FROM versions WHERE projectId=? AND id=?",
    ).get(id, v);
    requireThat(row, 404, "This version has been removed.");
    if (action === "version") return { model: JSON.parse(row.model) };
    if (action === "edit-version") {
      if (body.details)
        await sql(
          "UPDATE versions SET kind='named',name=?,note=? WHERE id=?",
        ).run(body.details.name, body.details.note, v);
      else await sql("DELETE FROM versions WHERE id=?").run(v);
      return {};
    }
    if (action === "restore") {
      const doc = await store.load(id);
      requireRevision(body, doc);
      await store.commit(id, doc, JSON.parse(row.model));
      return {};
    }
    throw new Problem(404, "Unknown action.");
  }
  async function handle(req, res) {
    protect(res, secure);
    requireThat(safePath(req.url), 404, "Not found.");
    requireThat(validHost(req), 403);
    const path = endpoint(req);
    if (
      req.method === "GET" &&
      /^\/auth\/(google|chatgpt)\/callback$/.test(path)
    ) {
      const { hash } = await account.identify(req);
      const destination = await login.finish(req, res, (user) =>
        signIn(user, hash, res),
      );
      res.writeHead(303, { Location: destination });
      res.end();
      return;
    }
    if (path.startsWith("/api/")) {
      requireThat(
        req.method === "POST" &&
          sameSite(req) &&
          req.headers["content-type"] === "application/json",
        403,
      );
      const limit =
        path === "/api/create" || path === "/api/sync" ? store.limit : 24000;
      requireThat(!req.headers["content-encoding"], 415);
      requireThat(
        !req.headers["content-length"] ||
          Number(req.headers["content-length"]) <= limit,
        413,
        "The project is too large for sharing.",
      );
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
        await locations.record(req.headers);
        res.writeHead(204);
        res.end();
        return;
      }
      const result = await route(path.slice(5), body, req, res);
      if (res.headersSent || res.destroyed) return;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(result));
      return;
    }

    requireThat(serve, 404, "Not found.");
    return serve(req, res, path);
  }
  const server = createServer((req, res) =>
    handle(req, res).catch((err) => {
      if (!(err instanceof Problem)) console.error("Request failed");
      if (res.headersSent) {
        res.destroy();
        return;
      }
      res.writeHead(err instanceof Problem ? err.status : 500, {
        "Content-Type": "application/json",
      });
      res.end(
        JSON.stringify({
          error:
            err instanceof Problem
              ? err.message
              : "Unable to complete request.",
        }),
      );
    }),
  );

  const live = realtime({ server, store, account, sameSite, uuid });
  const { sockets, disconnect } = live;
  const admin = administration(
    store,
    account,
    access,
    sockets,
    disconnect,
    locations,
  );
  return { server, account, locations, shutdown: live.shutdown };
}
