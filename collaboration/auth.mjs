import {
  randomBytes,
  randomInt,
  createHash,
  timingSafeEqual,
} from "node:crypto";
import { requireThat, Problem } from "./store.mjs";
const digest = (value) => createHash("sha256").update(value).digest("hex");
const ttl = 10 * 60 * 1000;
export class Suspended extends Problem {
  constructor() {
    super(403, "This account is suspended. Contact the administrator.");
  }
}
export function address(input) {
  const email = typeof input === "string" ? input.trim().toLowerCase() : "";
  requireThat(
    email.length <= 254 &&
      /^[a-z0-9._+%-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email),
    400,
    "Enter a valid email address.",
  );
  return email;
}

export function auth(store, origin, smtp) {
  const local = !smtp;
  const secure = origin.startsWith("https:");
  const name = (secure ? "__Host-" : "") + "objectify_session";
  const mailbox = [],
    codes = new Map(),
    limits = new Map();
  const cookie = (token, seconds) =>
    name +
    "=" +
    token +
    "; HttpOnly; SameSite=Lax; Path=/; Max-Age=" +
    seconds +
    (secure ? "; Secure" : "");
  function identify(req) {
    const token = req.headers.cookie
      ?.split(/; */)
      .find((c) => c.startsWith(name + "="))
      ?.slice(name.length + 1);
    if (!token) return {};
    const hash = digest(token);
    return {
      hash,
      ...store
        .sql(
          "SELECT email,expires FROM sessions WHERE hash=? AND expires>? AND NOT EXISTS (SELECT 1 FROM suspensions WHERE email=sessions.email)",
        )
        .get(hash, Date.now()),
    };
  }
  function limit(key, cap) {
    const now = Date.now();
    for (const [key, item] of limits) if (item.until < now) limits.delete(key);
    const item = limits.get(key) ?? { until: now + ttl, count: 0 };
    limits.set(key, item);
    requireThat(
      ++item.count <= cap,
      429,
      "Too many attempts. Try again in ten minutes.",
    );
  }
  async function send(email, subject, text) {
    if (local) {
      mailbox.unshift({ email, subject, text, at: Date.now() });
      mailbox.splice(60);
      return;
    }
    try {
      await smtp.sendMail({
        from: process.env.MAIL_FROM,
        to: email,
        subject,
        text,
        disableFileAccess: true,
        disableUrlAccess: true,
      });
    } catch {
      throw new Problem(
        502,
        "Email delivery failed. Check the mail settings and retry.",
      );
    }
  }
  async function request(email, ip) {
    limit("mail:" + email, 6);
    limit("address:" + ip, 60);
    for (const [key, item] of codes)
      if (item.expires <= Date.now()) codes.delete(key);
    const code = randomInt(1_000_000).toString().padStart(6, "0");
    const challenge = randomBytes(24).toString("hex");
    codes.set(challenge, {
      email,
      hash: digest(challenge + code),
      expires: Date.now() + ttl,
      tries: 5,
    });
    try {
      await send(
        email,
        "Your Objectify code",
        code +
          " is your one-time sign-in code. It expires in 10 minutes. If you didn't request it, ignore this message.",
      );
    } catch (err) {
      codes.delete(challenge);
      throw err;
    }
    return { challenge };
  }
  function verify(body) {
    const { challenge, code } = body,
      item = codes.get(challenge);
    requireThat(
      item && item.expires > Date.now(),
      401,
      "Code expired. Request a new one.",
    );
    if (--item.tries <= 0) codes.delete(challenge);
    requireThat(
      typeof code === "string" &&
        /^\d{6}$/.test(code) &&
        timingSafeEqual(
          Buffer.from(digest(challenge + code)),
          Buffer.from(item.hash),
        ),
      401,
      "Invalid code. Check the latest message or request a new code.",
    );
    for (const [key, other] of codes)
      if (other.email === item.email) codes.delete(key);
    return item.email;
  }
  function signIn({ email, identity }, hash, res) {
    const token = randomBytes(32).toString("hex"),
      seconds = 7 * 86400;
    const { sql } = store;
    store.write(() => {
      if (store.suspended(email)) throw new Suspended();
      sql("INSERT OR IGNORE INTO accounts(email) VALUES(?)").run(email);
      if (identity) {
        // Never reassign a subject or replace an existing provider link by email.
        const { issuer, client, subject } = identity;
        sql("INSERT OR IGNORE INTO identities VALUES(?,?,?,?)").run(
          issuer,
          client,
          subject,
          email,
        );
        requireThat(
          sql(
            "SELECT email FROM identities WHERE issuer=? AND client=? AND subject=?",
          ).get(issuer, client, subject)?.email === email,
          403,
          "Use an email code to sign in to this account.",
        );
      }
      sql("DELETE FROM sessions WHERE expires<=? OR hash=?").run(
        Date.now(),
        hash ?? null,
      );
      sql("INSERT INTO sessions VALUES(?,?,?)").run(
        digest(token),
        email,
        Date.now() + seconds * 1000,
      );
    });
    res.appendHeader("Set-Cookie", cookie(token, seconds));
  }
  function signOut(hash, res) {
    if (hash) store.sql("DELETE FROM sessions WHERE hash=?").run(hash);
    res.setHeader("Set-Cookie", cookie("", 0));
  }
  return {
    local,
    identify,
    request,
    verify,
    signOut,
    signIn,
    limit,
    inbox: () => mailbox.filter((m) => Date.now() - m.at < ttl),
    invite: (email, owner, id, role) => {
      const action = role === "viewer" ? "view" : "edit";
      return send(
        email,
        "Invitation to " + action + " in Objectify",
        owner +
          " invited you to " +
          action +
          " a private model. Open " +
          origin +
          "/p/" +
          id +
          " and sign in with " +
          email +
          ".",
      );
    },
  };
}
