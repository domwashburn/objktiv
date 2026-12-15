import { randomUUID } from "node:crypto";
import { once } from "node:events";
import pg from "pg";
import { neonConnection } from "./postgres.mjs";
import { neonOtp } from "./neon-otp.mjs";

// Run on the protected preview host. No real users, mail, or project rows.
async function verify() {
  const pooled = neonConnection(process.env.DATABASE_URL);
  const direct = neonConnection(process.env.DATABASE_URL_UNPOOLED);
  if (
    pooled.host !== direct.host.replace(".", "-pooler.") ||
    pooled.database !== direct.database ||
    pooled.user !== direct.user
  )
    throw Error();
  const create = (opts) =>
    new pg.Client({
      ...opts,
      connectionTimeoutMillis: 10000,
      query_timeout: 10000,
    });
  const app = create(pooled),
    listener = create(direct);
  let phase = "database login";
  try {
    await Promise.all([app.connect(), listener.connect()]);
    phase = "runtime permissions";
    const {
      rows: [check],
    } = await app.query(`SELECT
      NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls)
      AND NOT has_schema_privilege(current_user,'public','CREATE')
      AND NOT has_table_privilege(current_user,'projects','DELETE')
      AND NOT has_table_privilege(current_user,'identities','UPDATE')
      AND has_table_privilege(current_user,'projects','UPDATE')
      AND has_table_privilege(current_user,'presence','INSERT')
      AND has_table_privilege(current_user,'challenges','UPDATE')
      AND NOT EXISTS (SELECT 1 FROM pg_namespace
        WHERE nspname='neon_auth' AND has_schema_privilege(current_user,oid,'USAGE'))
      AS ok FROM pg_roles WHERE rolname=current_user`);
    if (!check?.ok) throw Error();
    phase = "cross-worker notifications";
    const channel = "check_" + randomUUID().replaceAll("-", "");
    await listener.query("LISTEN " + channel);
    const [[message]] = await Promise.all([
      once(listener, "notification", { signal: AbortSignal.timeout(10000) }),
      app.query("SELECT pg_notify($1,'ready')", [channel]),
    ]);
    if (message.channel !== channel || message.payload !== "ready")
      throw Error();
    console.log(
      "Verified preview database permissions and live notifications.",
    );
    if (process.env.NEON_AUTH_BASE_URL && !process.env.SMTP_URL) {
      phase = "email code configuration";
      const origin = process.env.OBJECTIFY_ORIGIN;
      if (
        !origin ||
        new URL(origin).origin !== origin ||
        !origin.startsWith("https://") ||
        !process.env.OBJECTIFY_BETA_ADMIN
      )
        throw Error();
      neonOtp(process.env.NEON_AUTH_BASE_URL, origin);
      const res = await fetch(
        process.env.NEON_AUTH_BASE_URL + "/open-api/generate-schema",
        {
          redirect: "error",
          signal: AbortSignal.timeout(10000),
          headers: { Origin: origin },
        },
      );
      const api = await res.json();
      if (
        !res.ok ||
        !api.paths?.["/email-otp/send-verification-otp"]?.post ||
        !api.paths?.["/sign-in/email-otp"]?.post
      )
        throw Error();
      console.log(
        "Verified Neon Auth email code endpoints without sending mail.",
      );
    }
  } catch {
    console.error("Preview check failed during " + phase + ".");
    process.exitCode = 1;
  } finally {
    await Promise.allSettled([app.end(), listener.end()]);
  }
}

if (
  process.env.VERCEL_ENV === "preview" &&
  (process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED)
)
  await verify().catch(() => {
    console.error("Invalid preview database configuration.");
    process.exitCode = 1;
  });
