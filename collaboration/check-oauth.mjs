import { expect } from "@playwright/test";
import { exploreSample } from "../sample.mjs";

function callback(auth, claims, invalidSignature = false) {
  const params = new URL(auth).searchParams;
  expect(params.get("code_challenge_method")).toBe("S256");
  expect(params.get("response_type")).toBe("code");
  expect(params.get("scope")).toBe("openid profile email");
  expect(params.has("client_secret")).toBe(false);
  const result = new URL(params.get("redirect_uri"));
  const payload = {
    challenge: params.get("code_challenge"),
    callback: result.href,
    claims: { nonce: params.get("nonce"), ...claims },
    invalidSignature,
  };
  result.searchParams.set("state", params.get("state"));
  result.searchParams.set(
    "code",
    Buffer.from(JSON.stringify(payload)).toString("base64url"),
  );
  return result.href;
}

export async function checkOAuth({
  page,
  url,
  origin,
  editor,
  owner,
  shot,
  synced,
  click,
}) {
  const p = await page();
  const post = (action, data = {}) =>
    p.request.post(origin + "/api/" + action, {
      data,
      headers: { Origin: origin },
    });
  const session = async () => (await post("session")).json();
  const user = { sub: "editor-id", email: editor, hd: "example.test" };
  const flow = { provider: "chatgpt", path: "/", flow: "projects" };
  expect(
    (await post("oauth/start", { ...flow, path: "//other.invalid" })).status(),
  ).toBe(400);

  async function start(
    extra = {},
    invalidSignature = false,
    provider = "chatgpt",
  ) {
    const { url } = await (
      await post("oauth/start", { ...flow, provider })
    ).json();
    return callback(url, { ...user, ...extra }, invalidSignature);
  }
  async function finish(link) {
    const response = await p.request.get(link, { maxRedirects: 0 });
    expect(response.status()).toBe(303);
    return response.headers().location;
  }
  for (const claims of [
    { nonce: "wrong" },
    { iss: "https://other.invalid" },
    { aud: "different" },
    { exp: 123 },
  ]) {
    expect(await finish(await start(claims))).toContain("error=login");
  }
  expect(await finish(await start({}, true))).toContain("error=login");
  expect(await finish(await start({ email_verified: "true" }))).toContain(
    "error=email",
  );
  expect(await finish(await start({ hd: null }, false, "google"))).toContain(
    "error=email",
  );
  const link = await start();
  expect(await finish(link.replace("state=", "state=wrong"))).toContain(
    "error=login",
  );
  expect(
    await finish(link.replace("chatgpt/callback", "google/callback")),
  ).toContain("error=login");
  const another = await page();
  const other = await another.request.get(link, { maxRedirects: 0 });
  expect(other.headers().location).toContain("error=login");
  await another.close();
  expect((await session()).email).toBeUndefined();
  expect(await finish(link)).toBe("/?auth=projects");
  expect(await session()).toMatchObject({
    email: editor,
    admin: false,
    beta: true,
  });
  await post("logout");
  expect(await finish(link)).toContain("error=login");
  expect(
    await finish(await start({ email: "changed@example.test" })),
  ).toContain("error=email");
  expect(await finish(await start({ sub: "other-user" }))).toContain(
    "error=email",
  );
  expect((await session()).email).toBeUndefined();
  console.log(
    "OAuth signature, issuer, audience, expiry, nonce, browser binding, state, identity and replay checks passed",
  );

  // Follow actual app redirects using a local stand-in for both providers.
  let claims = user;
  await p.route("https://signin.invalid/**", (route) =>
    route.fulfill({
      status: 302,
      headers: { location: callback(route.request().url(), claims) },
    }),
  );
  await p.goto(url + "/table");
  await p.getByRole("button", { name: "Continue with Google" }).waitFor();
  await expect(p.locator("[data-oai-siwc-button]")).toHaveText(
    "Continue with ChatGPT",
  );
  await shot(p, "providers");
  await click(p, "Continue with Google");
  await synced(p);
  expect(p.url()).toBe(url + "/table");
  expect(await session()).toMatchObject({
    email: editor,
    beta: true,
    admin: false,
  });
  await post("logout");
  await p.goto(url);
  await click(p, "Continue with ChatGPT");
  await synced(p);
  expect(p.url()).toBe(url);
  expect(await session()).toMatchObject({
    email: editor,
    beta: true,
    admin: false,
  });
  await post("logout");

  await p.goto(origin);
  await exploreSample(p);
  await p.getByText("Saved locally", { exact: true }).waitFor();
  await click(p, "Share");
  claims = {
    sub: "new-creator",
    email: "new@example.test",
    email_verified: false,
  };
  await click(p, "Continue with ChatGPT");
  await expect(p.getByRole("alert")).toContainText("email code");
  expect((await session()).email).toBeUndefined();
  claims = { ...claims, email_verified: true };
  await click(p, "Continue with ChatGPT");
  await expect(p.getByLabel("Beta invite code")).toBeVisible();
  await expect(p.getByRole("button", { name: "Start sharing" })).toHaveCount(0);
  expect(await session()).toMatchObject({
    email: claims.email,
    beta: false,
    admin: false,
  });
  expect((await post("create", { id: url.split("/").pop() })).status()).toBe(
    403,
  );
  expect((await post("access", { id: url.split("/").pop() })).status()).toBe(
    403,
  );
  await click(p, "Switch account");
  await click(p, "Close dialog");
  if (await p.getByRole("button", { name: "Show sidebar" }).isVisible())
    await click(p, "Show sidebar");
  await click(p, "Projects");
  await click(
    p.getByRole("dialog", { name: "Projects", exact: true }),
    "Sign in",
  );
  await click(p, "Continue with ChatGPT");
  await expect(
    p.getByRole("dialog", { name: "Projects", exact: true }),
  ).toContainText(claims.email);
  await expect(
    p.getByRole("dialog", { name: "Sign in to Objectify" }),
  ).toHaveCount(0);
  await expect(p.getByRole("button", { name: "Beta access" })).toBeVisible();
  await expect(p.getByRole("article")).toHaveCount(1);
  await post("logout");
  await p.goto(origin + "/admin");
  claims = { sub: "test-admin", email: owner, hd: "example.test" };
  await click(p, "Continue with Google");
  await p.getByText("Live connections").waitFor();
  expect(p.url()).toBe(origin + "/admin");
  expect((await session()).admin).toBe(true);
  const target = "new@example.test";
  expect((await post("admin/suspend", { email: target })).status()).toBe(200);
  await click(p, "Sign out");
  claims = { sub: "new-creator", email: target };
  await click(p, "Continue with ChatGPT");
  await expect(p.getByRole("alert")).toContainText("suspended");
  expect((await session()).email).toBeUndefined();
  await p.close();
  console.log(
    "Admin OAuth return, sign-out and suspended provider sign-in passed",
  );
  console.log(
    "Google and ChatGPT callbacks, invite route, beta gate, email fallback and private project return passed using mock providers",
  );
}
