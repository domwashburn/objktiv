import { readdirSync } from "node:fs";
import { join } from "node:path";

export const headers = {
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; worker-src 'self'; connect-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy":
    "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};
export const hostedHeaders = {
  ...headers,
  "Strict-Transport-Security": "max-age=31536000",
};
export function protect(res, secure) {
  for (const [key, value] of Object.entries(secure ? hostedHeaders : headers))
    res.setHeader(key, value);
  res.setHeader("Cache-Control", "private, no-store");
}

const publicFile =
  /^(?:robots\.txt|manifest\.webmanifest|icons\/(?:objectify-192|objectify-512|maskable-512|apple-touch-icon)\.png)$/;
const compiled =
  /^(?:index\.html|sw\.js|assets\/[\w-][\w.-]*-[a-zA-Z0-9_-]{8}\.(?:js|css|svg|png|wasm|woff2))$/;
export const appRoute =
  /^\/(?:admin\/?|(?:p\/[\da-f-]{36}\/)?(?:table\/?|agents(?:\/[\w-]+){0,2}\/?)?|p\/[\da-f-]{36})?$/;

// Vite copies public/ verbatim. Check both sides of the build and reject links,
// source maps, private data and any files that don't belong to this app.
export function siteFiles(root, source = false) {
  const files = new Set();
  function visit(folder, prefix) {
    for (const item of readdirSync(folder, { withFileTypes: true })) {
      const name = prefix + item.name;
      if (
        item.isDirectory() &&
        (name === "icons" || (!source && name === "assets"))
      )
        visit(join(folder, item.name), name + "/");
      else if (
        item.isFile() &&
        (publicFile.test(name) || (!source && compiled.test(name)))
      )
        files.add("/" + name);
      else throw Error("Unexpected file in web assets: " + name);
    }
  }
  visit(root, "");
  return files;
}

// Apply before URL normalization, including nested SPA paths.
export function safePath(url) {
  const path = url.split("?", 1)[0];
  return (
    path.startsWith("/") &&
    !path.includes("//") &&
    !/[\\%#\x00-\x20]/.test(path) &&
    !/(?:^|\/)(?:\.|git(?:\/|$)|node_modules(?:\/|$)|local-inbox\/|[^/]+\.(?:env|sql|sqlite3?|db|bak|map|pem|key|log)(?:\/|$))/i.test(
      path,
    )
  );
}
