import { chromium, expect } from "@playwright/test";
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
let a, b, c;
try {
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
  await verify(a, owner);
  await click(a, "Start sharing");
  await a.getByLabel("Invite an editor").waitFor();
  expect(a.url()).toBe(url);
  await a.getByLabel("Invite an editor").fill(editor);
  await click(a, "Invite");
  await a.getByText("Invited", { exact: true }).waitFor();
  expect(await inbox()).toContain(url);
  console.log(
    "Owner verification, one-time codes, stable project link and email invitation passed",
  );
  await c.goto(url);
  await verify(c, "stranger@example.test");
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
  await click(a, "Beta invites");
  await click(a, "Generate invite code");
  const codeInput = a.getByLabel("New beta invite code");
  const revoked = await codeInput.inputValue();
  expect(revoked).toMatch(/^OOUX(-[A-Z0-9]{4}){3}$/);
  await click(a, "Revoke code ending in " + revoked.slice(-4));
  await expect(codeInput).toHaveCount(0);
  expect(await post(b, "beta/redeem", { code: revoked })).toBe(400);
  await click(a, "Generate invite code");
  const betaCode = await codeInput.inputValue();
  await shot(a, "beta-admin");
  await click(a, "View projects");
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
  await synced(a);
  await synced(b);
  expect(frames.length).toBeGreaterThanOrEqual(2);
  expect(frames.every((f) => JSON.stringify(f).length < 1000)).toBe(true);
  console.log(
    "Concurrent edits merged, edit bytes:",
    frames.map((f) => JSON.stringify(f).length),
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
    WebSocket.prototype.send = function () {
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
  await click(a, "Share");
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
  await checkOAuth({ page, url, origin, editor, shot, synced, click });
  expect(errors).toEqual([]);
  console.log(
    "Ownership transfer, immediate revocation and fresh access checks passed",
  );
} catch (e) {
  for (const [name, p] of [
    ["owner", a],
    ["editor", b],
    ["guest", c],
  ])
    if (p) {
      console.log(
        name,
        p.url(),
        (await p.locator("body").innerText()).slice(-430),
      );
      await shot(p, "error-" + name);
    }
  throw e;
} finally {
  await browser?.close();
  await stop();
  await rm(data, { recursive: true, force: true });
}
