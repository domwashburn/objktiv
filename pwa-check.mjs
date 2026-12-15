import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { extname } from "node:path";
import { chromium, webkit, expect } from "@playwright/test";
import { readActiveModel } from "./sample.mjs";

// Exercise a real service worker on a disposable loopback origin. The server
// can go away, fail one download, or publish an update while a document is open.
const files = new Set(
  (await readdir("dist", { recursive: true })).map((file) => "/" + file),
);
// The private offline shell should have no sign-in or multiplayer chunks.
expect(
  [...files].filter((file) =>
    /^\/assets\/(Account|Admin|Sharing|Viewer|google-signin|chatgpt-signin)-/.test(
      file,
    ),
  ),
).toEqual([]);
for (const file of files) {
  if (file.endsWith(".js") || file === "/index.html") {
    const contents = await readFile("dist" + file, "utf8");
    expect(
      contents.includes("/api/open") ||
        contents.includes("data-location-stats") ||
        contents.includes("Sign in to Objectify") ||
        contents.includes("Sign in to collaborate"),
    ).toBe(false);
  }
}
const types = {
  ".txt": "text/plain",
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};
let disconnected = false,
  broken = false,
  release = 1,
  activated = 0;
const server = createServer(async (req, res) => {
  if (disconnected) return req.socket.destroy();
  const path = new URL(req.url, "http://localhost").pathname;
  if (path.startsWith("/activated/")) {
    activated = Number(path.split("/").pop());
    return res.writeHead(204).end();
  }
  const file = /^\/(?:table|agents(?:\/.*)?)?$/.test(path)
    ? "/index.html"
    : path;
  if (!files.has(file) || !types[extname(file)])
    return res.writeHead(404).end();
  if (broken && file.endsWith(".wasm")) return res.writeHead(503).end();
  let data = await readFile("dist" + file);
  // Observe the browser's asynchronous activation without keeping another
  // window open, which would itself prevent the waiting worker from taking over.
  if (file === "/sw.js")
    data =
      data
        .toString()
        .replace('const VERSION = "', 'const VERSION = "' + release + "-") +
      `\nself.addEventListener("activate", e=>e.waitUntil(fetch("/activated/${release}")));\n`;
  if (file === "/index.html")
    data = data
      .toString()
      .replace("<html ", '<html data-release="' + release + '" ');
  res.writeHead(200, {
    "content-type": types[extname(file)],
    "cache-control": "no-store",
  });
  res.end(data);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const url = "http://127.0.0.1:" + server.address().port;
const isWebkit = process.env.PWA_BROWSER === "webkit";
const engine = isWebkit ? webkit : chromium;
const launch = (options) =>
  engine.launchPersistentContext("", {
    executablePath: isWebkit ? undefined : process.env.CHROMIUM_PATH,
    ...options,
  });
let ctx, separate;
try {
  ctx = await launch();
  console.log("Checking", engine.name(), ctx.browser()?.version());
  const errors = [];
  ctx.setDefaultTimeout(10000);
  ctx.on("page", (page) => {
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (
        m.type() === "error" &&
        /DuckDB|WebAssembly|instantiate/i.test(m.text())
      )
        errors.push(m.text());
    });
  });
  let p = await ctx.newPage();
  const activate = (target) => target.press("Enter");
  const click = (name) =>
    activate(p.getByRole("button", { name, exact: true }));
  const saved = () => p.getByText("Saved locally", { exact: true }).waitFor();
  const ready = () => p.locator('[data-cache="ready"]').first().waitFor();
  const library = () =>
    p.getByRole("dialog", { name: "Projects", exact: true });
  await p.goto(url);
  await expect(p.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex, nofollow, noarchive",
  );
  const robots = await p.request.get(url + "/robots.txt");
  expect(robots.headers()["content-type"]).toContain("text/plain");
  expect((await robots.text()).trim()).toBe("User-agent: *\nDisallow: /");
  await p.bringToFront();
  await p.getByRole("dialog").waitFor();
  await p.evaluate(() => document.fonts.ready);
  await p.getByRole("checkbox", { name: "Don’t show again" }).press("Space");
  await click("Explore sample map");
  await saved();
  await click("Projects");
  await ready();
  await expect(library()).toContainText("Ready offline");
  await expect(library().getByRole("article")).toHaveCount(1);
  const project = await p.evaluate(() =>
    sessionStorage.getItem("objectify.project"),
  );
  const cached = await p.evaluate(async () => {
    const [key] = (await caches.keys()).filter((k) =>
      k.startsWith("objectify-shell-"),
    );
    return (await (await caches.open(key)).keys()).map(
      (r) => new URL(r.url).pathname,
    );
  });
  // Fetch crawler policy from the host independently of offline app updates.
  expect(cached.sort()).toEqual(
    [...files]
      .filter((f) => types[extname(f)] && f !== "/sw.js" && f !== "/robots.txt")
      .sort(),
  );
  if (!isWebkit) {
    const cdp = await ctx.newCDPSession(p);
    expect(
      (await cdp.send("Page.getInstallabilityErrors")).installabilityErrors,
    ).toEqual([]);
    // Headless browsers have no OS install UI. Simulate the single-use prompt
    // after checking the browser's real manifest and installability verdict.
    await p.evaluate(() => {
      const event = new Event("beforeinstallprompt", { cancelable: true });
      Object.assign(event, {
        prompt: async () => {
          window.prompted = true;
        },
        userChoice: Promise.resolve({ outcome: "accepted" }),
      });
      window.dispatchEvent(event);
    });
    await activate(
      library().getByRole("button", { name: /Install Objectify/ }),
    );
    await activate(
      p
        .getByRole("dialog", { name: "Install Objectify" })
        .getByRole("button", { name: "Install Objectify" }),
    );
    expect(await p.evaluate(() => window.prompted)).toBe(true);
    await click("Close");
    await expect(library()).not.toContainText("Install Objectify");
  }
  await click("Close projects");
  await click("File management");
  const download = p.waitForEvent("download");
  await click("Export CSV");
  const csv = await readFile(await (await download).path());
  await p.close();
  disconnected = true;
  await ctx.setOffline(true);
  p = await ctx.newPage();
  // This is the first visit to both lazy routes in this profile.
  await p.goto(url + "/table");
  await p.locator("td input").first().fill("Offline edit");
  await activate(p.getByRole("link", { name: "Diagram", exact: true }));
  // Reload immediately, even if the IndexedDB revision check is still pending.
  await p.reload();
  const editedTitle = p.locator(
    '.react-flow__node strong[title="Offline edit"]',
  );
  await editedTitle.waitFor();
  await saved();
  expect(
    await p.evaluate(() => sessionStorage.getItem("objectify.pending")),
  ).toBeNull();
  await p.goto(url + "/agents");
  await p.getByRole("heading", { name: "Define your first agent" }).waitFor();
  await p.reload();
  await p.getByRole("heading", { name: "Define your first agent" }).waitFor();
  await p.goto(url);
  await editedTitle.waitFor();
  const duck =
    !isWebkit &&
    p.waitForEvent("worker", (worker) =>
      worker.url().includes("duckdb-browser"),
    );
  await p
    .getByLabel("Search objects", { exact: true })
    .fill("a saved revision");
  if (duck) await duck;
  await expect(p.locator(".react-flow__node")).toHaveCount(1);
  await expect(p.locator(".react-flow__node")).toContainText("Version");
  await click("Projects");
  await ready();
  await expect(library().getByRole("article")).toHaveCount(1);
  expect(
    await p.evaluate(() => sessionStorage.getItem("objectify.project")),
  ).toBe(project);
  console.log(
    "Offline launch, local edits, diagram, tables, agents and search passed",
  );

  await click("Close projects");
  await click("File management");
  await click("Save version");
  await p.getByLabel("Version name").fill("Offline review");
  await click("Save version");
  await p.getByRole("button", { name: "View history" }).waitFor();
  await p.reload();
  await saved();
  await click("File management");
  await click("Version history");
  await activate(p.getByRole("button", { name: /Offline review/ }));
  await p.getByRole("button", { name: "Restore…" }).waitFor();
  const snapshot = p.waitForEvent("download");
  await click("Export .ooux");
  const file = JSON.parse(
    await readFile(await (await snapshot).path(), "utf8"),
  );
  expect(file.projectId).toBe(project);
  expect(file.model).toEqual(
    JSON.parse(JSON.stringify(await readActiveModel(p))),
  );
  await click("Close dialog");
  console.log("Offline named version, reload and .ooux export passed");

  disconnected = false;
  await ctx.setOffline(false);
  const second = await ctx.newPage();
  await second.goto(url + "/table");
  await second.locator("td input").first().waitFor();
  await click("File management");
  await click("Rename model");
  await p.getByLabel("Model name").fill("Saved before update");
  release++;
  await p.evaluate(async () => {
    await (await navigator.serviceWorker.ready).update();
  });
  await p.waitForFunction(
    async () => !!(await navigator.serviceWorker.getRegistration())?.waiting,
  );
  await expect(p.getByLabel("Model name")).toHaveValue("Saved before update");
  await click("Save");
  await saved();
  await click("Projects");
  await expect(library()).toContainText("Update ready");
  await p.close();
  expect(
    await second.evaluate(() => document.documentElement.dataset.release),
  ).toBe("1");
  expect(
    await second.evaluate(
      async () => !!(await navigator.serviceWorker.ready).waiting,
    ),
  ).toBe(true);
  await second.close();
  await expect.poll(() => activated, { timeout: 15000 }).toBe(2);
  p = await ctx.newPage();
  await p.goto(url);
  await expect(p.locator("html")).toHaveAttribute("data-release", "2");
  await p
    .getByRole("button", { name: "Saved before update", exact: true })
    .waitFor();
  expect((await readActiveModel(p)).objects[0].name).toBe("Offline edit");
  await click("Projects");
  await ready();
  await expect(library().getByRole("article")).toHaveCount(1);
  expect(
    await p.evaluate(
      async () =>
        (await caches.keys()).filter((k) => k.startsWith("objectify-shell-"))
          .length,
    ),
  ).toBe(1);
  expect(errors).toEqual([]);
  console.log("Two-window update, draft preservation and cache cleanup passed");
  await ctx.close();

  // A separate installation starts with an empty library. Transfer the
  // original through the legacy CSV entry point on the welcome screen.
  broken = true;
  separate = await launch({
    viewport: { width: 375, height: 667 },
  });
  separate.setDefaultTimeout(12000);
  p = await separate.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(url);
  await p
    .locator("dialog input[type=file]")
    .setInputFiles({ name: "transfer.csv", mimeType: "text/csv", buffer: csv });
  await p
    .getByRole("button", { name: "File management", exact: true })
    .waitFor();
  await click("File management");
  await p.locator('[data-cache="failed"]').waitFor();
  await activate(p.getByRole("button", { name: /Install Objectify/ }));
  const dialog = p.getByRole("dialog", { name: "Install Objectify" });
  if (isWebkit) {
    await expect(dialog).toContainText("separate library");
    await expect(dialog).toContainText("Add to Dock");
  }
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  broken = false;
  await click("Retry offline setup");
  await ready();
  await click("Close");
  await click("File management");
  await click("Project library");
  await expect(library().getByRole("article")).toHaveCount(1);
  expect((await readActiveModel(p)).objects).toHaveLength(10);
  expect(errors).toEqual([]);
  await separate.close();
  console.log("Separate library transfer, failed download and retry passed");
} finally {
  await ctx?.close();
  await separate?.close();
  server.closeAllConnections();
  server.close();
}
