import { temporaryDatabase } from "./test-db.mjs";
import { chromium, expect } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { sqlite } from "./sqlite.mjs";
import { checkLocations, testGeoKey } from "./check-locations.mjs";
import { checkAdmin } from "./check-admin.mjs";
import { checkOAuth } from "./check-oauth.mjs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { exploreSample } from "../sample.mjs";
import { changes, applyChanges, ConcurrentEdit } from "../changes.ts";

const fixture = {
  objects: [
    { id: "1", name: "A", x: 5 },
    { id: "2", name: "B", x: 0 },
  ],
};
const edit = changes(fixture, {
  objects: [{ id: "1", name: "Test", x: 5 }, fixture.objects[1]],
});
expect(
  applyChanges({ objects: [{ id: "1", name: "A", x: 11 }] }, edit).objects[0],
).toEqual({ id: "1", name: "Test", x: 11 });
expect(() =>
  applyChanges({ objects: [{ id: "1", name: "Changed" }] }, edit),
).toThrow(ConcurrentEdit);
expect(() =>
  applyChanges(fixture, [{ path: ["__proto__", "name"], value: "wrong" }]),
).toThrow(ConcurrentEdit);

const data = await mkdtemp(join(tmpdir(), "objectify-multiplayer-"));
const port = String(22000 + Math.floor(Math.random() * 16000));
const origin = "http://127.0.0.1:" + port;
let server, browser;
const drop = process.env.OBJECTIFY_TEST_SOCKET && (await temporaryDatabase());
async function start(mock = false) {
  const options = mock
    ? ["--import", "./collaboration/mock-providers.mjs"]
    : [];
  server = spawn(process.execPath, [...options, "collaboration/server.mjs"], {
    env: {
      ...process.env,
      PORT: port,
      OBJECTIFY_DATA: data,
      OBJECTIFY_ORIGIN: "",
      OBJECTIFY_BETA_ADMIN: owner,
      OBJECTIFY_GEO_KEY: mock ? testGeoKey : "",
      GOOGLE_CLIENT_ID: mock ? "google-test" : "",
      GOOGLE_CLIENT_SECRET: mock ? "google-secret" : "",
      OPENAI_CLIENT_ID: mock ? "chatgpt-test" : "",
      OPENAI_CLIENT_SECRET: mock ? "chatgpt-secret" : "",
      OPENAI_CLIENT_AUTH: "",
      SMTP_URL: "",
      MAIL_FROM: "",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await Promise.race([
    once(server.stdout, "data"),
    once(server, "exit").then(() => {
      throw Error("Unexpected server exit");
    }),
  ]);
}
async function stop() {
  if (server?.exitCode === null && !server.signalCode) {
    server.kill();
    await once(server, "exit");
  }
}
const click = (p, name) => p.getByRole("button", { name, exact: true }).click();
const errors = [],
  frames = [];
const owner = "owner@example.test",
  editor = "editor@example.test";
async function page() {
  const p = await browser.newPage({ viewport: { width: 1350, height: 845 } });
  p.setDefaultTimeout(7500);
  p.on("pageerror", (e) => {
    console.log(e.message);
    errors.push(e.message);
  });
  p.on("websocket", (ws) =>
    ws.on("framesent", (e) => frames.push(JSON.parse(e.payload.toString()))),
  );
  return p;
}
const shot = async (p, file) => {
  if (process.env.OBJECTIFY_SHOTS)
    await p.screenshot({
      path: join(process.env.OBJECTIFY_SHOTS, file + ".png"),
    });
};
const post = (p, action, body) =>
  p.evaluate(
    async ({ action, body }) => {
      const result = await fetch("/api/" + action, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return result.status;
    },
    { action, body },
  );
const inbox = () => fetch(origin + "/local-inbox").then((r) => r.text());
async function verify(p, email) {
  await p.getByLabel("Email address").fill(email);
  const response = p.waitForResponse((r) => r.url().endsWith("/api/code"));
  await click(p, "Send code");
  const { challenge } = await (await response).json();
  await p.getByLabel("One-time code").waitFor();
  const tab = p.waitForEvent("popup");
  await p.getByRole("link", { name: "Open local test inbox" }).click();
  const mailbox = await tab;
  const code = await mailbox
    .getByRole("article")
    .filter({ hasText: email })
    .locator("code")
    .first()
    .innerText();
  await mailbox.close();
  await p.getByLabel("One-time code").fill(code);
  await click(p, "Verify code");
  await p.getByLabel("One-time code").waitFor({ state: "hidden" });
  expect(await post(p, "verify", { challenge, code })).toBe(401);
}
const tab = (p, name) => p.getByRole("link", { name, exact: true }).click();
const names = (p) => p.locator("tbody").getByLabel("Name", { exact: true });
async function name(p, index, value) {
  await names(p).nth(index).fill(value);
  await names(p).nth(index).press("Enter");
}
const synced = (p) =>
  p.locator("aside").getByText("Synced", { exact: true }).waitFor();
let a, b, c, v;
const viewer = "viewer@example.test";
const manageViewer = async (action) => {
  await click(a, "Manage " + viewer);
  await click(a, action);
};
const viewOnly = async () => {
  await expect(v.getByText("View only", { exact: true })).toBeVisible();
  await expect(
    v.getByRole("button", { name: /^(Add object|Share|Save version|Undo)$/ }),
  ).toHaveCount(0);
  await expect(
    v.locator("textarea, input:not([type=search]), [contenteditable=true]"),
  ).toHaveCount(0);
};
async function checkMemberUpgrade() {
  const file = join(data, "legacy.sqlite");
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE editors (project TEXT, email TEXT NOT NULL, joined INTEGER, PRIMARY KEY(project,email));
    CREATE INDEX byEmail ON editors(email);
    INSERT INTO editors VALUES('existing','joined@example.test',123),('existing','pending@example.test',NULL);`);
  db.close();
  const migrated = sqlite(file);
  try {
    expect(
      await migrated.member("existing", "joined@example.test"),
    ).toMatchObject({
      role: "editor",
      joined: 123,
    });
    expect(
      await migrated.member("existing", "pending@example.test"),
    ).toMatchObject({
      role: "editor",
      joined: null,
    });
    console.log("Existing and pending editor invitations preserved on upgrade");
  } finally {
    migrated.close();
  }
}
try {
  await checkMemberUpgrade();
  await start();
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  });
  a = await page();
  b = await page();
  c = await page();
  await a.goto(origin);
  await exploreSample(a);
  await a.getByText("Saved locally", { exact: true }).waitFor();
  const id = await a.evaluate(() =>
    sessionStorage.getItem("objectify.project"),
  );
  const url = origin + "/p/" + id;
  await click(a, "Share");
  await a.getByLabel("Email address").waitFor();
  await shot(a, "enable");
  await expect(a.getByRole("button", { name: /Continue with/ })).toHaveCount(0);
  expect(
    await post(a, "oauth/start", {
      provider: "google",
      flow: "share",
      path: "/",
    }),
  ).toBe(400);
  expect(await post(a, "beta/issue", {})).toBe(401);
  expect(await post(a, "admin/overview", {})).toBe(401);
  expect(await post(a, "local-count", {})).toBe(401);
  await verify(a, owner);
  await click(a, "Start sharing");
  await a.getByLabel("Invite by email").waitFor();
  expect(a.url()).toBe(url);
  await a.getByLabel("Invite by email").fill(editor);
  await expect(a.getByLabel("Invite role")).toHaveValue("viewer");
  await a.getByLabel("Invite role").selectOption("editor");
  await click(a, "Invite");
  await a.getByText("Invited", { exact: true }).waitFor();
  expect(await inbox()).toContain(url);
  console.log(
    "Owner verification, one-time codes, stable project link and email invitation passed",
  );
  // A pending invite has no recipient. Even native pointer input on the
  // canvas should produce no ephemeral writes while the owner is alone.
  const solo = frames.length;
  await a.locator(".react-flow__pane").evaluate((el) => {
    for (let x = 0; x < 50; x++)
      el.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          clientX: 440 + x,
          clientY: 330,
        }),
      );
  });
  await c.goto(url);
  await verify(c, "stranger@example.test");
  expect(frames.slice(solo).filter((f) => f.type === "activity")).toHaveLength(
    0,
  );
  console.log("Solo pointer sweep sent zero activity packets");
  await expect(c.getByRole("alert")).toContainText("invited");
  expect(await post(c, "versions", { id })).toBe(403);
  const socketAllowed = await c.evaluate(
    (id) =>
      new Promise((resolve) => {
        const ws = new WebSocket(
          location.origin.replace("http", "ws") + "/live/" + id,
        );
        ws.onopen = () => {
          ws.close();
          resolve(true);
        };
        ws.onerror = () => resolve(false);
      }),
    id,
  );
  expect(socketAllowed).toBe(false);
  await b.goto(url);
  await b.getByLabel("Email address").waitFor();
  await shot(b, "join");
  await verify(b, editor);
  await synced(b);
  await a.getByText("2 online").waitFor();
  expect(await post(b, "create", { id })).toBe(403);
  expect(await post(b, "beta/issue", {})).toBe(403);
  expect(await post(a, "transfer", { id, email: editor })).toBe(403);
  await expect(a.getByLabel("Invite role")).toHaveValue("viewer");
  await a.getByLabel("Invite by email").fill(viewer);
  await click(a, "Invite");
  const viewerMenu = a.getByRole("button", { name: "Manage " + viewer });
  await expect(viewerMenu).toHaveText("Viewer");
  expect(await inbox()).toContain("Invitation to view in Objectify");
  await manageViewer("Make editor");
  await expect(viewerMenu).toHaveText("Editor");
  await manageViewer("Make viewer");
  await expect(viewerMenu).toHaveText("Viewer");
  await manageViewer("Resend invite");
  await expect(viewerMenu).toHaveAttribute("aria-expanded", "false");
  expect(await post(a, "invite", { id, email: viewer, role: "editor" })).toBe(
    409,
  );
  expect(await post(a, "role", { id, email: viewer, role: "owner" })).toBe(400);
  expect(await post(b, "role", { id, email: viewer, role: "editor" })).toBe(
    403,
  );
  v = await page();
  const received = [];
  v.on("websocket", (socket) =>
    socket.on("framereceived", (e) =>
      received.push(JSON.parse(e.payload.toString()).type),
    ),
  );
  await v.goto(url);
  await verify(v, viewer);
  await viewOnly();
  await a.getByText("3 online").waitFor();
  await v.locator(".react-flow__edge").first().waitFor();
  await shot(v, "viewer");
  await click(v, "People");
  await expect(v.locator(":popover-open")).toContainText(editor);
  await v.keyboard.press("Escape");
  const fileCard = (p) =>
    p
      .locator(".react-flow__node")
      .filter({ has: p.locator('header strong[title="File"]') })
      .first();
  const title = (p) => fileCard(p).locator("header strong");
  const cardId = await fileCard(b).getAttribute("data-id");
  const remote = v.locator('.react-flow__node[data-id="' + cardId + '"]');
  const writes = () => frames.filter((f) => f.type === "edit").length;
  const count = writes();
  await title(b).hover();
  const cursor = v.locator('[data-cursor="' + editor + '"]');
  await expect(cursor).toBeVisible();
  // Compare screen pixels with each canvas's own transform. The remote
  // pointer stays anchored to the same model point across independent zoom.
  const camera = (page) =>
    page.locator(".react-flow__viewport").evaluate((node) => {
      const origin = node.closest(".react-flow").getBoundingClientRect();
      const t = new DOMMatrix(node.style.transform);
      return { x: origin.x + t.e, y: origin.y + t.f, zoom: t.a };
    });
  const prior = await camera(v);
  await v.getByTitle("Zoom in", { exact: true }).click();
  await expect
    .poll(async () => (await camera(v)).zoom)
    .toBeGreaterThan(prior.zoom);
  const coords = await title(b).boundingBox();
  const px = Math.round(coords.x + coords.width / 2),
    py = Math.round(coords.y + coords.height / 2);
  await b.mouse.move(px, py);
  const sender = await camera(b);
  await expect
    .poll(async () => {
      const here = await camera(v);
      const tip = await cursor.boundingBox();
      return Math.hypot(
        tip.x - here.x - ((px - sender.x) * here.zoom) / sender.zoom,
        tip.y - here.y - ((py - sender.y) * here.zoom) / sender.zoom,
      );
    })
    .toBeLessThan(0.5);
  console.log("Zoom-independent WebSocket cursor placement passed");
  await v.getByTitle("Zoom out", { exact: true }).click();
  await expect
    .poll(async () => (await camera(v)).zoom)
    .toBeCloseTo(prior.zoom, 3);
  const before = await remote.evaluate((n) => n.style.transform);
  const bounds = await title(b).boundingBox();
  await b.mouse.down();
  await b.mouse.move(bounds.x + 100, bounds.y + 80, { steps: 6 });
  await expect
    .poll(() => remote.evaluate((n) => n.style.transform))
    .not.toBe(before);
  await b.keyboard.press("Escape");
  await b.mouse.up();
  await expect
    .poll(() => remote.evaluate((n) => n.style.transform))
    .toBe(before);
  const section = b.locator('[data-section="Content"]');
  const grip = section.getByTitle("Drag section • Double-click to rename");
  await grip.hover();
  await b.mouse.down();
  const gripBox = await grip.boundingBox();
  await b.mouse.move(gripBox.x + 50, gripBox.y + 45, { steps: 6 });
  await expect
    .poll(() => remote.evaluate((n) => n.style.transform))
    .not.toBe(before);
  await b.keyboard.press("Escape");
  await b.mouse.up();
  await expect
    .poll(() => remote.evaluate((n) => n.style.transform))
    .toBe(before);
  await title(b).dblclick();
  const draft = b.getByLabel("Object name", { exact: true });
  const started = Date.now();
  await draft.fill("Uncommitted name");
  await expect(remote.locator("header strong")).toHaveText("Uncommitted name");
  console.log(
    "Inline preview observed after",
    Date.now() - started,
    "ms (includes Playwright polling)",
  );
  await draft.press("Escape");
  await expect(remote.locator("header strong")).toHaveText("File");
  expect(writes()).toBe(count);
  // Hold the confirmed edit back while pointer activity continues. No
  // transient frame may clear the draft or rewind the cursor during the save.
  await title(b).dblclick();
  await draft.fill("Saving name");
  await expect(remote.locator("header strong")).toHaveText("Saving name");
  await b.evaluate(() => {
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      if (typeof data !== "string" || JSON.parse(data).type !== "edit")
        return send.call(this, data);
      window.releaseEdit = () => {
        WebSocket.prototype.send = send;
        send.call(this, data);
      };
    };
  });
  await draft.press("Enter");
  await b.waitForFunction(() => !!window.releaseEdit);
  const priorTip = await cursor.evaluate((el) => el.style.translate);
  await b.mouse.move(px + 90, py + 45, { steps: 8 });
  await expect
    .poll(() => cursor.evaluate((el) => el.style.translate))
    .not.toBe(priorTip);
  await expect(remote.locator("header strong")).toHaveText("Saving name");
  await b.evaluate(() => window.releaseEdit());
  await synced(b);
  await expect(remote.locator("header strong")).toHaveAttribute(
    "title",
    "Saving name",
  );
  await b
    .locator('.react-flow__node[data-id="' + cardId + '"] header strong')
    .dblclick();
  await draft.fill("File");
  await draft.press("Enter");
  await synced(b);
  await expect(remote.locator("header strong")).toHaveAttribute(
    "title",
    "File",
  );
  expect(writes()).toBe(count + 2);
  console.log("Cursor kept moving through an outstanding draft commit");
  const actions = fileCard(b).getByRole("button", {
    name: "Actions",
    exact: true,
  });
  await actions.click();
  await expect(
    remote.locator(
      '[data-group="actions"] button[aria-label="Actions"][aria-expanded]',
    ),
  ).toHaveAttribute("aria-expanded", "true");
  await v.reload();
  await expect(
    remote.locator(
      '[data-group="actions"] button[aria-label="Actions"][aria-expanded]',
    ),
  ).toHaveAttribute("aria-expanded", "true");
  await actions.click();
  await synced(b);
  await b.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (value) => {
          window.link = value;
        },
      },
    }),
  );
  await title(b).click();
  await b.getByRole("button", { name: "Copy link to selection" }).waitFor();
  await b.keyboard.press("Control+l");
  const direct = await b.evaluate(() => window.link);
  expect(direct).toBe(url + "#object=" + encodeURIComponent(cardId));
  await v.goto(direct);
  await v.reload();
  await expect(v.getByRole("region", { name: "Details" })).toContainText(
    "File",
  );
  await click(v, "Close details");
  await v.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (value) => {
          window.link = value;
        },
      },
    }),
  );
  await click(v, "Copy link to view");
  const viewLink = await v.evaluate(() => window.link);
  expect(viewLink).toContain("#view=");
  await v.goto(url + "#view=100,200,1.25");
  await expect(v.getByTitle("Reset to 100%")).toHaveText("125%");
  await v.goto(viewLink);
  const zoom = Number(
    new URLSearchParams(new URL(viewLink).hash.slice(1))
      .get("view")
      .split(",")[2],
  );
  await expect(v.getByTitle("Reset to 100%")).toHaveText(
    Math.round(zoom * 100) + "%",
  );
  await v.goto(url);
  await v.reload();
  await viewOnly();
  console.log(
    "Live cursors, drag and text cancellation, saved expansion and direct links passed",
  );
  await click(v, "View File");
  await v.getByRole("region", { name: "Details" }).waitFor();
  await shot(v, "viewer-details");
  await click(v, "Isolate path");
  await click(v, "Exit isolate path");
  await click(v, "Close details");
  await v.setViewportSize({ width: 375, height: 740 });
  await expect(v.locator("[data-live-board]")).toBeInViewport({ ratio: 0.8 });
  await shot(v, "viewer-mobile");
  await v.setViewportSize({ width: 1350, height: 845 });
  await expect(v.getByRole("link", { name: /^(Table|Agents)$/ })).toHaveCount(
    0,
  );
  await viewOnly();

  await viewOnly();
  await v.getByRole("searchbox").fill("file");
  await expect(
    v.getByRole("button", { name: "View File", exact: true }),
  ).toBeVisible();
  await v.getByRole("searchbox").clear();
  await v.keyboard.press("Control+Alt+s");
  await expect(v.getByRole("dialog")).toHaveCount(0);
  for (const action of [
    "invite",
    "remove",
    "role",
    "transfer",
    "restore",
    "edit-version",
    "save-version",
    "versions",
    "version",
  ])
    expect(await post(v, action, { id, email: viewer, role: "editor" })).toBe(
      403,
    );
  expect(await post(a, "transfer", { id, email: viewer })).toBe(403);
  // Verify that a direct write over an open read-only socket has no effect.
  const denied = await v.evaluate(
    (id) =>
      new Promise((resolve, reject) => {
        const socket = new WebSocket(
          location.origin.replace("http", "ws") + "/live/" + id,
        );
        const timeout = setTimeout(
          () => reject(Error("No reply to read-only write")),
          3500,
        );
        socket.onmessage = (e) => {
          const frame = JSON.parse(e.data);
          if (frame.type === "snapshot") {
            socket.send(
              JSON.stringify({
                type: "edit",
                revision: frame.revision,
                tx: crypto.randomUUID(),
                ops: [
                  {
                    path: ["title"],
                    before: frame.model.title,
                    value: "Forbidden",
                  },
                ],
              }),
            );
          } else if (frame.type === "role") {
            clearTimeout(timeout);
            socket.close();
            resolve(frame);
          }
        };
      }),
    id,
  );
  expect(denied).toMatchObject({ type: "role", role: "viewer" });
  expect(received).not.toContain("people");
  await expect(
    v.getByRole("heading", { name: "File management" }),
  ).toBeVisible();
  await v.getByRole("link", { name: "Projects" }).click();
  await expect(v.getByRole("article")).toContainText("Shared · Viewer");
  await click(v, "Open shared File management");
  await viewOnly();

  await a.getByText("3 online").waitFor();
  console.log(
    "Viewer invite, pending role changes, private membership, shared canvas and write restrictions passed",
  );
  await shot(a, "share");
  await a.setViewportSize({ width: 375, height: 740 });
  await shot(a, "mobile");
  await a.setViewportSize({ width: 1350, height: 845 });
  await click(a, "Close dialog");
  await click(a, "Show sidebar");
  await click(a, "Projects");
  await expect(a.getByRole("article")).toHaveCount(1);
  await expect(
    a.getByRole("button", { name: "Open shared File management" }),
  ).toBeVisible();
  const popup = a.waitForEvent("popup");
  await tab(a, "Admin");
  const admin = await popup;
  admin.setDefaultTimeout(7500);
  await admin.getByText("Live connections").waitFor();
  await expect(admin.getByText("Location reporting is off.")).toBeVisible();
  await expect(a.locator("html")).not.toHaveAttribute(
    "data-location-stats",
    "",
  );
  await click(admin, "Invitations");
  await click(admin, "Generate invite code");
  const codeInput = admin.getByLabel("New beta invite code");
  const revoked = await codeInput.inputValue();
  expect(revoked).toMatch(/^OOUX(-[A-Z0-9]{4}){3}$/);
  await click(admin, "Revoke code ending in " + revoked.slice(-4));
  await expect(codeInput).toHaveCount(0);
  expect(await post(b, "beta/redeem", { code: revoked })).toBe(400);
  await click(admin, "Generate invite code");
  const betaCode = await codeInput.inputValue();
  await shot(admin, "beta-admin");
  await admin.close();
  await click(a, "Close projects");
  const localCopy = await a.evaluate(async (id) => {
    const get = (req) =>
      new Promise((resolve) => (req.onsuccess = () => resolve(req.result)));
    const db = await get(indexedDB.open("objectify"));
    const result = await get(
      db.transaction("models").objectStore("models").get(id),
    );
    db.close();
    return result;
  }, id);
  expect(localCopy).toBeUndefined();
  for (const action of [
    "invite",
    "remove",
    "transfer",
    "restore",
    "edit-version",
  ])
    expect(await post(b, action, { id, email: owner })).toBe(403);
  console.log(
    "Access denied to non-members, owner-only actions, presence and one library entry passed",
  );
  await Promise.all([tab(a, "Table"), tab(b, "Table")]);
  await Promise.all([name(a, 0, "Owner change"), name(b, 1, "Editor change")]);
  await expect(names(a).nth(1)).toHaveValue("Editor change");
  await expect(names(b).first()).toHaveValue("Owner change");
  await expect(
    v.getByRole("button", { name: "View Owner change", exact: true }),
  ).toBeVisible();
  await synced(a);
  await synced(b);
  expect(frames.filter((f) => f.type === "edit").length).toBeGreaterThanOrEqual(
    2,
  );
  expect(frames.every((f) => JSON.stringify(f).length < 1000)).toBe(true);
  console.log(
    "Concurrent edits merged, edit bytes:",
    frames
      .filter((f) => f.type === "edit")
      .map((f) => JSON.stringify(f).length),
  );
  // Keep the editor open while a different field is committed remotely.
  await names(a).first().hover();
  await a.getByTitle("Expand Owner change", { exact: true }).click();
  const panel = a.getByRole("dialog");
  await panel
    .getByLabel("Definition", { exact: true })
    .fill("Definition in progress");
  await expect(
    b.locator("tbody").getByLabel("Definition", { exact: true }).first(),
  ).toContainText("Definition in progress");
  await name(b, 0, "Changed by editor");
  await synced(b);
  await panel
    .getByLabel("Definition", { exact: true })
    .fill("Definition complete");
  await panel.getByRole("button", { name: "Done", exact: true }).click();
  await expect(names(a).first()).toHaveValue("Changed by editor");
  await expect(
    b.locator("tbody").getByLabel("Definition", { exact: true }).first(),
  ).toContainText("Definition complete");
  await name(a, 0, "Owner change");
  await expect(names(b).first()).toHaveValue("Owner change");
  // Simulate a client with delayed outbound delivery, then edit the same field.
  await b.evaluate(() => {
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      if (JSON.parse(data).type !== "edit") return send.call(this, data);
      WebSocket.prototype.send = send;
      window.releaseEdit = () => send.call(this, data);
    };
  });
  await name(b, 1, "Mine");
  await b.waitForFunction(() => !!window.releaseEdit);
  await name(a, 1, "Theirs");
  await b.getByText("Theirs", { exact: true }).last().waitFor();
  await b.evaluate(() => window.releaseEdit());
  await click(b, "Use my value");
  await expect(names(a).nth(1)).toHaveValue("Mine");
  await synced(a);
  await synced(b);
  console.log(
    "Concurrent record drafts, same-field conflict and explicit resolution passed",
  );
  await click(a, "File management");
  await click(a, "Rename model");
  await a.getByLabel("Model name").fill("Renamed");
  await name(b, 4, "Other record");
  await synced(b);
  await click(a, "Save");
  await expect(names(a).nth(4)).toHaveValue("Other record");
  await click(b, "Renamed");
  await click(b, "Rename model");
  await b.getByLabel("Model name").fill("File management");
  await click(b, "Save");
  await click(a, "File management");
  await click(a, "Save version");
  await a.getByLabel("Version name").fill("Team review");
  await click(a, "Save version");
  await a.getByRole("button", { name: "View history" }).waitFor();
  await name(b, 0, "After review");
  await expect(names(a).first()).toHaveValue("After review");
  await click(a, "File management");
  await click(a, "Version history");
  await a.getByRole("button", { name: /Team review/ }).click();
  await click(a, "Restore…");
  await click(a, "Restore version");
  await expect(names(b).first()).toHaveValue("Owner change");
  await click(b, "File management");
  await click(b, "Version history");
  await b.getByRole("button", { name: /Before restore/ }).click();
  await expect(b.getByRole("button", { name: "Restore…" })).toHaveCount(0);
  await click(b, "Close dialog");
  console.log(
    "Shared versions, owner restore and pre-restore safety copy passed",
  );
  // Drop a write immediately before the socket sends it. On a new connection
  // it should rebase on top of an unrelated update made by the owner.
  await b.evaluate(() => {
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      if (JSON.parse(data).type !== "edit") return send.call(this, data);
      WebSocket.prototype.send = send;
      window.interrupted = true;
    };
  });
  await name(b, 3, "Waiting for acknowledgement");
  await b.waitForFunction(() => window.interrupted === true);
  await b.context().setOffline(true);
  await b.getByRole("dialog", { name: "Reconnecting…" }).waitFor();
  await name(a, 2, "While disconnected");
  await synced(a);
  await b.context().setOffline(false);
  await expect(names(b).nth(2)).toHaveValue("While disconnected", {
    timeout: 14000,
  });
  await expect(names(a).nth(3)).toHaveValue("Waiting for acknowledgement");
  await synced(b);
  if (await b.getByRole("button", { name: "Show sidebar" }).isVisible())
    await click(b, "Show sidebar");
  await click(b, "Projects");
  await click(b, "Beta access");
  await b.getByLabel("Beta invite code").fill(betaCode.toLowerCase());
  await shot(b, "beta-editor");
  await click(b, "Activate beta access");
  await b.getByText(/Beta access active/).waitFor();
  await click(b, "View projects");
  await click(b, "Close projects");
  expect(await post(c, "beta/redeem", { code: betaCode })).toBe(400);
  expect(await post(b, "beta/issue", {})).toBe(403);
  console.log(
    "Admin-only beta invites, revocation, creator activation and replay rejection passed",
  );
  await stop();
  await start(true);
  await a.reload();
  await b.reload();
  await synced(a);
  await synced(b);
  await expect(names(a).nth(2)).toHaveValue("While disconnected");
  await expect(names(b).nth(3)).toHaveValue("Waiting for acknowledgement");
  console.log(
    "Offline pause, reconnect, server restart and persisted project passed",
  );
  await v.reload();
  await viewOnly();
  await expect(
    v.getByRole("button", { name: "View While disconnected", exact: true }),
  ).toBeVisible();
  await click(a, "Share");
  await manageViewer("Make editor");
  await tab(v, "Table");
  await synced(v);
  await name(v, 5, "Promoted editor");
  await synced(v);
  await expect(names(a).nth(5)).toHaveValue("Promoted editor");
  await manageViewer("Make viewer");
  await viewOnly();
  await expect(
    v.getByRole("button", { name: "View Promoted editor", exact: true }),
  ).toBeVisible();
  expect(await post(v, "save-version", { id })).toBe(403);
  // If an editor loses access while offline, no buffered change can be
  // committed on reconnect or after a later promotion.
  await manageViewer("Make editor");
  await tab(v, "Table");
  await synced(v);
  await v.evaluate(() => {
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      if (JSON.parse(data).type !== "edit") return send.call(this, data);
      WebSocket.prototype.send = send;
      window.delayedViewerEdit = true;
    };
  });
  await name(v, 5, "Unsent change");
  await v.waitForFunction(() => window.delayedViewerEdit);
  await v.context().setOffline(true);
  await v.getByRole("dialog", { name: "Reconnecting…" }).waitFor();
  await manageViewer("Make viewer");
  await expect(viewerMenu).toHaveText("Viewer");
  await v.context().setOffline(false);
  await viewOnly();
  await expect(v.getByRole("alert")).toContainText("Unsent edits");
  await manageViewer("Make editor");
  await tab(v, "Table");
  await synced(v);
  await expect(names(v).nth(5)).toHaveValue("Promoted editor");
  await expect(names(a).nth(5)).toHaveValue("Promoted editor");
  await manageViewer("Make viewer");
  await viewOnly();
  await manageViewer("Remove");
  await click(a, "Remove access");
  await expect(v.getByRole("alert")).toContainText("Access removed");
  expect(await post(v, "access", { id })).toBe(403);
  await v.reload();
  await expect(v.getByRole("alert")).toContainText("invited");
  console.log(
    "Viewer persistence, live promotion, demotion and revocation passed",
  );
  await click(a, "Manage " + editor);
  await click(a, "Make owner");
  await click(a, "Transfer ownership");
  await a.getByText("Ownership transferred").waitFor();
  expect(await post(a, "invite", { id, email: "new@example.test" })).toBe(403);
  await click(b, "Share");
  await click(b, "Manage " + owner);
  await click(b, "Remove");
  await click(b, "Remove access");
  await expect(a.getByRole("alert")).toContainText("Access removed");
  expect(await post(a, "access", { id })).toBe(403);
  await a.reload();
  await expect(a.getByRole("alert")).toContainText("invited");
  await checkLocations({
    admin: a,
    page,
    origin,
    id,
    shot,
    database: join(data, "collaboration.sqlite"),
  });
  await checkAdmin({
    a,
    b,
    c,
    id,
    page,
    origin,
    owner,
    editor,
    shot,
    click,
    post,
    verify,
    synced,
    betaCode,
    database: join(data, "collaboration.sqlite"),
  });
  await checkOAuth({ page, url, origin, editor, owner, shot, synced, click });
  expect(errors).toEqual([]);
  console.log(
    "Ownership transfer, immediate revocation and fresh access checks passed",
  );
} catch (e) {
  for (const [name, p] of [
    ["owner", a],
    ["editor", b],
    ["guest", c],
    ["viewer", v],
  ])
    if (p) {
      console.log(
        name,
        p.url(),
        (
          await p
            .locator("body")
            .innerText({ timeout: 1000 })
            .catch(() => "Page unavailable")
        ).slice(-430),
      );
      await shot(p, "error-" + name).catch(() => {});
    }
  throw e;
} finally {
  await browser?.close();
  await stop();
  if (drop) await drop();
  await rm(data, { recursive: true, force: true });
}
