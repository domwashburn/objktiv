import { createHash } from "node:crypto";
import * as oidc from "openid-client";
import { address, Suspended } from "./auth.mjs";
import { Problem, requireThat } from "./store.mjs";

// The client can select a provider but never supply its issuer or callbacks.
export function oauth(origin, { sql }, env = process.env) {
  const clients = new Map();
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)
    clients.set("google", {
      issuer: "https://accounts.google.com",
      id: env.GOOGLE_CLIENT_ID,
      auth: oidc.ClientSecretPost(env.GOOGLE_CLIENT_SECRET),
    });
  if (
    env.OPENAI_CLIENT_ID &&
    (env.OPENAI_CLIENT_SECRET || env.OPENAI_CLIENT_AUTH === "none")
  )
    clients.set("chatgpt", {
      issuer: "https://auth.openai.com",
      id: env.OPENAI_CLIENT_ID,
      auth: env.OPENAI_CLIENT_SECRET
        ? oidc.ClientSecretBasic(env.OPENAI_CLIENT_SECRET)
        : oidc.None(),
    });

  const digest = (token) => createHash("sha256").update(token).digest("hex");
  const secure = origin.startsWith("https:");
  const name = (secure ? "__Host-" : "") + "objectify_login";
  const lifetime = 600;
  const cookie = (binding) =>
    name +
    "=" +
    binding +
    "; HttpOnly; SameSite=Lax; Path=/; Max-Age=" +
    (binding ? lifetime : 0) +
    (secure ? "; Secure" : "");
  const callback = (provider) => origin + "/auth/" + provider + "/callback";

  function discover(client) {
    client.discovery ??= oidc
      .discovery(
        new URL(client.issuer),
        client.id,
        { id_token_signed_response_alg: "RS256" },
        client.auth,
        { execute: [oidc.enableNonRepudiationChecks], timeout: 8 },
      )
      .catch(() => {
        delete client.discovery;
        throw new Problem(
          502,
          "Can’t reach the sign-in provider. Try again or use email.",
        );
      });
    return client.discovery;
  }
  async function start({ provider, path, flow }, res) {
    const client = clients.get(provider);
    requireThat(
      client,
      400,
      "That sign-in option is unavailable. Use email instead.",
    );
    if (flow === "admin") requireThat(path === "/admin" || path === "/admin/");
    else {
      requireThat(
        typeof path === "string" &&
          /^\/(?:p\/[0-9a-f-]{36}\/?)?(?:table|agents(?:\/[a-zA-Z0-9_-]+){0,2})?$/.test(
            path,
          ),
      );
      requireThat(["share", "projects", "join"].includes(flow));
    }
    const config = await discover(client);
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    const verifier = oidc.randomPKCECodeVerifier();
    const url = oidc.buildAuthorizationUrl(config, {
      response_type: "code",
      redirect_uri: callback(provider),
      scope: "openid profile email",
      state,
      nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
    });
    const binding = oidc.randomState();
    await sql("DELETE FROM oauth_pending WHERE expires<=?").run(Date.now());
    await sql("INSERT INTO oauth_pending VALUES(?,?,?)").run(
      digest(binding),
      JSON.stringify({
        state,
        nonce,
        verifier,
        provider,
        destination: path + "?auth=" + flow,
      }),
      Date.now() + lifetime * 1000,
    );
    res.setHeader("Set-Cookie", cookie(binding));
    return { url: url.href };
  }

  async function finish(req, res, signIn) {
    const binding = req.headers.cookie
      ?.split(/; */)
      .find((value) => value.startsWith(name + "="))
      ?.slice(name.length + 1);
    const hash = binding && digest(binding);
    const row =
      hash &&
      (await sql(
        "SELECT payload FROM oauth_pending WHERE hash=? AND expires>?",
      ).get(hash, Date.now()));
    const item = row && JSON.parse(row.payload);
    const url = new URL(req.url, origin);
    if (
      !item ||
      !clients.has(item.provider) ||
      url.origin + url.pathname !== callback(item.provider) ||
      url.searchParams.get("state") !== item.state
    )
      return "/?auth=projects&error=login";
    const { changes } = await sql(
      "DELETE FROM oauth_pending WHERE hash=? AND expires>?",
    ).run(hash, Date.now());
    if (!changes) return "/?auth=projects&error=login";
    res.appendHeader("Set-Cookie", cookie(""));
    const { provider, state, nonce, verifier, destination } = item;
    const client = clients.get(provider);
    try {
      const tokens = await oidc.authorizationCodeGrant(
        await discover(client),
        url,
        {
          expectedState: state,
          expectedNonce: nonce,
          pkceCodeVerifier: verifier,
          idTokenExpected: true,
        },
        { client_id: client.id },
      );
      const claims = tokens.claims();
      requireThat(
        typeof claims.sub === "string" &&
          claims.sub.trim() &&
          claims.iss === client.issuer,
      );
      if (claims.email_verified !== true || !claims.email)
        return destination + "&error=email";
      const email = address(claims.email);
      // Google may no longer control an outside mailbox. Require our email code there.
      if (
        provider === "google" &&
        !email.endsWith("@gmail.com") &&
        !(typeof claims.hd === "string" && claims.hd.trim())
      )
        return destination + "&error=email";
      await signIn({
        email,
        identity: {
          issuer: client.issuer,
          client: client.id,
          subject: claims.sub,
        },
      });
      return destination;
    } catch (error) {
      if (error instanceof Suspended) return destination + "&error=suspended";
      // Neither authorization codes nor provider error details go to logs or the app.
      return (
        destination +
        (error instanceof Problem ? "&error=email" : "&error=login")
      );
    }
  }
  return { providers: [...clients.keys()], start, finish };
}
