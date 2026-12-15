import { expect } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { inspect } from "./test-db.mjs";

export const testGeoKey = randomBytes(32).toString("hex");

export async function checkLocations({
  admin,
  page,
  origin,
  id,
  shot,
  database,
}) {
  const visitor = await page();
  const endpoint = origin + "/api/open";
  const stats = async () => {
    const res = await admin.request.post(origin + "/api/admin/overview", {
      data: {},
      headers: { Origin: origin },
    });
    return (await res.json()).locations;
  };
  const headers = {
    "X-Objectify-Geo-Key": testGeoKey,
    "X-Objectify-Country": "US",
    "X-Objectify-Region": "IL",
  };
  const send = async (extra, data = {}) =>
    (
      await visitor.request.post(endpoint, {
        data,
        headers: { Origin: origin, ...headers, ...extra },
      })
    ).status();

  expect((await stats()).total).toBe(0);
  expect(await send({ Origin: "https://other.invalid" })).toBe(403);
  expect(await send({}, { country: "US" })).toBe(400);
  for (const invalid of [
    { "X-Objectify-Geo-Key": "0".repeat(64) },
    { Cookie: "objectify_session=test" },
    { DNT: "1" },
    { "Sec-GPC": "1" },
  ])
    expect(await send(invalid)).toBe(204);
  expect((await stats()).total).toBe(0);

  // Supply the trusted proxy headers only in this disposable profile.
  await visitor
    .context()
    .addCookies([{ name: "objectify_session", value: "private", url: origin }]);
  await visitor.setExtraHTTPHeaders(headers);
  const opens = [];
  visitor.on("request", (req) => {
    if (req.url() === endpoint) opens.push(req);
  });
  const response = visitor.waitForResponse(endpoint);
  await visitor.goto(origin + "/p/" + id + "?source=private");
  expect((await response).status()).toBe(204);
  const request = opens[0];
  const sent = await request.allHeaders();
  expect(sent.cookie).toBeUndefined();
  expect(sent.referer || origin + "/").toBe(origin + "/");
  expect(request.postDataJSON()).toEqual({});
  expect(await visitor.content()).not.toContain(testGeoKey);
  expect(await stats()).toEqual({
    minimum: 5,
    total: 1,
    countries: [{ name: "Other or unknown", opens: 1 }],
    states: [],
  });

  // A PWA launch can load the entire UI from cache. Report once if online
  // and never queue an offline visit for delivery after reconnect.
  await visitor.waitForFunction(() => !!navigator.serviceWorker.controller);
  const cachedOpen = visitor.waitForResponse(endpoint);
  expect((await visitor.goto(origin)).fromServiceWorker()).toBe(true);
  expect((await cachedOpen).status()).toBe(204);
  expect((await stats()).total).toBe(2);
  await visitor.context().setOffline(true);
  expect((await visitor.reload()).fromServiceWorker()).toBe(true);
  await visitor.getByRole("button", { name: "Explore sample map" }).waitFor();
  await visitor.context().setOffline(false);
  await visitor.goto(origin + "/admin");
  await visitor.getByLabel("Email address").waitFor();
  await visitor.addInitScript(() =>
    Object.defineProperty(navigator, "globalPrivacyControl", { value: true }),
  );
  await visitor.goto(origin + "/p/" + id);
  await visitor.getByLabel("Email address").waitFor();
  expect(opens).toHaveLength(2);
  await visitor.context().clearCookies();
  await visitor.setExtraHTTPHeaders({});

  for (const [country, region, opens] of [
    ["us", "il", 7],
    ["US", "CA", 6],
    ["US", "ME", 2],
    ["US", "invalid", 1],
    ["CA", "ON", 8],
    ["GB", "", 5],
    ["JP", "", 2],
    ["XX", "", 1],
  ]) {
    for (let i = 0; i < opens; i++)
      expect(
        await send({
          "X-Objectify-Country": country,
          "X-Objectify-Region": region,
        }),
      ).toBe(204);
  }
  const db = inspect(database);
  try {
    const columns = db.listen
      ? "SELECT column_name AS name FROM information_schema.columns WHERE table_name='location_opens' ORDER BY ordinal_position"
      : "PRAGMA table_info(location_opens)";
    expect((await db.sql(columns).all()).map((c) => c.name)).toEqual([
      "day",
      "country",
      "state",
      "opens",
    ]);
    expect(
      (await db.sql("SELECT opens FROM location_opens WHERE state='IL'").get())
        .opens,
    ).toBe(9);
    await db
      .sql("INSERT INTO location_opens VALUES(?,'US','TX',999)")
      .run(Math.floor(Date.now() / 86400000) - 30);
  } finally {
    await db.close();
  }
  expect(await stats()).toEqual({
    total: 34,
    minimum: 5,
    countries: [
      { name: "United States", opens: 18 },
      { name: "Canada", opens: 8 },
      { name: "United Kingdom", opens: 5 },
      { name: "Other or unknown", opens: 3 },
    ],
    states: [
      { name: "Illinois", opens: 9 },
      { name: "California", opens: 6 },
      { name: "Other or unknown", opens: 3 },
    ],
  });
  await admin.goto(origin + "/admin");
  await admin.getByText("Illinois").waitFor();
  await expect(admin.getByText("Japan")).toHaveCount(0);
  await expect(admin.getByText("Maine")).toHaveCount(0);
  await shot(admin, "admin-locations");
  await admin.setViewportSize({ width: 375, height: 740 });
  await admin
    .getByText("App opens by location")
    .evaluate((el) => el.scrollIntoView());
  await shot(admin, "admin-locations-mobile");
  await admin.setViewportSize({ width: 1350, height: 845 });
  await visitor.close();
  console.log(
    "Cookie-free opens, trusted proxy, privacy signals, location thresholds and 30-day retention passed",
  );
}
