import { inbox } from "./inbox.mjs";
import { createReadStream, mkdirSync, readFileSync, statSync } from "node:fs";
import { resolve, extname } from "node:path";
import { siteFiles, appRoute } from "./security.mjs";
import { sqlite } from "./sqlite.mjs";
import { requireThat } from "./store.mjs";
import { application } from "./app.mjs";

if (process.env.VERCEL) throw Error("Local server unavailable on Vercel.");
const port = Number(process.env.PORT || 5273);
const publicOrigin = process.env.OBJECTIFY_ORIGIN;
const origin = publicOrigin || "http://127.0.0.1:" + port;
if (
  publicOrigin &&
  (!origin.startsWith("https://") ||
    new URL(origin).origin !== origin ||
    !process.env.SMTP_URL ||
    !process.env.MAIL_FROM)
)
  throw Error(
    "A public origin requires an exact HTTPS origin, SMTP_URL and MAIL_FROM. The local inbox cannot be published.",
  );
// Keep newly created database and journal files private to this OS account.
process.umask(0o077);
const root = resolve("dist-live");
const directory = resolve(process.env.OBJECTIFY_DATA || ".objectify-live");
mkdirSync(directory, { recursive: true, mode: 0o700 });
const files = siteFiles(root);
const types = {
  ".txt": "text/plain; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};
const store = process.env.OBJECTIFY_TEST_SOCKET
  ? await (await import("./test-db.mjs")).testStore()
  : sqlite(resolve(directory, "collaboration.sqlite"));
const { server, account, locations, shutdown } = application({
  origin,
  store,
  serve,
});
// Give the installed shell a separate cache version when reporting is enabled.
// The browser only needs the switch. The proxy key stays on the server.
const overrides = new Map();
if (locations.enabled) {
  const asset = (name) => readFileSync(resolve(root, name), "utf8");
  overrides.set(
    "/index.html",
    Buffer.from(
      asset("index.html").replace("<html ", "<html data-location-stats "),
    ),
  );
  overrides.set(
    "/sw.js",
    Buffer.from(
      asset("sw.js").replace(
        'const VERSION = "',
        'const VERSION = "locations-',
      ),
    ),
  );
}
function serve(req, res, path) {
  if (path === "/local-inbox" && account.local && req.method === "GET") {
    // Only this loopback test server has an inbox. No secrets in app JSON,
    // links, logs or permanent storage. Never return mail to other origins.
    requireThat(
      !req.headers["sec-fetch-site"] ||
        ["same-origin", "none"].includes(req.headers["sec-fetch-site"]),
      403,
    );
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    );
    res.end(inbox(account.inbox()));
    return;
  }
  requireThat(["GET", "HEAD"].includes(req.method), 405);
  const file = files.has(path)
    ? path
    : appRoute.test(path)
      ? "/index.html"
      : null;
  requireThat(file, 404, "Not found.");
  const full = resolve(root, "." + file);
  res.setHeader(
    "Content-Type",
    types[extname(file)] ?? "application/octet-stream",
  );
  const override = overrides.get(file);
  res.setHeader("Content-Length", override?.length ?? statSync(full).size);
  res.setHeader(
    "Cache-Control",
    file.startsWith("/assets/")
      ? "public, max-age=31536000, immutable"
      : "no-cache",
  );
  if (req.method === "HEAD") res.end();
  else if (override) res.end(override);
  else
    createReadStream(full)
      .on("error", () => res.destroy())
      .pipe(res);
}
process.once("SIGTERM", async () => {
  server.close();
  await shutdown();
  process.exit(0);
});
server.listen(port, "127.0.0.1", () =>
  console.log(
    "Objectify multiplayer",
    origin,
    account.local
      ? "\nLocal test inbox " + origin + "/local-inbox"
      : "\nMail delivery via SMTP",
  ),
);
