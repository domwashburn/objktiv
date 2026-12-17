import { chromium, expect } from "@playwright/test";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { exploreSample } from "../sample.mjs";
import { checkMove } from "./check-move.mjs";
import { application } from "./app.mjs";
import { sqlite } from "./sqlite.mjs";
import { temporaryDatabase, testStore } from "./test-db.mjs";
import { siteFiles, appRoute } from "./security.mjs";
import { neonOtp } from "./neon-otp.mjs";

// Run an actual browser flow with a disposable store and a synthetic email
// service. The test never contacts a Neon project, SMTP server or mailbox.
const origin =
  "http://127.0.0.1:" + (24000 + Math.floor(Math.random() * 15000));
const neonAuthUrl =
  "https://ep-fake.neonauth.us-east-1.aws.neon.tech/objectify/auth";
const owner = "creator@example.test",
  viewer = "viewer@example.test";
process.env.OBJECTIFY_BETA_ADMIN = owner;
process.env.SMTP_URL = "";
const files = siteFiles("dist-live");
let shell = "initial";
const drop = process.env.OBJECTIFY_TEST_SOCKET && (await temporaryDatabase());
const store = drop ? testStore() : sqlite(":memory:");
const { server, account, shutdown } = application({
  store,
  origin,
  neonAuthUrl,
  serve(req, res, path) {
    const asset = appRoute.test(path) ? "/index.html" : path;
    if (!files.has(asset)) return res.writeHead(404).end();
    if (asset === "/index.html") res.setHeader("X-Test-Shell", shell);
    res.setHeader(
      "Content-Type",
      {
        ".js": "text/javascript",
        ".css": "text/css",
        ".html": "text/html",
        ".svg": "image/svg+xml",
        ".webmanifest": "application/manifest+json",
        ".wasm": "application/wasm",
        ".woff2": "font/woff2",
        ".png": "image/png",
      }[extname(asset)],
    );
    res.end(readFileSync("dist-live" + asset));
  },
});
const sent = [],
  closed = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  expect(url.startsWith(neonAuthUrl + "/")).toBe(true);
  expect(init.headers.Origin).toBe(origin);
  expect(init.redirect).toBe("error");
  const body = JSON.parse(init.body);
  switch (url.slice(neonAuthUrl.length)) {
    case "/email-otp/send-verification-otp":
      expect(body.type).toBe("sign-in");
      expect(init.headers.Cookie).toBeUndefined();
      sent.push(body.email);
      return Response.json({ success: true });
    case "/sign-in/email-otp":
      if (body.otp === "000000")
        return Response.json({ error: "private details" }, { status: 400 });
      return Response.json(
        {
          token: "provider-token",
          user: {
            email: body.otp === "111111" ? "someone@example.test" : body.email,
            emailVerified: body.otp !== "222222",
          },
        },
        {
          headers: {
            "Set-Cookie": "provider_cookie=private; HttpOnly; Secure",
          },
        },
      );
    case "/sign-out":
      closed.push(init.headers.Cookie);
      return Response.json({ success: true });
    default:
      throw Error("Unexpected route");
  }
};
let browser;
const click = (p, name) => p.getByRole("button", { name, exact: true }).click();
async function signin(p, email) {
  await p.getByLabel("Email address").fill(email);
  const response = p.waitForResponse(origin + "/api/code");
  await click(p, "Send code");
  const { challenge } = await (await response).json();
  await expect(p.getByText(/Objectify Beta email from Neon/)).toBeVisible();
  await expect(p.getByText("Open local test inbox")).toHaveCount(0);
  await p.getByLabel("One-time code").fill("345678");
  const verification = p.waitForResponse(origin + "/api/verify");
  await click(p, "Verify code");
  const r = await verification;
  expect(r.status()).toBe(200);
  expect(await r.text()).not.toContain("provider-token");
  expect((await r.allHeaders())["set-cookie"]).not.toContain("provider_cookie");
  await expect(p.getByLabel("One-time code")).toHaveCount(0);
  const replay = await p.request.post(origin + "/api/verify", {
    headers: { Origin: origin },
    data: { challenge, code: "345678" },
  });
  expect(replay.status()).toBe(401);
}
try {
  expect(() => neonOtp("https://other.invalid/auth", origin)).toThrow();
  expect(account.local).toBe(false);
  const challenge = await account.request(owner, "test");
  for (const code of ["000000", "111111", "222222"]) {
    await expect(
      account.verify({ ...challenge, code }, "test"),
    ).rejects.toMatchObject({ status: 401 });
  }
  expect(closed).toEqual([
    "provider_cookie=private",
    "provider_cookie=private",
  ]);
  expect(account.inbox()).toEqual([]);
  server.listen(Number(new URL(origin).port), "127.0.0.1");
  await once(server, "listening");
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  });
  const a = await browser.newPage({
    permissions: ["clipboard-read", "clipboard-write"],
  });
  a.setDefaultTimeout(8000);
  await a.goto(origin);
  await a.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  shell = "current";
  await exploreSample(a);
  await a.getByText("Saved locally", { exact: true }).waitFor();
  await click(a, "File management");
  await click(a, "Save version");
  await a.getByLabel("Version name").fill("Before sharing");
  await click(a, "Save version");
  await a.getByRole("button", { name: "View history" }).waitFor();
  // First simulate a stalled upgrade, then an immediate refusal on later visits.
  await a.addInitScript(() => {
    window.WebSocket = class {
      constructor() {
        if (sessionStorage.getItem("stalled"))
          throw new Error("Upgrade blocked");
        sessionStorage.setItem("stalled", "yes");
        this.readyState = 0;
      }
      close() {
        this.readyState = 3;
      }
    };
  });
  await click(a, "Share");
  await signin(a, owner);
  await click(a, "Start sharing");
  await a.getByLabel("Email address").fill(viewer);
  await expect(a.getByLabel("Invite role")).toHaveValue("viewer");
  await click(a, "Add");
  await expect(a.getByText(/now has access/)).toBeVisible();
  expect(sent).toEqual([owner, owner]);
  await click(a, "Manage " + viewer);
  await expect(a.getByRole("button", { name: "Resend invite" })).toHaveCount(0);
  await click(a, "Manage " + viewer);
  await click(a, "Copy link");
  await expect(a.getByText("Link copied", { exact: true })).toBeVisible();
  const link = await a.evaluate(() => navigator.clipboard.readText());
  expect(link).toBe(a.url());
  const stranger = await browser.newPage();
  await stranger.goto(link);
  await signin(stranger, "unknown@example.test");
  await expect(stranger.getByRole("alert")).toContainText("invited");
  const b = await (await browser.newContext()).newPage();
  await b.goto(link);
  await signin(b, viewer);
  await expect(b.getByText("View only", { exact: true })).toBeVisible();
  const viewId = link.split("/").pop();
  // The owner is already using HTTP. Check a viewer on each transport.
  const fallback = await b.context().newPage();
  await fallback.addInitScript(() => {
    window.WebSocket = class {
      constructor() {
        throw Error("Upgrade blocked");
      }
    };
  });
  const stream = fallback.waitForResponse(
    (r) => r.headers()["content-type"] === "application/x-ndjson",
  );
  await fallback.goto(link);
  await stream;
  await click(a, "Close dialog");
  const card = (p) => p.locator('.react-flow__node[data-id="3"]');
  const title = (p) => card(p).locator("header strong");
  await title(a).click();
  for (const page of [b, fallback]) {
    await expect(page.locator('[data-cursor="' + owner + '"]')).toBeVisible();
    await expect(
      page.locator('[data-selection="' + owner + '"]'),
    ).toBeVisible();
  }
  await title(fallback).click();
  await expect(a.locator('[data-selection="' + viewer + '"]')).toBeVisible();
  await title(b).hover();
  await expect(a.locator('[data-cursor="' + viewer + '"]')).toHaveCount(2);
  await title(a).dblclick();
  const field = a.getByLabel("Object name", { exact: true });
  await field.fill("HTTPS draft");
  for (const page of [b, fallback])
    await expect(title(page)).toHaveText("HTTPS draft");
  await field.press("Escape");
  await expect(title(fallback)).toHaveText("File");
  const beforeDrag = await card(fallback).evaluate((el) => el.style.transform);
  const rect = await title(a).boundingBox();
  await a.mouse.move(rect.x + 12, rect.y + 10);
  await a.mouse.down();
  await a.mouse.move(rect.x + 70, rect.y + 90, { steps: 8 });
  await expect
    .poll(() => card(fallback).evaluate((el) => el.style.transform))
    .not.toBe(beforeDrag);
  await a.keyboard.press("Escape");
  await a.mouse.up();
  await expect
    .poll(() => card(fallback).evaluate((el) => el.style.transform))
    .toBe(beforeDrag);
  await title(a).click();
  const actions = a.locator('input[data-preview="actions"]');
  await actions.fill("Plan launch");
  await expect(card(fallback).locator('[data-field="actions"]')).toHaveText(
    "Plan launch",
  );
  await actions.press("Escape");
  await expect(card(fallback).locator('[data-field="actions"]')).not.toHaveText(
    "Plan launch",
  );
  const empty = await a.evaluate(() => {
    for (let y = 150; y < innerHeight - 100; y += 30)
      for (let x = 350; x < innerWidth - 120; x += 30)
        if (
          document
            .elementFromPoint(x, y)
            ?.classList.contains("react-flow__pane")
        )
          return { x, y };
  });
  await a.mouse.dblclick(empty.x, empty.y);
  await field.fill("Live example");
  await expect(fallback.locator("[data-draft]")).toContainText("Live example");
  await field.press("Escape");
  await expect(fallback.locator("[data-draft]")).toHaveCount(0);
  await a.keyboard.press("l");
  await a.mouse.move(empty.x + 8, empty.y + 8);
  await a.mouse.move(empty.x + 90, empty.y + 30, { steps: 15 });
  const trail = a.locator("canvas[data-renderer]");
  await expect(trail).toHaveCount(1);
  console.log("Laser renderer", await trail.getAttribute("data-renderer"));
  for (const page of [b, fallback])
    await expect(page.locator('[data-laser="' + owner + '"]')).toHaveCount(1);
  await a.keyboard.press("Escape");
  await expect(b.locator("[data-laser]")).toHaveCount(0);
  await expect(
    a.getByRole("button", { name: "Follow collaborator" }),
  ).toBeVisible();
  await click(fallback, "Follow collaborator");
  await click(fallback, "Follow " + owner);
  const stop = fallback.getByRole("button", {
    name: "Stop following",
    exact: true,
  });
  await expect(stop).toBeVisible();
  const zoom = (p) =>
    p
      .locator(".react-flow__viewport")
      .evaluate((el) => new DOMMatrix(el.style.transform).a);
  // Simulate a 130 ms HTTP round trip. Count actual positions displayed
  // by the follower, rather than messages queued by the presenter.
  await a.evaluate(() => {
    const original = window.fetch;
    window.oneWay = 65;
    const wait = () =>
      new Promise((resolve) => setTimeout(resolve, window.oneWay));
    window.fetch = async (url, options) => {
      if (
        url !== "/api/sync" ||
        !options?.body ||
        !JSON.parse(options.body).activity
      )
        return original(url, options);
      if (window.samples)
        window.samples.push(JSON.parse(options.body).activity);
      if (window.stall && window.samples.length === 4)
        await new Promise((resolve) => setTimeout(resolve, 750));
      await wait();
      const result = await original(url, options);
      await wait();
      return result;
    };
    window.restoreFetch = () => {
      window.fetch = original;
    };
  });
  // Exercise edits over the same slow connection as pointer playback.
  // A serialized preview queue would skip most of the intermediate text.
  await title(a).dblclick();
  await expect(field).toBeVisible();
  await title(fallback).evaluate((el) => {
    window.names = [];
    window.nameObserver = new MutationObserver(() =>
      window.names.push(el.textContent),
    );
    window.nameObserver.observe(el, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  await field.fill("A");
  await field.pressSequentially("bcdefghij", { delay: 70 });
  await expect(title(fallback)).toHaveText("Abcdefghij");
  const names = await fallback.evaluate(() => {
    window.nameObserver.disconnect();
    return window.names.filter((n) => n.startsWith("A"));
  });
  console.log("Remote typing", names.length, "of 10 intermediate values");
  expect(names.length).toBeGreaterThan(6);
  expect(names.every((n, i) => !i || n.startsWith(names[i - 1]))).toBe(true);
  await field.press("Escape");
  await expect(title(fallback)).toHaveText("File");
  const dragOrigin = await title(a).boundingBox();
  await a.mouse.move(dragOrigin.x + 12, dragOrigin.y + 10);
  await a.mouse.down();
  await a.evaluate(() => {
    window.samples = [];
  });
  await card(fallback).evaluate((el) => {
    window.dragFrames = [];
    function read() {
      const x = el.getBoundingClientRect().left;
      if (x !== window.dragFrames.at(-1)) window.dragFrames.push(x);
      window.dragFrame = requestAnimationFrame(read);
    }
    read();
  });
  await a.mouse.move(dragOrigin.x + 182, dragOrigin.y + 75, { steps: 52 });
  const dragFrames = await fallback.evaluate(() => {
    cancelAnimationFrame(window.dragFrame);
    return window.dragFrames;
  });
  const dragPackets = await a.evaluate(
    () =>
      window.samples.filter((s) => s.action?.kind === "move" && s.pointerMotion)
        .length,
  );
  console.log(
    "Remote drag",
    dragFrames.length,
    "distinct positions from",
    dragPackets,
    "packets",
  );
  expect(dragPackets).toBeGreaterThan(3);
  expect(dragFrames.length).toBeGreaterThan(dragPackets);
  await a.keyboard.press("Escape");
  await a.mouse.up();
  await expect
    .poll(() => card(fallback).evaluate((el) => el.style.transform))
    .toBe(beforeDrag);
  async function sampleMotion(mode, circle = false, stall = false) {
    // Exclude the previous gesture's endpoint from the first-paint sample.
    await fallback.waitForTimeout(220);
    const laser = mode === "laser";
    const pointer = mode !== "pan";
    const centerX = (page) =>
      page.locator(".react-flow").evaluate((el) => {
        const r = el.getBoundingClientRect();
        return r.left + r.width / 2;
      });
    const offset = (await centerX(fallback)) - (await centerX(a));
    if (laser) await a.keyboard.press("l");
    await fallback.evaluate(
      ({ mode, owner }) => {
        const selector =
          mode === "laser"
            ? "[data-laser]"
            : mode === "cursor"
              ? '[data-cursor="' + owner + '"]'
              : ".react-flow__viewport";
        window.motion = [];
        function sample() {
          const el = document.querySelector(selector);
          const value =
            el && (mode === "cursor" ? el.style.translate : el.style.transform);
          if (el && value !== window.motion.at(-1)?.value) {
            const bounds = el.getBoundingClientRect();
            window.motion.push({
              at: Date.now(),
              value,
              x: bounds.left + (mode === "laser" ? el.offsetWidth / 2 : 0),
              y: bounds.top + (mode === "laser" ? el.offsetHeight / 2 : 0),
            });
          }
          window.sampling = requestAnimationFrame(sample);
        }
        sample();
      },
      { mode, owner },
    );
    const start = await a.evaluate(
      async ({ laser, pointer, circle, stall }) => {
        window.stall = stall;
        const el = document.querySelector(
          laser ? "[data-laser-surface]" : ".react-flow__pane",
        );
        window.samples = [];
        const start = Date.now();
        while (Date.now() - start < 1000) {
          const phase = ((Date.now() - start) * Math.PI) / 250;
          const options = {
            bubbles: true,
            cancelable: true,
            clientX: circle
              ? 650 + 90 * Math.cos(phase)
              : 440 + (Date.now() - start) * 0.42,
            clientY: circle ? 330 + 90 * Math.sin(phase) : 330,
          };
          window.lastPointerX = options.clientX;
          if (pointer)
            el.dispatchEvent(
              new PointerEvent("pointermove", {
                ...options,
                pointerType: "mouse",
              }),
            );
          else
            el.dispatchEvent(
              new WheelEvent("wheel", { ...options, deltaX: 10 }),
            );
          await new Promise(requestAnimationFrame);
        }
        return start;
      },
      { laser, pointer, circle, stall },
    );
    await expect
      .poll(() => fallback.evaluate(() => window.motion.length))
      .toBeGreaterThan(3);
    const motion = await fallback.evaluate((start) => {
      cancelAnimationFrame(window.sampling);
      return window.motion.filter(
        (m) => m.at > start && m.at < start + 1000 && m.value,
      );
    }, start);
    const samples = await a.evaluate(() => window.samples);
    console.log(
      "Motion packets",
      samples.length,
      "points",
      samples.reduce(
        (sum, s) => sum + ((s.pointerMotion ?? s.motion)?.points.length || 0),
        0,
      ),
    );
    expect(samples.length).toBeLessThanOrEqual(17);
    expect(
      samples.some((s) => (s.pointerMotion ?? s.motion)?.points.length > 1),
    ).toBeTruthy();
    console.log(
      mode,
      motion.length,
      "distinct frames in 1s, first movement after",
      motion[0]?.at - start,
      "ms",
    );
    if (circle) {
      // Compare a two-revolutions-per-second circle with the rendered path.
      const centerY = (page) =>
        page.locator(".react-flow").evaluate((el) => {
          const r = el.getBoundingClientRect();
          return r.top + r.height / 2;
        });
      const dy = (await centerY(fallback)) - (await centerY(a));
      const errors = motion
        .filter((m) => m.at > start + 300)
        .map((m) =>
          Math.abs(Math.hypot(m.x - 650 - offset, m.y - 330 - dy) - 90),
        )
        .sort((a, b) => a - b);
      const p95 = errors[Math.floor(errors.length * 0.95)];
      console.log("Circular sweep 95th percentile radial error", p95, "px");
      expect(p95).toBeLessThan(5);
      if (laser) await a.keyboard.press("Escape");
    } else if (pointer) {
      // The synthetic pointer travels 0.42 CSS pixels/ms. Convert the
      // follower's distance behind it to time, accounting for board offset.
      const lag = motion
        .filter((m) => m.at > start + 300)
        .map((m) => Math.round(m.at - start - (m.x - offset - 440) / 0.42))
        .sort((a, b) => a - b);
      console.log(
        "Median",
        mode,
        "lag during sweep",
        lag[Math.floor(lag.length / 2)],
        "ms",
      );
      const gaps = motion.slice(1).map((m, i) => m.at - motion[i].at);
      gaps.push(start + 1000 - motion.at(-1).at);
      console.log("Longest gap", Math.max(...gaps), "ms");
      if (mode === "cursor") {
        expect(lag[Math.floor(lag.length / 2)]).toBeLessThan(150);
        expect(Math.max(...gaps)).toBeLessThan(250);
        expect(motion.length).toBeGreaterThan(20);
        const steady = motion.filter((m) => m.at > start + 250);
        const backtrack = Math.max(
          0,
          ...steady.slice(1).map((m, i) => steady[i].x - m.x),
        );
        console.log("Largest backward jump", backtrack, "px");
        expect(backtrack).toBeLessThan(4);
        // The deliberately delayed packet must not undo the final position.
        const cursor = fallback.locator('[data-cursor="' + owner + '"]');
        const actual = () =>
          cursor.evaluate((el) => el.getBoundingClientRect().left);
        const last = await a.evaluate(() => window.lastPointerX);
        await expect
          .poll(actual, { intervals: [16] })
          .toBeCloseTo(last + offset, 0);
        if (stall) {
          await fallback.waitForTimeout(250);
          expect(await actual()).toBeCloseTo(last + offset, 0);
        }
      }
      if (laser) await a.keyboard.press("Escape");
      await a.evaluate(() => {
        window.stall = false;
      });
    }
    return motion.length;
  }
  await sampleMotion("cursor");
  await sampleMotion("cursor", false, true);
  await sampleMotion("cursor", true);
  const panFrames = await sampleMotion("pan");
  const laserFrames = await sampleMotion("laser");
  await expect(fallback.locator("[data-laser]")).toHaveCount(0);
  await sampleMotion("laser", true);
  await expect(fallback.locator("[data-laser]")).toHaveCount(0);
  await a.evaluate(() => {
    window.oneWay = 130;
  });
  console.log("260 ms HTTP round trip");
  await sampleMotion("laser");
  await expect(fallback.locator("[data-laser]")).toHaveCount(0);
  await a.keyboard.press("l");
  const centerX = (page) =>
    page.locator(".react-flow").evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.left + r.width / 2;
    });
  const offset = (await centerX(fallback)) - (await centerX(a));
  await a.mouse.move(520, 340);
  await a.mouse.move(855, 340, { steps: 20 });
  await a.mouse.move(635, 340, { steps: 8 });
  const stopTime = Date.now();
  const dot = fallback.locator("[data-laser]");
  const tip = () =>
    dot.evaluate((el) => el.getBoundingClientRect().left + el.offsetWidth / 2);
  await expect
    .poll(tip, { intervals: [16], timeout: 2000 })
    .toBeCloseTo(635 + offset, 0);
  console.log("Reversed and settled in", Date.now() - stopTime, "ms");
  // Let earlier packets drain and check the pointer has stayed put.
  await fallback.evaluate(
    () => new Promise((resolve) => setTimeout(resolve, 320)),
  );
  expect(await tip()).toBeCloseTo(635 + offset, 0);
  await a.keyboard.press("Escape");
  await expect(dot).toHaveCount(0);
  await a.evaluate(() => window.restoreFetch());
  expect(panFrames).toBeGreaterThan(12);
  expect(laserFrames).toBeGreaterThan(12);
  const startZoom = await zoom(a);
  await a.getByTitle("Zoom in", { exact: true }).click();
  await expect.poll(() => zoom(a)).toBeGreaterThan(startZoom);
  await expect.poll(() => zoom(fallback)).toBeCloseTo(await zoom(a), 3);
  await fallback.keyboard.press("Escape");
  await expect(stop).toHaveCount(0);
  const original = a.viewportSize();
  await a.setViewportSize({ width: 390, height: 800 });
  const followMenu = a.getByRole("button", { name: "Follow collaborator" });
  await expect(followMenu).toBeInViewport();
  await followMenu.click();
  await expect(
    a.getByRole("button", { name: "Follow " + viewer }),
  ).toBeVisible();
  await a.keyboard.press("Escape");
  await a.setViewportSize(original);
  await a.locator('button[aria-label="People"]').click();
  await click(a, "Spotlight me");
  await click(fallback, "Follow");
  await expect(stop).toBeVisible();
  await click(b, "Dismiss spotlight");
  await click(a, "End spotlight");
  await expect(stop).toHaveCount(0);
  const border = (page) => page.locator("[data-follow-border]");
  await click(a, "Follow collaborator");
  await click(a, "Gather");
  await expect(b.getByText("Stay here · Esc")).toBeVisible();
  await expect(fallback.getByText("Stay here · Esc")).toBeVisible();
  await b.keyboard.press("Escape");
  await expect(b.getByText("Stay here · Esc")).toHaveCount(0);
  await expect(stop).toBeVisible({ timeout: 8000 });
  await expect(border(fallback)).toBeVisible();
  await expect(border(fallback)).toHaveCSS("pointer-events", "none");
  await expect(border(b)).toHaveCount(0);
  await click(a, "End gather");
  await expect(border(fallback)).toHaveCount(0);
  await click(a, "Follow collaborator");
  await click(a, "Gather");
  await expect(fallback.getByText("Stay here · Esc")).toBeVisible();
  await a.keyboard.press("Escape");
  await expect(fallback.getByText("Stay here · Esc")).toHaveCount(0);
  await expect(border(fallback)).toHaveCount(0);
  expect((await store.load(viewId)).revision).toBe(1);
  await fallback.close();
  await click(a, "Share");
  console.log(
    "HTTPS-only and mixed cursor, selection, draft, field, drag, laser, follow and spotlight previews passed",
  );

  for (const action of ["download", "people", "prepare-local"])
    expect(
      (
        await b.request.post(origin + "/api/" + action, {
          data: { id: viewId, as: viewer },
          headers: { Origin: origin },
        })
      ).status(),
    ).toBe(403);
  const viewerLibrary = await b.context().newPage();
  await viewerLibrary.goto(origin + "/?projects=1");
  await click(viewerLibrary, "Actions for shared File management");
  await expect(
    viewerLibrary.getByRole("button", { name: "Copy link" }),
  ).toBeVisible();
  await expect(
    viewerLibrary.getByRole("button", {
      name: /^(Manage collaborators|Unshare and make local|Download .ooux|Export CSV|Delete)$/,
    }),
  ).toHaveCount(0);
  await viewerLibrary.close();
  await click(a, "Manage " + viewer);
  await click(a, "Remove");
  await click(a, "Remove access");
  await expect(b.getByRole("alert")).toContainText("Access removed");
  expect(sent).toEqual([owner, owner, "unknown@example.test", viewer]);
  expect(account.inbox()).toEqual([]);
  await checkMove({ a, b, origin, store, owner, viewer, link, click });
  // Sign in directly without making a project or granting creator access.
  const guest = await browser.newPage();
  guest.setDefaultTimeout(8000);
  const welcome = guest.getByRole("dialog", { name: "New model" });
  const library = guest.getByRole("dialog", { name: "Projects", exact: true });
  const emailField = guest.getByLabel("Email address");
  const codeField = guest.getByLabel("One-time code");
  const enter = () => guest.keyboard.press("Enter");
  let uploads = 0;
  guest.on("request", (req) => {
    if (req.url() === origin + "/api/create") uploads++;
  });
  await guest.goto(origin);
  await click(welcome, "Sign in");
  await expect(emailField).toBeFocused();
  await emailField.fill("guest@example.test");
  await enter();
  await expect(codeField).toBeFocused();
  await click(guest, "Change email");
  await expect(emailField).toBeFocused();
  await emailField.fill("designer@example.test");
  await enter();
  await expect(codeField).toBeFocused();
  await codeField.fill("000000");
  await enter();
  await expect(guest.getByRole("alert")).toContainText("Invalid code");
  await expect(codeField).toBeFocused();
  await click(guest, "Resend code");
  await expect(guest.getByText(/We sent a new code/)).toBeVisible();
  await expect(codeField).toBeFocused();
  await codeField.fill("345 678");
  await expect(codeField).toHaveValue("345678");
  await enter();
  await expect(library).toContainText("designer@example.test");
  await expect(library).toContainText("No saved projects yet");
  await expect(guest.getByLabel("Beta invite code")).toHaveCount(0);
  await click(library, "Sign out");
  await expect(welcome.getByRole("button", { name: "Sign in" })).toBeVisible();
  await click(welcome, "Sign in");
  await expect(emailField).toBeFocused();
  await guest.keyboard.press("Escape");
  await click(welcome, "Skip and start blank");
  await guest.getByText("Saved locally", { exact: true }).waitFor();
  const modelId = () =>
    guest.evaluate(() => sessionStorage.getItem("objectify.project"));
  const before = await modelId();
  expect(before).toBeTruthy();
  const bar = guest.locator("nav[data-multiplayer]");
  await click(bar, "Sign in");
  await expect(emailField).toBeFocused();
  await emailField.fill("designer@example.test");
  await enter();
  await expect(codeField).toBeFocused();
  await guest.keyboard.type("345678");
  await enter();
  const accountButton = bar.getByRole("button", {
    name: "Account and projects",
  });
  await expect(accountButton).toBeVisible();
  expect(await modelId()).toBe(before);
  await expect(library).toHaveCount(0);
  await guest.reload();
  await expect(accountButton).toBeVisible();
  await accountButton.click();
  await expect(library).toContainText("designer@example.test");
  await expect(library.getByRole("article")).toHaveCount(1);
  expect(uploads).toBe(0);
  await guest.close();
  console.log(
    "Welcome and toolbar sign-in, keyboard, resend, private creation and session restore passed",
  );
  console.log(
    "Simulated Neon email verification, private link, invited viewer, stranger denial and revocation passed",
  );
} finally {
  await browser?.close();
  server.close();
  await shutdown();
  await store.close();
  if (drop) await drop();
  globalThis.fetch = realFetch;
}
