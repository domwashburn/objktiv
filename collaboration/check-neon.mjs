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
