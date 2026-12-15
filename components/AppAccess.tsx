import { useState } from "react";
import {
  CircleAlert,
  Download,
  LaptopMinimalCheck,
  Loader,
  MonitorDown,
  RefreshCw,
  WifiOff,
} from "lucide-react";
import { appleInstall, install, retryOffline } from "../offline";
import type { Context } from "../main";
import { Dialog } from "./Workspace";
import { Wordmark } from "./Wordmark";
import s from "./AppAccess.module.scss";

export function OfflineStatus({ c }: { c: Context }) {
  const { cache, update, online } = c.availability;
  const ready = cache === "ready";
  const Icon = ready
    ? update
      ? RefreshCw
      : online
        ? LaptopMinimalCheck
        : WifiOff
    : cache === "preparing"
      ? Loader
      : CircleAlert;
  const label = ready
    ? update
      ? "Update ready"
      : online
        ? "Ready offline"
        : "Working offline"
    : cache === "preparing"
      ? "Preparing offline access…"
      : cache === "failed"
        ? "Offline setup failed"
        : "Online only";
  return (
    <span className={s.status} data-cache={cache} aria-live="polite">
      <Icon />
      {label}
    </span>
  );
}

export function AppAccess({ c }: { c: Context }) {
  const [message, setMessage] = useState("");
  const { cache, update, online, installed, prompt } = c.availability;
  const close = () => c.showAccess(false);
  const apple = appleInstall && !prompt;
  const hasProject = !!c.autosave.ref.current.revision;
  async function requestInstall() {
    try {
      if ((await install()) === "dismissed")
        setMessage("Installation canceled. You can keep working here.");
    } catch {
      setMessage(
        "The install prompt couldn’t open. Try the browser’s app menu.",
      );
    }
  }
  return (
    <Dialog
      className={s.access}
      title={installed ? "Offline access" : "Install Objectify"}
      close={close}
    >
      <section>
        <img width="54" height="54" src="/icons/objectify-192.png" alt="" />
        <div>
          <strong>
            <Wordmark />
          </strong>
          <OfflineStatus c={c} />
        </div>
      </section>
      {cache === "ready" && (
        <p>
          {c.room
            ? "The editor is available offline. Shared models need a connection to the collaboration server."
            : "Your editor and search are available offline. Private projects stay in local storage. Export .ooux to keep a backup."}
        </p>
      )}
      {cache === "preparing" && (
        <p>
          Keep this window open while Objectify downloads the editor, fonts and
          search tools.
        </p>
      )}
      {cache === "failed" && (
        <p>
          Offline setup couldn’t finish. Check your connection and available
          storage, then retry. Your projects are saved separately.
        </p>
      )}
      {cache === "unsupported" && (
        <p>
          {import.meta.env.DEV
            ? "Offline startup is available in the production build."
            : "This browser can’t prepare Objectify for offline use. You can still edit your projects here."}
        </p>
      )}
      {update && (
        <p className={s.note}>
          Finish editing and wait for{" "}
          <b>{c.room ? "Synced" : "Saved locally"}</b>. Close all Objectify
          windows and tabs to use the update next time you open it.
        </p>
      )}
      {!installed && apple && (
        <>
          <p className={s.note}>
            <b>The installed app has a separate library.</b> To move a project,
            export an .ooux file here. Choose <b>Open .ooux</b> when the app
            first opens, then keep editing there. The two versions won’t sync.
          </p>
          <p>
            {appleInstall === "mac" ? (
              <>
                In Safari, select <b>File → Add to Dock</b>.
              </>
            ) : (
              <>
                Open the <b>Share</b> menu and choose <b>Add to Home Screen</b>.
                Keep <b>Open as Web App</b> enabled if shown.
              </>
            )}
          </p>
          {hasProject && (
            <button className={s.export} onClick={c.downloadProject}>
              <Download />
              <span>Export {c.m.title} as .ooux</span>
            </button>
          )}
        </>
      )}
      {!installed && !apple && (
        <p>
          {prompt
            ? "Open Objectify in its own window. Keep using this browser profile to access the same local projects."
            : "To install, look for the install icon in the address bar or the browser’s app menu. If neither is available, keep using Objectify in this tab."}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      <footer>
        <button onClick={close}>Close</button>
        {cache === "failed" && (
          <button disabled={!online} onClick={retryOffline}>
            <RefreshCw />
            Retry offline setup
          </button>
        )}
        {!installed && prompt && (
          <button className={s.install} onClick={requestInstall}>
            <MonitorDown />
            Install Objectify
          </button>
        )}
      </footer>
    </Dialog>
  );
}
