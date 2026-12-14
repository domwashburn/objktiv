import { useSyncExternalStore } from "react";

type InstallPrompt = Event & {
  prompt(): Promise<unknown>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};
type Availability = {
  cache: "preparing" | "ready" | "failed" | "unsupported";
  update: boolean;
  online: boolean;
  installed: boolean;
  prompt?: InstallPrompt;
};

const standalone = matchMedia("(display-mode: standalone)");
const appleMobile =
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const appleInstall = appleMobile
  ? "mobile"
  : /Version\/.+Safari\//.test(navigator.userAgent) &&
      /Macintosh/.test(navigator.userAgent)
    ? "mac"
    : undefined;

// The prompt is single-use and can arrive before the project library opens.
// Keep it and the worker lifecycle independent of editor remounts.
const supported =
  import.meta.env.PROD && "serviceWorker" in navigator && isSecureContext;
let state: Availability = {
  cache: supported ? "preparing" : "unsupported",
  update: false,
  online: navigator.onLine,
  installed:
    standalone.matches ||
    !!(navigator as Navigator & { standalone?: boolean }).standalone,
};
const listeners = new Set<() => void>();
function publish(change: Partial<Availability>) {
  state = { ...state, ...change };
  listeners.forEach((fn) => fn());
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function useAvailability() {
  return useSyncExternalStore(subscribe, () => state);
}

export async function install() {
  const event = state.prompt;
  if (!event) return;
  publish({ prompt: undefined });
  await event.prompt();
  const choice = await event.userChoice;
  if (choice.outcome === "accepted") publish({ installed: true });
  return choice.outcome;
}

let registration: ServiceWorkerRegistration | undefined;
async function verify(worker: ServiceWorker, repair = false) {
  const { port1, port2 } = new MessageChannel();
  try {
    const complete = await new Promise<boolean>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(Error("Offline check timed out")),
        repair ? 120000 : 15000,
      );
      port1.onmessage = (e) => {
        clearTimeout(timer);
        resolve(e.data === true);
      };
      worker.postMessage(repair ? "repair-offline" : "check-offline", [port2]);
    });
    if (registration?.active === worker)
      publish({ cache: complete ? "ready" : "failed" });
  } catch {
    if (registration?.active === worker) publish({ cache: "failed" });
  } finally {
    port1.close();
  }
}

const watching = new WeakSet<ServiceWorker>();
function observe(reg: ServiceWorkerRegistration) {
  const worker = reg.installing;
  if (!worker || watching.has(worker)) return;
  watching.add(worker);
  worker.addEventListener("statechange", () => {
    if (worker.state === "installed" && reg.active) publish({ update: true });
    if (worker.state === "activated") {
      publish({ update: false });
      void verify(worker);
    }
    if (worker.state === "redundant" && !reg.active)
      publish({ cache: "failed" });
  });
}

async function start() {
  try {
    const reg = await navigator.serviceWorker.register("/sw.js", {
      updateViaCache: "none",
    });
    if (registration !== reg)
      reg.addEventListener("updatefound", () => observe(reg));
    registration = reg;
    observe(reg);
    publish({ update: !!reg.waiting && !!reg.active });
    if (reg.active) await verify(reg.active);
    else if (!reg.installing && !reg.waiting) publish({ cache: "failed" });
  } catch {
    publish({ cache: "failed" });
  }
}

export function retryOffline() {
  publish({ cache: "preparing" });
  if (registration?.active) void verify(registration.active, true);
  else void start();
}

if (import.meta.env.PROD) {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    publish({ prompt: event as InstallPrompt });
  });
  window.addEventListener("appinstalled", () =>
    publish({ installed: true, prompt: undefined }),
  );
  standalone.addEventListener("change", () =>
    publish({ installed: standalone.matches }),
  );
  window.addEventListener("offline", () => publish({ online: false }));
  window.addEventListener("online", () => {
    publish({ online: true });
    if (state.cache === "failed") retryOffline();
    else void registration?.update().catch(() => {});
  });
  if (supported) {
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (registration?.active) void verify(registration.active);
    });
    void start();
  }
}
