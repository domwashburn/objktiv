import { Problem } from "./store.mjs";

// Only the server contacts this branch's Managed Better Auth endpoint. Keep
// the app session separate, so removing access still closes every live tab.
export function neonOtp(base, origin) {
  const url = new URL(base);
  if (
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    !/^ep-[a-z0-9-]+\.neonauth\.[a-z0-9.-]+\.neon\.tech$/.test(url.hostname) ||
    !/^\/[\w-]+\/auth$/.test(url.pathname) ||
    url.search ||
    url.hash
  )
    throw Error("Invalid Neon Auth endpoint.");
  const unavailable = () =>
    new Problem(502, "Can’t reach the sign-in service. Try again in a moment.");
  async function post(path, body, cookie) {
    try {
      const response = await fetch(url.href + path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: origin,
          ...(cookie ? { Cookie: cookie } : {}),
        },
        body: JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(cookie ? 2500 : 10000),
      });
      const data = await response.json();
      if (response.status === 429)
        throw new Problem(
          429,
          "Too many attempts. Wait a few minutes before trying again.",
        );
      if (!response.ok) {
        if (
          path === "/sign-in/email-otp" &&
          [400, 401, 403, 422].includes(response.status)
        )
          return { data: null };
        throw unavailable();
      }
      return { data, response };
    } catch (e) {
      if (e instanceof Problem) throw e;
      throw unavailable();
    }
  }
  return {
    async request(email) {
      const { data } = await post("/email-otp/send-verification-otp", {
        email,
        type: "sign-in",
      });
      if (data?.success !== true) throw unavailable();
    },
    async verify(email, otp) {
      const { data, response } = await post("/sign-in/email-otp", {
        email,
        otp,
      });
      // Never forward provider cookies, tokens or error payloads to a browser.
      // End the temporary auth session using only cookies from that response.
      const cookie = response?.headers
        .getSetCookie()
        .map((entry) => entry.split(";", 1)[0])
        .join("; ");
      if (cookie) await post("/sign-out", {}, cookie).catch(() => {});
      return (
        typeof data?.token === "string" &&
        data.token.length > 0 &&
        data.user?.emailVerified === true &&
        typeof data.user.email === "string" &&
        data.user.email.toLowerCase() === email
      );
    },
  };
}
