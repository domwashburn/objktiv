import { createHash } from "node:crypto";
import { readFile, writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { defineConfig } from "vite";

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
        "**/.objectify-live/**",
        "**/.herenow/**",
      ],
    },
  },
  plugins: [
    {
      name: "objectify-offline",
      apply: "build",
      async writeBundle({ dir }, bundle) {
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
          `const VERSION = "${version}";\nconst PATHS = ${JSON.stringify(paths, null, 2)};\n` +
            worker,
        );
      },
    },
  ],
});
