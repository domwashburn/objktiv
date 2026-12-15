import { createServer } from "node:http";
import { application } from "../collaboration/app.mjs";
import { neonConnection, postgres } from "../collaboration/postgres.mjs";
import { protect } from "../collaboration/security.mjs";

// Never import the development server, filesystem, SQLite or test inbox here.
// With incomplete configuration the static editor remains local-only and the
// entire collaboration endpoint (including upgrade requests) fails closed.
function hosted() {
  const {
    OBJECTIFY_ORIGIN,
    VERCEL_URL,
    DATABASE_URL,
    DATABASE_URL_UNPOOLED,
    SMTP_URL,
    MAIL_FROM,
    OBJECTIFY_BETA_ADMIN,
  } = process.env;
  // Only the beta uses Neon's shared sender. Require an explicit origin so
  // generated deployment URLs never become alternate sign-in hosts.
  const neonAuthUrl =
    process.env.VERCEL_ENV === "preview" && OBJECTIFY_ORIGIN && !SMTP_URL
      ? process.env.NEON_AUTH_BASE_URL
      : undefined;
  if (
    !DATABASE_URL ||
    !DATABASE_URL_UNPOOLED ||
    (!neonAuthUrl && (!SMTP_URL || !MAIL_FROM)) ||
    !OBJECTIFY_BETA_ADMIN ||
    (!OBJECTIFY_ORIGIN && !VERCEL_URL)
  )
    return;
  const origin = OBJECTIFY_ORIGIN || "https://" + VERCEL_URL;
  if (new URL(origin).origin !== origin || !origin.startsWith("https://"))
    return;
  const pooled = neonConnection(DATABASE_URL);
  const direct = neonConnection(DATABASE_URL_UNPOOLED);
  if (
    direct.host.includes("-pooler.") ||
    pooled.host.replace("-pooler.", ".") !== direct.host ||
    pooled.database !== direct.database ||
    pooled.user !== direct.user
  )
    return;
  return application({
    origin,
    store: postgres(pooled, direct),
    vercel: true,
    neonAuthUrl,
  }).server;
}
function unavailable() {
  const server = createServer((req, res) => {
    protect(res, true);
    res.writeHead(503, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        error: "Sharing is unavailable. You can still work locally.",
      }),
    );
  });
  server.on("upgrade", (_, socket) =>
    socket.end("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n"),
  );
  return server;
}
let server;
try {
  server = hosted();
} catch {
  console.error("Check the Objectify preview settings.");
}
export default server ?? unavailable();
