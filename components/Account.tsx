import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, CornerDownLeft, Mail } from "lucide-react";
import { Dialog } from "./Workspace";
import {
  request,
  loginFlow,
  type Identity,
  type Provider,
} from "../multiplayer";
import { countEnabled, setCountEnabled } from "../localCount";
import s from "./Sharing.module.scss";

export function useTask() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Something went wrong. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return {
    busy,
    run,
    clearError: () => setError(""),
    error: error ? <p role="alert">{error}</p> : null,
  };
}
export function Inbox() {
  return (
    <a className={s.inbox} href="/local-inbox" target="_blank" rel="noreferrer">
      <Mail />
      Open local test inbox
    </a>
  );
}
type Flow = "share" | "projects" | "join" | "admin";
type SignedIn = Identity & { email: string };

function useLoginError() {
  const [error] = useState(
    () => loginFlow() && new URLSearchParams(location.search).get("error"),
  );
  useEffect(() => {
    if (loginFlow()) history.replaceState(history.state, "", location.pathname);
  }, []);
  if (error === "suspended")
    return "This account is suspended. Contact the administrator.";
  if (error === "email")
    return "We couldn’t confirm this email address. Use an email code to continue.";
  if (error) return "Sign-in didn’t finish. Try again or use an email code.";
}

function Verify({
  me: { local, providers, manualInvites },
  flow,
  loginError,
  done,
}: {
  me: Identity;
  flow: Flow;
  loginError?: string;
  done: (identity: Identity) => void;
}) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState("");
  const [resent, setResent] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const { busy, run, error, clearError } = useTask();
  useEffect(() => {
    input.current?.focus();
  }, [challenge]);
  function start(provider: Provider) {
    return run(async () => {
      const { url } = await request<{ url: string }>("oauth/start", {
        provider,
        flow,
        path: location.pathname,
      });
      if (flow === "join" && location.hash)
        try {
          sessionStorage.setItem(
            "objectify.link." + location.pathname,
            location.hash.slice(1),
          );
        } catch {}
      location.assign(url);
    });
  }
  function send() {
    return run(async () => {
      const data = await request<{ challenge: string }>("code", {
        email: email.trim(),
      });
      setResent(!!challenge);
      setCode("");
      setChallenge(data.challenge);
    });
  }
  return (
    <form
      className={s.login}
      aria-busy={busy}
      onSubmit={(e) => {
        e.preventDefault();
        if (!challenge) send();
        else
          run(async () => {
            try {
              done(await request<Identity>("verify", { challenge, code }));
            } catch (err) {
              input.current?.focus();
              input.current?.select();
              throw err;
            }
          });
      }}
    >
      {challenge ? (
        <>
          <p role="status">
            {local
              ? "Use the local test inbox to get the code for "
              : resent
                ? "We sent a new code to "
                : "Enter the six-digit code we sent to "}
            <b>{email.trim()}</b>.
          </p>
          {local && <Inbox />}
          <label>
            One-time code
            <input
              key="code"
              ref={input}
              name="otp"
              type="text"
              inputMode="numeric"
              enterKeyHint="go"
              readOnly={busy}
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              required
              placeholder="••••••"
              value={code}
              onChange={(e) => {
                clearError();
                setCode(e.target.value.replace(/\D/g, "").slice(0, 6));
              }}
            />
          </label>
        </>
      ) : (
        <>
          {loginError && !error && <p role="alert">{loginError}</p>}
          {flow === "projects" && (
            <p>
              {local
                ? "Your models stay private when you sign in."
                : "We’ll email you a six-digit sign-in code."}
            </p>
          )}
          {flow === "share" && (
            <p>
              Sign in to invite people. Your model stays private until you
              choose <b>Start sharing</b>.
            </p>
          )}
          {!!providers.length && (
            <>
              <div className={s.providers}>
                {providers.map((provider) => (
                  <button
                    key={provider}
                    type="button"
                    disabled={busy}
                    data-oai-siwc-button={
                      provider === "chatgpt" ? "" : undefined
                    }
                    onClick={() => start(provider)}
                  >
                    Continue with {provider === "google" ? "Google" : "ChatGPT"}
                  </button>
                ))}
              </div>
              <small className={s.divider}>or use email</small>
            </>
          )}
          <label>
            Email address
            <input
              key="email"
              ref={input}
              name="email"
              required
              type="email"
              autoComplete="email"
              enterKeyHint="send"
              autoCapitalize="none"
              spellCheck={false}
              readOnly={busy}
              value={email}
              placeholder="you@example.com"
              onChange={(e) => {
                clearError();
                setEmail(e.target.value);
              }}
            />
          </label>
          {providers.length > 0 && (
            <small>
              Sign-in methods with the same verified email use one Objectify
              account.
            </small>
          )}
        </>
      )}
      {error}
      <button
        type="submit"
        className={s.primary}
        disabled={busy || (challenge ? code.length !== 6 : !email.trim())}
      >
        {busy ? "Please wait…" : challenge ? "Verify code" : "Send code"}
        {challenge ? <CornerDownLeft /> : <ArrowRight />}
      </button>
      {challenge && (
        <div className={s.row}>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              clearError();
              setChallenge("");
              setCode("");
            }}
          >
            Change email
          </button>
          <button type="button" disabled={busy} onClick={send}>
            Resend code
          </button>
        </div>
      )}
      {challenge && manualInvites && (
        <small>Look for an Objectify Beta email from Neon.</small>
      )}
      {local && !challenge && (
        <small>Codes go to the test inbox on this computer.</small>
      )}
    </form>
  );
}

export function useAccount(flow: Flow, onLogin?: (user: Identity) => void) {
  const [me, set] = useState<Identity>();
  const loginError = useLoginError();
  const { error, run, busy } = useTask();
  const load = () => run(async () => set(await request<Identity>("session")));
  useEffect(() => {
    load();
  }, []);
  const signOut = () =>
    run(async () => {
      await request("logout");
      if (me)
        set({
          local: me.local,
          providers: me.providers,
          manualInvites: me.manualInvites,
        });
    });

  const meSignedIn: SignedIn | undefined = me?.email
    ? { ...me, email: me.email }
    : undefined;
  const prompt = !me ? (
    <>
      {error ?? <p>Connecting…</p>}
      {!busy && error && <button onClick={load}>Try again</button>}
    </>
  ) : meSignedIn ? (
    error
  ) : (
    <Verify me={me} flow={flow} loginError={loginError} done={onLogin ?? set} />
  );
  return {
    me: meSignedIn,
    prompt,
    signOut,
    activate: () => {
      if (me) set({ ...me, beta: true });
    },
  };
}

export function Redeem({
  me,
  activate,
}: {
  me: SignedIn;
  activate: () => void;
}) {
  const [code, setCode] = useState("");
  const { run, busy, error } = useTask();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          await request("beta/redeem", { as: me.email, code });
          activate();
        });
      }}
    >
      <p>
        You can open models shared with you. To share your own models or take
        ownership, enter a beta invite code.
      </p>
      <label>
        Beta invite code
        <input
          required
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={32}
          placeholder="OOUX-XXXX-XXXX-XXXX"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
      </label>
      {error}
      <button disabled={busy || !code.trim()} className={s.primary}>
        Activate beta access <ArrowRight />
      </button>
    </form>
  );
}
function CountPreference({ total }: { total: number }) {
  const [enabled, setEnabled] = useState(countEnabled);
  useEffect(() => {
    const sync = () => setEnabled(countEnabled());
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  const { busy, run, error } = useTask();
  return (
    <div className={s.preference}>
      <label>
        <input
          type="checkbox"
          checked={enabled}
          disabled={busy}
          onChange={(e) => {
            const next = e.target.checked;
            setEnabled(next);
            run(async () => {
              try {
                await setCountEnabled(next, total);
              } catch {
                throw new Error(
                  next
                    ? "Couldn’t send a count. Check browser storage and your connection."
                    : "Couldn’t remove the last report. It expires within 30 days.",
                );
              } finally {
                setEnabled(countEnabled());
              }
            });
          }}
        />
        Share an approximate local model count
      </label>
      <small>
        This browser sends a range (such as 1–3) and a random key when a
        signed-in user opens Projects. Reports expire after 30 days. Model
        names, IDs and contents stay private.
      </small>
      {error}
    </div>
  );
}

export function AccountDialog({
  close,
  total,
  signedIn,
}: {
  close: () => void;
  total?: number;
  signedIn?: (user: Identity) => void;
}) {
  const { me, prompt, activate } = useAccount("projects", signedIn ?? close);
  return (
    <Dialog
      title={me ? "Account settings" : "Sign in to Objectify"}
      className={s.share + " " + s.accountDialog}
      close={close}
    >
      <div className={s.body}>
        {prompt}
        {me && (
          <>
            <p>
              Signed in as <b>{me.email}</b>
            </p>
            {me.beta ? (
              <div className={s.success} role="status">
                <Check /> Beta access active. You can share your own models.
              </div>
            ) : (
              <Redeem me={me} activate={activate} />
            )}
            {total !== undefined && <CountPreference total={total} />}
            <button onClick={close}>
              View projects <ArrowRight />
            </button>
          </>
        )}
      </div>
    </Dialog>
  );
}
