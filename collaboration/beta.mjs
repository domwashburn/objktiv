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
  function canOwn(email) {
    return (
      !!email &&
      !store.suspended(email) &&
      (email === admin ||
        !!sql("SELECT betaAt FROM accounts WHERE email=?").get(email)?.betaAt)
    );
  }
  function requireCreator(email) {
    requireThat(
      canOwn(email),
      403,
      "Activate a beta invite code to start sharing models.",
    );
  }
  // Close an invitation in the same transaction as the account change. Only
  // unused codes have a hash. Historical entries keep the four-character hint.
  function close(invite, actor, redeemed) {
    sql("INSERT INTO beta_history VALUES (?,?,?,?,?)").run(
      invite.id,
      invite.tail,
      redeemed ? "Redeemed" : "Revoked",
      Date.now(),
      redeemed ? actor : null,
    );
    record(actor, redeemed ? "redeem" : "revoke", invite.tail);
  }
  function manage(action, email, body, ip) {
    if (action === "beta/redeem") {
      account.limit("redeem:" + email, 10);
      account.limit("redeem-ip:" + ip, 120);
      const code =
        typeof body.code === "string"
          ? body.code.toUpperCase().replace(/[\s-]/g, "")
          : "";
      return store.write(() => {
        requireThat(!canOwn(email), 409, "You already have beta access.");
        const used = sql(
          "DELETE FROM beta_invites WHERE hash=? AND expires>? RETURNING id,tail",
        ).get(digest(code), Date.now());
        requireThat(
          used,
          400,
          "This beta code is invalid, expired or already used.",
        );
        requireThat(
          sql("UPDATE accounts SET betaAt=? WHERE email=?").run(
            Date.now(),
            email,
          ).changes,
        );
        close(used, email, true);
        return { beta: true };
      });
    }
    requireAdmin(email);
    let code;
    if (action === "beta/issue") {
      account.limit("beta:issue", 50);
      const key = Array.from(
        randomBytes(12),
        (byte) => alphabet[byte & 31],
      ).join("");
      code = "OOUX-" + key.match(/.{4}/g).join("-");
      const issuedId = randomUUID();
      store.write(() => {
        sql("INSERT INTO beta_invites VALUES (?,?,?,?)").run(
          issuedId,
          digest("OOUX" + key),
          key.slice(-4),
          Date.now() + week,
        );
        record(email, "issue", key.slice(-4));
      });
    } else if (action === "beta/revoke") {
      requireThat(typeof body.id === "string");
      store.write(() => {
        const unused = sql(
          "DELETE FROM beta_invites WHERE id=? AND expires>? RETURNING id,tail",
        ).get(body.id, Date.now());
        requireThat(
          unused,
          409,
          "This code is no longer available. Refresh the list.",
        );
        close(unused, email, false);
      });
    } else requireThat(action === "beta/list", 404);
    const now = Date.now();
    store.write(() => {
      sql(
        "INSERT INTO beta_history SELECT id,tail,'Expired',expires,NULL FROM beta_invites WHERE expires<=?",
      ).run(now);
      sql("DELETE FROM beta_invites WHERE expires<=?").run(now);
      sql(
        "DELETE FROM beta_history WHERE id IN (SELECT id FROM beta_history ORDER BY closedAt DESC LIMIT -1 OFFSET 100)",
      ).run();
    });
    return {
      code,
      invites: sql(
        "SELECT id,tail,expires FROM beta_invites WHERE expires>? ORDER BY expires DESC",
      ).all(now),
      history: sql(
        "SELECT id,tail,closedAt,usedBy,status FROM beta_history ORDER BY closedAt DESC",
      ).all(),
    };
  }
  return {
    requireCreator,
    requireAdmin,
    canOwn,
    manage,
    flags: (email) =>
      email ? { admin: email === admin, beta: canOwn(email) } : {},
  };
}
