import { useEffect, useState } from "react";
import { ArrowRight, Check, Copy, Mail } from "lucide-react";
import { Dialog } from "./Workspace";
import {
  request,
  loginFlow,
  type Identity,
  type Provider,
} from "../multiplayer";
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
  return { busy, run, error: error ? <p role="alert">{error}</p> : null };
}
export function Inbox() {
  return (
    <a className={s.inbox} href="/local-inbox" target="_blank" rel="noreferrer">
      <Mail />
      Open local test inbox
    </a>
  );
}
type Flow = "share" | "projects" | "join";
type SignedIn = Identity & { email: string };

function useLoginError() {
  const [error] = useState(
    () => loginFlow() && new URLSearchParams(location.search).get("error"),
  );
  useEffect(() => {
    if (loginFlow()) history.replaceState(history.state, "", location.pathname);
  }, []);
  if (error === "email")
    return "We couldn’t confirm this email address. Use an email code to continue.";
  if (error) return "Sign-in didn’t finish. Try again or use an email code.";
}

function Verify({
  me: { local, providers },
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
  const { busy, run, error } = useTask();
  function start(provider: Provider) {
    return run(async () => {
      const { url } = await request<{ url: string }>("oauth/start", {
        provider,
        flow,
        path: location.pathname,
      });
      location.assign(url);
    });
  }
  function send() {
    return run(async () => {
      const data = await request<{ challenge: string }>("code", { email });
      setCode("");
      setChallenge(data.challenge);
    });
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!challenge) send();
        else
          run(async () => {
            const user = await request<Identity>("verify", {
              challenge,
              code,
            });
            done(user);
          });
      }}
    >
      {challenge ? (
        <>
          <p>
            Enter the six-digit code for <b>{email}</b>. It expires in ten
            minutes.
          </p>
          {local && <Inbox />}
          <label>
            One-time code
            <input
              key="code"
              inputMode="numeric"
              autoFocus
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              required
              maxLength={6}
              placeholder="000000"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            />
          </label>
          <div className={s.row}>
            <button
              type="button"
              disabled={busy}
              onClick={() => setChallenge("")}
            >
              Change email
            </button>
            <button type="button" disabled={busy} onClick={send}>
              Resend code
            </button>
          </div>
        </>
      ) : (
        <>
          {loginError && !error && <p role="alert">{loginError}</p>}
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
              required
              type="email"
              autoComplete="email"
              autoFocus
              value={email}
              placeholder="you@example.com"
              onChange={(e) => setEmail(e.target.value)}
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
      <button className={s.primary} disabled={busy}>
        {challenge ? "Verify code" : "Send code"}
        <ArrowRight />
      </button>
      {local && !challenge && (
        <small>
          For local testing, sign-in codes and project invitations go to the
          test inbox on this computer.
        </small>
      )}
    </form>
  );
}

export function useAccount(flow: Flow, onLogin?: () => void) {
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
      if (me) set({ local: me.local, providers: me.providers });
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
        You can edit any model you’re invited to. To share your own models or
        take ownership, enter a beta invite code.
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
type Invites = {
  code?: string;
  invites: { id: string; tail: string; expires: number }[];
};
function BetaInvites({ email }: { email: string }) {
  const [data, set] = useState<Invites>();
  const [copied, copy] = useState(false);
  const { run, busy, error } = useTask();
  const update = (action: string, id?: string) =>
    run(async () => {
      const result = await request<Invites>("beta/" + action, {
        as: email,
        id,
      });
      set(result);
      copy(false);
    });
  useEffect(() => {
    update("list");
  }, [email]);
  return (
    <>
      <strong>Beta invites</strong>
      <p>
        Each code lets one person create and own shared models. It expires in
        seven days. To invite an editor to a single model, use Share in that
        model.
      </p>
      <button
        className={s.primary}
        disabled={busy}
        onClick={() => update("issue")}
      >
        Generate invite code
      </button>
      {data?.code && (
        <div className={s.code}>
          <div className={s.row}>
            <input
              aria-label="New beta invite code"
              readOnly
              value={data.code}
              onFocus={(e) => e.target.select()}
            />
            <button
              onClick={() =>
                run(async () => {
                  await navigator.clipboard.writeText(data.code!);
                  copy(true);
                })
              }
            >
              {copied ? (
                <>
                  <Check /> Copied
                </>
              ) : (
                <>
                  <Copy /> Copy code
                </>
              )}
            </button>
          </div>
          <small>Copy this code now. You won’t see the full code again.</small>
        </div>
      )}
      {error}
      {data && data.invites.length > 0 && (
        <>
          <small>Unused codes</small>
          <div className={s.list}>
            {data.invites.map(({ id, tail, expires }) => (
              <div key={id} className={s.row}>
                <code>•••• {tail}</code>
                <small>Expires {new Date(expires).toLocaleDateString()}</small>
                <button
                  disabled={busy}
                  aria-label={"Revoke code ending in " + tail}
                  onClick={() => update("revoke", id)}
                >
                  Revoke
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

export function AccountDialog({ close }: { close: () => void }) {
  const { me, prompt, activate } = useAccount("projects", close);
  return (
    <Dialog title="Shared projects" className={s.share} close={close}>
      <div className={s.body}>
        {prompt}
        {me && (
          <>
            <p>
              Signed in as <b>{me.email}</b>
            </p>
            {me.admin ? (
              <BetaInvites email={me.email} />
            ) : me.beta ? (
              <div className={s.success} role="status">
                <Check /> Beta access active. You can share your own models.
              </div>
            ) : (
              <Redeem me={me} activate={activate} />
            )}
            <button onClick={close}>
              View projects <ArrowRight />
            </button>
          </>
        )}
      </div>
    </Dialog>
  );
}
