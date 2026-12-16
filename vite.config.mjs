import { createHash } from "node:crypto";
import { readFile, writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { siteFiles, safePath } from "./collaboration/security.mjs";
import { defineConfig } from "vite";

let multiplayer = false;

// Build the offline list from actual outputs, including CSS, lazy chunks,
// fonts and the DuckDB worker and WASM binary. Dev never installs a worker.
export default defineConfig({
  // The optional local collaboration store must stay outside Vite's file server.
  server: {
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem}",
        "**/.git/**",
        "**/.vercel/**",
        "**/*.{sqlite,sqlite3,db,key,sql}",
        "**/.objectify-live/**",
        "**/.herenow/**",
      ],
    },
  },
  plugins: [
    {
      name: "objectify-public-files",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          // Vite uses this directory for optimized dependencies during development.
          const path = req.url.replace(
            /^\/node_modules\/(?:\.vite\/deps\/)?/,
            "/",
          );
          if (!safePath(path)) return res.writeHead(404).end();
          next();
        });
      },
      buildStart() {
        siteFiles("public", true);
      },
      transformIndexHtml(html, ctx) {
        if (
          !ctx.server &&
          process.env.VERCEL === "1" &&
          process.env.OBJECTIFY_LOCATION_STATS === "1"
        )
          return html.replace("<html ", "<html data-location-stats ");
      },
    },
    {
      name: "objectify-offline",
      apply: "build",
      configResolved(config) {
        multiplayer = config.mode === "multiplayer";
      },
      async writeBundle({ dir }, bundle) {
        siteFiles(dir);
        const worker = await readFile(
          new URL("./pwa/worker.js", import.meta.url),
          "utf8",
        );
        const files = [
          ...Object.keys(bundle).filter(
            (file) => file === "index.html" || file.startsWith("assets/"),
          ),
          "manifest.webmanifest",
          ...(await readdir(join(dir, "icons"))).map((name) => "icons/" + name),
        ].sort();
        const hash = createHash("sha256").update(worker);
        for (const file of files)
          hash.update(file).update(await readFile(join(dir, file)));
        const version = hash.digest("hex").slice(0, 20);
        const paths = files.map((file) => "/" + file);
        await writeFile(
          join(dir, "sw.js"),
          `const VERSION = "${version}";\nconst MULTIPLAYER = ${multiplayer};\nconst PATHS = ${JSON.stringify(paths, null, 2)};\n` +
            worker,
        );
      },
    },
  ],
});
