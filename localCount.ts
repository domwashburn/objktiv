import { countRanges } from "./collaboration/countRanges";
import { request } from "./multiplayer";

const key = "objectify.local-count";
let last: { token: string; bucket: number; at: number } | undefined;

export function countEnabled() {
  try {
    return !!localStorage.getItem(key);
  } catch {
    return false;
  }
}

// Share a range only when an opted-in, signed-in browser opens Projects.
// A random opt-in token lets the same browser replace or delete its report.
export async function reportLocalCount(total: number) {
  const token = localStorage.getItem(key);
  if (!token) return;
  const bucket = countRanges.findIndex(
    ([, high]) => high === null || total <= high,
  );
  if (
    last?.token === token &&
    last.bucket === bucket &&
    Date.now() - last.at < 86400000
  )
    return;
  await request("local-count", { token, bucket });
  // Another tab may have turned off reporting during the request.
  if (localStorage.getItem(key) !== token) {
    await request("local-count", { token, bucket: null });
    return;
  }
  last = { token, bucket, at: Date.now() };
}

export async function setCountEnabled(enabled: boolean, total: number) {
  if (enabled) {
    if (!countEnabled()) {
      const token = Array.from(
        crypto.getRandomValues(new Uint8Array(32)),
        (n) => n.toString(16).padStart(2, "0"),
      ).join("");
      localStorage.setItem(key, token);
    }
    await reportLocalCount(total);
  } else {
    const token = localStorage.getItem(key);
    localStorage.removeItem(key);
    last = undefined;
    if (token) await request("local-count", { token, bucket: null });
  }
}
