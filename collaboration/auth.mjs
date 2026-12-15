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

export function auth(store, origin, smtp, otp) {
  const local = !smtp && !otp;
  const secure = origin.startsWith("https:");
  const name = (secure ? "__Host-" : "") + "objectify_session";
  const mailbox = [];
  const { sql } = store;
  const cookie = (token, seconds) =>
    name +
    "=" +
    token +
    "; HttpOnly; SameSite=Lax; Path=/; Max-Age=" +
    seconds +
    (secure ? "; Secure" : "");
  async function identify(req) {
    const token = req.headers.cookie
      ?.split(/; */)
      .find((c) => c.startsWith(name + "="))
      ?.slice(name.length + 1);
    if (!token || !/^[a-f0-9]{64}$/.test(token)) return {};
    const hash = digest(token);
    return {
      hash,
      ...(await sql(
        "SELECT email,expires FROM sessions WHERE hash=? AND expires>? AND NOT EXISTS (SELECT 1 FROM suspensions WHERE email=sessions.email)",
      ).get(hash, Date.now())),
    };
  }
  async function limit(key, cap) {
    const now = Date.now();
    const { attempts } = await sql(`INSERT INTO rate_limits VALUES(?,1,?)
      ON CONFLICT(hash) DO UPDATE SET
        attempts=CASE WHEN rate_limits.expires<=? THEN 1 ELSE rate_limits.attempts+1 END,
        expires=CASE WHEN rate_limits.expires<=? THEN excluded.expires ELSE rate_limits.expires END
      RETURNING attempts`).get(digest(key), now + ttl, now, now);
    requireThat(
      attempts <= cap,
      429,
      "Too many attempts. Try again in ten minutes.",
    );
  }
  async function clean() {
    const now = Date.now();
    await sql("DELETE FROM challenges WHERE expires<=? OR tries<=0").run(now);
    await sql("DELETE FROM oauth_pending WHERE expires<=?").run(now);
    await sql("DELETE FROM rate_limits WHERE expires<=?").run(now);
    await sql("DELETE FROM sessions WHERE expires<=?").run(now);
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
    await limit("address:" + ip, 60);
    await limit("mail:" + email, 6);
    await clean();
    const code = otp
      ? undefined
      : randomInt(1_000_000).toString().padStart(6, "0");
    const challenge = randomBytes(24).toString("hex");
    // Keep only a digest of the random browser challenge. A dump of this
    // table alone cannot be used to guess a six-digit code offline.
    await sql("INSERT INTO challenges VALUES(?,?,?,?,5)").run(
      digest(challenge),
      email,
      otp ? "neon-otp" : digest(challenge + code),
      Date.now() + ttl,
    );
    try {
      if (otp) await otp.request(email);
      else
        await send(
          email,
          "Your Objectify code",
          code +
            " is your one-time sign-in code. It expires in 10 minutes. If you didn't request it, ignore this message.",
        );
    } catch (err) {
      await sql("DELETE FROM challenges WHERE hash=?").run(digest(challenge));
      throw err;
    }
    return { challenge };
  }
  async function verify({ challenge, code }, ip) {
    await limit("verify:" + ip, 120);
    requireThat(
      typeof challenge === "string" && /^[a-f0-9]{48}$/.test(challenge),
      401,
      "Code expired. Request a new one.",
    );
    const hash = digest(challenge);
    // Spend a try even on failure. DELETE RETURNING grants exactly one winner
    // when two requests race to consume the same challenge.
    const item = await sql(
      "UPDATE challenges SET tries=tries-1 WHERE hash=? AND expires>? AND tries>0 RETURNING proof,email",
    ).get(hash, Date.now());
    requireThat(item, 401, "Code expired. Request a new one.");
    requireThat(
      typeof code === "string" &&
        /^\d{6}$/.test(code) &&
        (otp
          ? item.proof === "neon-otp" && (await otp.verify(item.email, code))
          : item.proof.length === 64 &&
            timingSafeEqual(
              Buffer.from(digest(challenge + code)),
              Buffer.from(item.proof),
            )),
      401,
      "Invalid code. Check the latest message or request a new code.",
    );
    return store.write(async () => {
      const used = await sql(
        "DELETE FROM challenges WHERE hash=? AND expires>? RETURNING email",
      ).get(hash, Date.now());
      requireThat(used, 401, "Code expired. Request a new one.");
      await sql("DELETE FROM challenges WHERE email=?").run(used.email);
      return used.email;
    }, "challenge:" + item.email);
  }
  async function signIn({ email, identity }, hash, res) {
    const token = randomBytes(32).toString("hex"),
      seconds = 7 * 86400;
    await store.write(async () => {
      if (await store.suspended(email)) throw new Suspended();
      await sql(
        "INSERT INTO accounts(email) VALUES(?) ON CONFLICT DO NOTHING",
      ).run(email);
      if (identity) {
        // Never reassign a subject or replace an existing provider link by email.
        const { issuer, client, subject } = identity;
        await sql(
          "INSERT INTO identities VALUES(?,?,?,?) ON CONFLICT DO NOTHING",
        ).run(issuer, client, subject, email);
        requireThat(
          (
            await sql(
              "SELECT email FROM identities WHERE issuer=? AND client=? AND subject=?",
            ).get(issuer, client, subject)
          )?.email === email,
          403,
          "Use an email code to sign in to this account.",
        );
      }
      await sql("DELETE FROM sessions WHERE expires<=? OR hash=?").run(
        Date.now(),
        hash ?? null,
      );
      await sql("INSERT INTO sessions VALUES(?,?,?)").run(
        digest(token),
        email,
        Date.now() + seconds * 1000,
      );
      if (hash) await store.signal?.("sessions");
    }, "account:" + email);
    res.appendHeader("Set-Cookie", cookie(token, seconds));
  }
  async function signOut(hash, res) {
    if (hash) {
      await sql("DELETE FROM sessions WHERE hash=?").run(hash);
      await store.signal?.("sessions");
    }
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
