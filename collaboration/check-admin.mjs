import { inspect } from "./test-db.mjs";
import { expect } from "@playwright/test";
import { exploreSample } from "../sample.mjs";

export async function checkAdmin({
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
  database,
}) {
  const query = async (route, actor = a) => {
    const r = await actor.request.post(origin + "/api/" + route, {
      data: {},
      headers: { Origin: origin },
    });
    expect(r.status()).toBe(200);
    return r.json();
  };
  const overview = () => query("admin/overview");
  await a.goto(origin + "/admin");
  await a.getByText("Recent activity").waitFor();
  await expect(a.getByText("Redeemed a beta code")).toBeVisible();
  const summary = await overview();
  expect(summary).toMatchObject({
    users: 4,
    signedIn: 4,
    shared: 1,
    connections: 1,
    local: { browsers: 0, min: 0, max: 0 },
  });
  expect(summary.bytes).toBeGreaterThan(0);
  const data = JSON.stringify([
    summary,
    await query("admin/users"),
    await query("beta/list"),
  ]);
  for (const privateText of [
    id,
    "File management",
    "Team review",
    betaCode,
    "hash",
    "subject",
  ])
    expect(data).not.toContain(privateText);
  await click(a, "Invitations");
  await expect(a.getByText("Redeemed", { exact: true })).toBeVisible();
  await expect(a.getByText("Revoked", { exact: true })).toBeVisible();
  await expect(a.getByText(editor, { exact: true })).toBeVisible();
  expect(await post(a, "access", { id })).toBe(403);
  for (const action of [
    "overview",
    "users",
    "grant",
    "suspend",
    "signout",
    "restore",
  ])
    expect(await post(c, "admin/" + action, { email: editor })).toBe(403);
  for (const action of ["grant", "suspend", "signout", "restore"])
    expect(await post(a, "admin/" + action, { email: owner })).toBe(403);
  expect(await post(c, "beta/list", {})).toBe(403);
  await c.goto(origin + "/admin");
  await expect(c.getByRole("alert")).toContainText("administrator access");
  await expect(c.getByText(editor)).toHaveCount(0);

  const reports = [];
  c.on("request", (req) => {
    if (req.url().endsWith("/api/local-count"))
      reports.push(req.postDataJSON());
  });
  await c.goto(origin);
  await exploreSample(c);
  await c.getByText("Saved locally", { exact: true }).waitFor();
  if (await c.getByRole("button", { name: "Show sidebar" }).isVisible())
    await click(c, "Show sidebar");
  await click(c, "Projects");
  await click(c, "Account settings");
  const consent = c.getByRole("checkbox", {
    name: "Share an approximate local model count",
  });
  await expect(consent).not.toBeChecked();
  expect(reports).toEqual([]);
  await consent.check();
  await expect
    .poll(async () => (await overview()).local)
    .toEqual({ browsers: 1, min: 1, max: 3 });
  expect(reports).toEqual([
    { token: expect.stringMatching(/^[\da-f]{64}$/), bucket: 1 },
  ]);
  const { token } = reports[0];
  expect(await post(c, "local-count", { token, bucket: 9 })).toBe(400);
  expect(await post(c, "local-count", { token, bucket: 2 })).toBe(200);
  expect((await overview()).local).toEqual({ browsers: 1, min: 4, max: 9 });
  await click(c, "View projects");
  await c.goto(origin + "/?projects=1");
  await click(c, "Account settings");
  await expect(consent).toBeChecked();
  await expect
    .poll(async () => (await overview()).local)
    .toEqual({ browsers: 1, min: 1, max: 3 });
  await shot(c, "admin-count");
  await click(a, "Overview");
  await a.getByText("1 opted-in browser", { exact: false }).waitFor();
  await shot(a, "admin-overview");
  await a.setViewportSize({ width: 375, height: 740 });
  await shot(a, "admin-mobile");
  const extra = "b".repeat(64);
  expect(await post(a, "local-count", { token: extra, bucket: 5 })).toBe(200);
  expect((await overview()).local).toEqual({ browsers: 2, min: 51, max: null });
  const { code: expired } = await query("beta/issue");
  // Age only the temporary test database so expiry checks don't depend on a timer.
  const db = inspect(database);
  try {
    expect(
      (
        await db
          .sql("SELECT count(*) AS n FROM local_counts WHERE hash IN (?,?)")
          .get(token, extra)
      ).n,
    ).toBe(0);
    await db.sql("UPDATE beta_invites SET expires=0").run();
    await db.sql("UPDATE local_counts SET updated=0 WHERE bucket=5").run();
  } finally {
    await db.close();
  }
  expect((await overview()).local).toEqual({ browsers: 1, min: 1, max: 3 });
  expect(await post(c, "beta/redeem", { code: expired })).toBe(400);
  expect((await query("beta/list")).history).toContainEqual(
    expect.objectContaining({ tail: expired.slice(-4), status: "Expired" }),
  );
  await consent.uncheck();
  await expect.poll(async () => (await overview()).local.browsers).toBe(0);
  await click(c, "View projects");
  await c.goto(origin + "/?projects=1");
  await click(c, "Account settings");
  await expect(consent).not.toBeChecked();
  expect(reports.at(-1)).toEqual({ token, bucket: null });
  console.log(
    "Admin isolation, persistent invite history, opt-in local ranges, replacement and removal passed",
  );

  await click(a, "Users");
  const search = a.getByRole("searchbox");
  await expect(a.getByText(editor)).toBeVisible();
  await shot(a, "admin-users-mobile");
  await a.setViewportSize({ width: 1350, height: 845 });
  await shot(a, "admin-users");
  const action = async (label) => {
    await click(a, label);
    await click(a, "Confirm " + label.toLowerCase());
  };
  await search.fill("stranger");
  await expect(a.getByText(editor)).toHaveCount(0);
  await action("Grant beta access");
  await expect(a.getByText("Beta", { exact: true })).toBeVisible();
  expect((await query("session", c)).beta).toBe(true);
  await search.fill(editor);
  await action("Revoke sessions");
  await expect(b.getByRole("alert")).toContainText("Signed out");
  expect(await post(b, "library", {})).toBe(401);
  await b.reload();
  await verify(b, editor);
  await synced(b);
  await action("Suspend");
  await expect(b.getByRole("alert")).toContainText("Account suspended");
  expect(await post(b, "library", {})).toBe(401);
  const login = await page();
  await login.goto(origin + "/admin/");
  await login.getByLabel("Email address").fill(editor);
  await click(login, "Send code");
  const mailbox = await page();
  await mailbox.goto(origin + "/local-inbox");
  const code = await mailbox
    .getByRole("article")
    .filter({ hasText: editor })
    .locator("code")
    .first()
    .innerText();
  await mailbox.close();
  await login.getByLabel("One-time code").fill(code);
  await click(login, "Verify code");
  await expect(login.getByRole("alert")).toContainText("suspended");
  await login.close();
  await action("Restore access");
  await expect(a.getByRole("status")).toContainText("Restored account");
  expect(await post(b, "library", {})).toBe(401);
  await b.reload();
  await verify(b, editor);
  await synced(b);
  expect(await post(b, "access", { id })).toBe(200);
  console.log(
    "Account search, granting beta, forced sign-out, suspension, restore and preserved ownership passed",
  );
}
