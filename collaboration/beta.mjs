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
  const { sql } = store;
  function canOwn(email) {
    return (
      !!email &&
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
          "DELETE FROM beta_invites WHERE hash=? AND expires>?",
        ).run(digest(code), Date.now());
        requireThat(
          used.changes,
          400,
          "This beta code is invalid, expired or already used.",
        );
        requireThat(
          sql("UPDATE accounts SET betaAt=? WHERE email=?").run(
            Date.now(),
            email,
          ).changes,
        );
        return { beta: true };
      });
    }
    requireThat(
      email === admin,
      403,
      "Only the beta administrator can manage invite codes.",
    );
    sql("DELETE FROM beta_invites WHERE expires<=?").run(Date.now());
    let code;
    if (action === "beta/issue") {
      account.limit("beta:issue", 50);
      const key = Array.from(
        randomBytes(12),
        (byte) => alphabet[byte & 31],
      ).join("");
      code = "OOUX-" + key.match(/.{4}/g).join("-");
      sql("INSERT INTO beta_invites VALUES (?,?,?,?)").run(
        randomUUID(),
        digest("OOUX" + key),
        key.slice(-4),
        Date.now() + week,
      );
    } else if (action === "beta/revoke") {
      requireThat(typeof body.id === "string");
      sql("DELETE FROM beta_invites WHERE id=?").run(body.id);
    } else requireThat(action === "beta/list", 404);
    return {
      code,
      invites: sql(
        "SELECT id,tail,expires FROM beta_invites ORDER BY expires DESC",
      ).all(),
    };
  }
  return {
    requireCreator,
    canOwn,
    manage,
    flags: (email) =>
      email ? { admin: email === admin, beta: canOwn(email) } : {},
  };
}
