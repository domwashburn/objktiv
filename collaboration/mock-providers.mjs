// Loaded only into the isolated test server via node --import. No network calls.
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import assert from "node:assert/strict";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const kid = "test-only";
const encode = (data) =>
  Buffer.from(JSON.stringify(data)).toString("base64url");
const issuers = {
  "https://accounts.google.com": "google",
  "https://auth.openai.com": "chatgpt",
};

globalThis.fetch = async (input, init) => {
  const { origin, pathname } = new URL(input);
  const provider = issuers[origin];
  assert(provider);
  switch (pathname) {
    case "/.well-known/openid-configuration":
      return Response.json({
        issuer: origin,
        authorization_endpoint: "https://signin.invalid/" + provider,
        token_endpoint: origin + "/token",
        jwks_uri: origin + "/keys",
        id_token_signing_alg_values_supported: ["RS256"],
      });
    case "/keys":
      return Response.json({
        keys: [
          {
            ...publicKey.export({ format: "jwk" }),
            kid,
            alg: "RS256",
            use: "sig",
          },
        ],
      });
    case "/token": {
      const params = new URLSearchParams(init.body);
      assert.equal(params.get("grant_type"), "authorization_code");
      const client = provider + "-test";
      assert.equal(params.get("client_id"), client);
      if (provider === "google")
        assert.equal(params.get("client_secret"), "google-secret");
      else {
        const header = new Headers(init.headers).get("authorization");
        assert.match(header, /^Basic /);
        assert.equal(
          decodeURIComponent(Buffer.from(header.slice(6), "base64").toString()),
          "chatgpt-test:chatgpt-secret",
        );
        assert.equal(params.has("client_secret"), false);
      }
      const { claims, challenge, callback, invalidSignature } = JSON.parse(
        Buffer.from(params.get("code"), "base64url"),
      );
      assert.equal(params.get("redirect_uri"), callback);
      assert.equal(
        createHash("sha256")
          .update(params.get("code_verifier"))
          .digest("base64url"),
        challenge,
      );
      const now = Math.floor(Date.now() / 1000);
      const header = encode({ alg: "RS256", kid });
      const payload = encode({
        iss: origin,
        aud: client,
        exp: now + 300,
        iat: now,
        email_verified: true,
        ...claims,
      });
      const data = header + "." + payload;
      const signature = sign("RSA-SHA256", Buffer.from(data), privateKey);
      if (invalidSignature) signature[0] ^= 1;
      return Response.json({
        token_type: "Bearer",
        access_token: "fake-access-token",
        id_token: data + "." + signature.toString("base64url"),
      });
    }
    default:
      throw Error("Unexpected OIDC test request");
  }
};
