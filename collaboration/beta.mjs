import { createHash, randomBytes, randomUUID } from "node:crypto";
import { address } from "./auth.mjs";
import { requireThat } from "./store.mjs";

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const digest = (code) => createHash("sha256").update(code).digest("hex");
const week = 7 * 24 * 60 * 60 * 1000;

export function beta(store, account, adminEmail) {
  const admin = adminEmail
    ? address(adminEmail)
    : account.local
      ? "owner@example.test"
      : undefined;
  const { sql, record } = store;
  function requireAdmin(email) {
    requireThat(
      email && email === admin,
      403,
      "Administrator access required.",
    );
  }
  async function canOwn(email) {
    return (
      !!email &&
      !(await store.suspended(email)) &&
      (email === admin ||
        !!(await sql("SELECT betaAt FROM accounts WHERE email=?").get(email))
          ?.betaAt)
    );
  }
  async function requireCreator(email) {
    requireThat(
      await canOwn(email),
      403,
      "Activate a beta invite code to start sharing models.",
    );
  }
  // Close an invitation in the same transaction as the account change. Only
  // unused codes have a hash. Historical entries keep the four-character hint.
  async function close(invite, actor, redeemed) {
    await sql("INSERT INTO beta_history VALUES (?,?,?,?,?)").run(
      invite.id,
      invite.tail,
      redeemed ? "Redeemed" : "Revoked",
      Date.now(),
      redeemed ? actor : null,
    );
    await record(actor, redeemed ? "redeem" : "revoke", invite.tail);
  }
  async function manage(action, email, body, ip) {
    if (action === "beta/redeem") {
      await account.limit("redeem:" + email, 10);
      await account.limit("redeem-ip:" + ip, 120);
      const code =
        typeof body.code === "string"
          ? body.code.toUpperCase().replace(/[\s-]/g, "")
          : "";
      return await store.write(async () => {
        requireThat(
          !(await canOwn(email)),
          409,
          "You already have beta access.",
        );
        const used = await sql(
          "DELETE FROM beta_invites WHERE hash=? AND expires>? RETURNING id,tail",
        ).get(digest(code), Date.now());
        requireThat(
          used,
          400,
          "This beta code is invalid, expired or already used.",
        );
        requireThat(
          (
            await sql("UPDATE accounts SET betaAt=? WHERE email=?").run(
              Date.now(),
              email,
            )
          ).changes,
        );
        await close(used, email, true);
        return { beta: true };
      }, "beta");
    }
    requireAdmin(email);
    let code;
    if (action === "beta/issue") {
      await account.limit("beta:issue", 50);
      const key = Array.from(
        randomBytes(12),
        (byte) => alphabet[byte & 31],
      ).join("");
      code = "OOUX-" + key.match(/.{4}/g).join("-");
      const issuedId = randomUUID();
      await store.write(async () => {
        await sql("INSERT INTO beta_invites VALUES (?,?,?,?)").run(
          issuedId,
          digest("OOUX" + key),
          key.slice(-4),
          Date.now() + week,
        );
        await record(email, "issue", key.slice(-4));
      }, "beta");
    } else if (action === "beta/revoke") {
      requireThat(typeof body.id === "string");
      await store.write(async () => {
        const unused = await sql(
          "DELETE FROM beta_invites WHERE id=? AND expires>? RETURNING id,tail",
        ).get(body.id, Date.now());
        requireThat(
          unused,
          409,
          "This code is no longer available. Refresh the list.",
        );
        await close(unused, email, false);
      }, "beta");
    } else requireThat(action === "beta/list", 404);
    const now = Date.now();
    await store.write(async () => {
      await sql(
        "INSERT INTO beta_history SELECT id,tail,'Expired',expires,NULL FROM beta_invites WHERE expires<=?",
      ).run(now);
      await sql("DELETE FROM beta_invites WHERE expires<=?").run(now);
      await sql(
        "DELETE FROM beta_history WHERE id IN (SELECT id FROM beta_history ORDER BY closedAt DESC LIMIT 2147483647 OFFSET 100)",
      ).run();
    }, "beta");
    return {
      code,
      invites: await sql(
        "SELECT id,tail,expires FROM beta_invites WHERE expires>? ORDER BY expires DESC",
      ).all(now),
      history: await sql(
        "SELECT id,tail,closedAt,usedBy,status FROM beta_history ORDER BY closedAt DESC",
      ).all(),
    };
  }
  return {
    requireCreator,
    requireAdmin,
    canOwn,
    manage,
    flags: async (email) =>
      email ? { admin: email === admin, beta: await canOwn(email) } : {},
  };
}
