import { createHash } from "node:crypto";
import { address } from "./auth.mjs";
import { requireThat } from "./store.mjs";
import { countRanges } from "./countRanges.ts";

const month = 30 * 86400000;

export function administration(
  store,
  account,
  access,
  sockets,
  disconnect,
  locations,
) {
  const { sql } = store;
  const purge = () => {
    sql("DELETE FROM local_counts WHERE updated<=?").run(Date.now() - month);
    locations.purge();
  };
  purge();
  setInterval(purge, 3600000).unref();

  // Deduplicate by an opt-in browser token, independent of accounts and models.
  function report(email, { token, bucket }) {
    account.limit("counts:" + email, 60);
    requireThat(typeof token === "string" && /^[a-f0-9]{64}$/.test(token));
    const hash = createHash("sha256").update(token).digest("hex");
    if (bucket === null) {
      sql("DELETE FROM local_counts WHERE hash=?").run(hash);
    } else {
      requireThat(Number.isInteger(bucket) && countRanges[bucket]);
      sql(`INSERT INTO local_counts VALUES(?,?,?)
        ON CONFLICT(hash) DO UPDATE SET bucket=excluded.bucket, updated=excluded.updated`).run(
        hash,
        bucket,
        Date.now(),
      );
    }
    return {};
  }
  function estimate() {
    let browsers = 0,
      min = 0,
      max = 0;
    for (const { bucket, n } of sql(
      "SELECT bucket, count(*) AS n FROM local_counts WHERE updated>? GROUP BY bucket",
    ).all(Date.now() - month)) {
      const [low, high] = countRanges[bucket];
      browsers += n;
      min += low * n;
      max = max === null || high === null ? null : max + high * n;
    }
    return { browsers, min, max };
  }
  function overview() {
    let connections = 0;
    for (const client of sockets.clients)
      if (client.readyState === client.OPEN) connections++;
    return {
      users: sql("SELECT count(*) AS n FROM accounts").get().n,
      signedIn: sql(
        "SELECT count(DISTINCT email) AS n FROM sessions WHERE expires>?",
      ).get(Date.now()).n,
      shared: sql("SELECT count(*) AS n FROM projects").get().n,
      connections,
      bytes:
        sql("PRAGMA page_count").get().page_count *
        sql("PRAGMA page_size").get().page_size,
      local: estimate(),
      locations: locations.summary(),
      events: sql(
        "SELECT id, at, actor, action, target FROM admin_events ORDER BY id DESC LIMIT 20",
      ).all(),
    };
  }
  function users(admin) {
    return {
      users:
        sql(`SELECT a.email, a.email=? AS admin, (a.betaAt IS NOT NULL OR a.email=?) AS beta,
      s.suspendedAt,
      (SELECT count(*) FROM sessions WHERE email=a.email AND expires>?) AS sessions,
      (SELECT count(*) FROM projects WHERE owner=a.email) AS owned
      FROM accounts a LEFT JOIN suspensions s ON s.email=a.email ORDER BY a.email`).all(
          admin,
          admin,
          Date.now(),
        ),
    };
  }
  function manage(route, email, body) {
    access.requireAdmin(email);
    if (route === "admin/overview") return overview();
    if (route === "admin/users") return users(email);
    const action = route.slice("admin/".length);
    requireThat(
      ["grant", "suspend", "restore", "signout"].includes(action),
      404,
    );
    const target = address(body.email);
    requireThat(
      target !== email,
      403,
      "You can’t change your own administrator account.",
    );
    store.write(() => {
      const user = sql("SELECT betaAt FROM accounts WHERE email=?").get(target);
      requireThat(user, 404, "Account not found.");
      requireThat(
        store.suspended(target) === (action === "restore"),
        409,
        "This account changed. Refresh the list.",
      );
      if (action === "grant") {
        requireThat(!user.betaAt, 409, "This account already has beta access.");
        sql("UPDATE accounts SET betaAt=? WHERE email=?").run(
          Date.now(),
          target,
        );
      }
      if (action === "restore")
        sql("DELETE FROM suspensions WHERE email=?").run(target);
      if (action === "suspend")
        sql("INSERT INTO suspensions VALUES(?,?)").run(target, Date.now());
      if (action === "suspend" || action === "signout")
        sql("DELETE FROM sessions WHERE email=?").run(target);
      store.record(email, action, target);
    });
    if (action === "suspend" || action === "signout")
      disconnect(
        (ws) => ws.email === target,
        action === "suspend" ? "Account suspended" : "Signed out",
      );
    return users(email);
  }
  return { report, manage };
}
