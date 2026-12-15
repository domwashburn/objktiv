import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  KeyRound,
  LockKeyhole,
  Mail,
  RefreshCw,
  WifiOff,
} from "lucide-react";
import { Dialog } from "./Workspace";
import type { Context } from "../main";
import { projectInfo, rememberShared, type Project } from "../projects";
import { exportSnapshot } from "../ooux";
import { request, livePath, useRoom, type Identity } from "../multiplayer";
import s from "./Sharing.module.scss";
import { Room } from "../room";
import { Avatar } from "./ShareButton";
import ui from "./ui.module.scss";

function useTask() {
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
function Inbox() {
  return (
    <a className={s.inbox} href="/local-inbox" target="_blank" rel="noreferrer">
      <Mail />
      Open local test inbox
    </a>
  );
}
function Verify({
  local,
  done,
}: {
  local: boolean;
  done: (email: string) => void;
}) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState("");
  const { busy, run, error } = useTask();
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
            const user = await request<{ email: string }>("verify", {
              challenge,
              code,
            });
            done(user.email);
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
      )}
      {error}
      <button className={s.primary} disabled={busy}>
        {challenge ? "Verify code" : "Send code"}
        <ArrowRight />
      </button>
      {local && !challenge && (
        <small>
          For local testing, all codes and invitations go to the test inbox on
          this computer.
        </small>
      )}
    </form>
  );
}

export function Account({
  children,
}: {
  children: (
    identity: Identity & { email: string },
    signOut: () => void,
  ) => ReactNode;
}) {
  const [me, set] = useState<Identity>();
  const { error, run, busy } = useTask();
  const load = () => run(async () => set(await request<Identity>("session")));
  useEffect(() => {
    load();
  }, []);
  const signOut = () =>
    run(async () => {
      await request("logout");
      set({ local: !!me?.local });
    });
  if (!me)
    return (
      <>
        {error ?? <p>Connecting…</p>}
        {!busy && error && <button onClick={load}>Try again</button>}
      </>
    );
  if (!me.email)
    return <Verify local={me.local} done={(email) => set({ ...me, email })} />;
  return (
    <>
      {error}
      {children({ ...me, email: me.email }, signOut)}
    </>
  );
}

function Enable({
  c,
  me,
  signOut,
}: {
  c: Context;
  me: Identity & { email: string };
  signOut: () => void;
}) {
  const { busy, error, run } = useTask();
  return (
    <>
      <div className={s.row}>
        <span>{me.email}</span>
        <button disabled={busy} onClick={signOut}>
          Switch account
        </button>
      </div>
      <p>
        You’ll own this model. Anyone you invite can edit after verifying their
        email. Earlier private versions stay in this browser.
      </p>
      {error}
      <button
        className={s.primary}
        disabled={busy}
        onClick={() =>
          run(async () => {
            const ref = c.autosave.ref.current;
            const saved = await projectInfo(ref.id);
            if (saved?.shared || saved?.revision !== ref.revision)
              throw Error(
                "The project changed in another tab. Reopen it before sharing.",
              );
            await request("create", { id: ref.id, as: me.email, model: c.m });
            await rememberShared(ref.id, { ref, email: me.email });
            location.replace(livePath(ref.id) + "?share=1");
          })
        }
      >
        {busy ? "Starting…" : "Start sharing"}
        <ArrowRight />
      </button>
    </>
  );
}

function Manage({ room }: { room: Room }) {
  const { owner, editors, online } = useRoom(room);
  const [email, setEmail] = useState("");
  const [local, setLocal] = useState(false);
  const [status, setStatus] = useState("");
  const [menu, open] = useState("");
  const [confirm, setConfirm] = useState<{
    email: string;
    action: "remove" | "transfer";
  }>();
  const { busy, error, run } = useTask();
  useEffect(() => {
    request<Identity>("session")
      .then((m) => setLocal(m.local))
      .catch(() => {});
  }, []);
  const isOwner = owner === room.email;
  const link = location.origin + livePath(room.id);
  const list = [{ email: owner, joined: 1 }, ...editors];
  const invite = (email: string) =>
    run(async () => {
      setStatus("");
      await room.call("invite", { email });
      setEmail("");
      open("");
      setStatus("Invitation sent to " + email);
    });
  if (confirm && isOwner) {
    const transfer = confirm.action === "transfer";
    return (
      <>
        <p>
          {transfer ? "Transfer ownership to " : "Remove access for "}
          <b>{confirm.email}</b>?
        </p>
        <p>
          {transfer
            ? "You’ll stay an editor. Only the new owner will be able to invite people, remove access or restore versions."
            : "Their active sessions in this model will close immediately."}
        </p>
        {error}
        <footer>
          <button disabled={busy} onClick={() => setConfirm(undefined)}>
            Cancel
          </button>
          <button
            className={s.danger}
            disabled={busy}
            onClick={() =>
              run(async () => {
                await room.call(confirm.action, { email: confirm.email });
                setConfirm(undefined);
                open("");
                setStatus(
                  transfer ? "Ownership transferred" : "Access removed",
                );
              })
            }
          >
            {transfer ? "Transfer ownership" : "Remove access"}
          </button>
        </footer>
      </>
    );
  }
  return (
    <>
      {isOwner && (
        <form
          className={s.invite}
          onSubmit={(e) => {
            e.preventDefault();
            invite(email.trim());
          }}
        >
          <label>
            Invite an editor
            <input
              type="email"
              required
              autoComplete="off"
              placeholder="coworker@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <button className={s.primary} disabled={busy || !email.trim()}>
            Invite
          </button>
        </form>
      )}
      <div className={s.caption}>
        <strong>People with access</strong>
        <small>{online.length} online</small>
      </div>
      <div className={s.list}>
        {list.map((person) => {
          const self = person.email === room.email;
          const role =
            person.email === owner
              ? "Owner"
              : person.joined
                ? "Editor"
                : "Invited";
          return (
            <div key={person.email}>
              <div className={s.person}>
                <Avatar
                  email={person.email}
                  online={online.includes(person.email)}
                />
                <span title={person.email}>
                  {person.email}
                  {self && " (you)"}
                </span>
                {isOwner && !self ? (
                  <button
                    aria-label={"Manage " + person.email}
                    aria-expanded={menu === person.email}
                    onClick={() =>
                      open(menu === person.email ? "" : person.email)
                    }
                  >
                    {role}
                    <ChevronDown />
                  </button>
                ) : (
                  <small>{role}</small>
                )}
              </div>
              {isOwner && menu === person.email && (
                <div className={s.manage}>
                  {person.joined ? (
                    <button
                      onClick={() =>
                        setConfirm({ action: "transfer", email: person.email })
                      }
                    >
                      Make owner
                    </button>
                  ) : (
                    <button
                      disabled={busy}
                      onClick={() => invite(person.email)}
                    >
                      Resend invite
                    </button>
                  )}
                  <button
                    onClick={() =>
                      setConfirm({ action: "remove", email: person.email })
                    }
                  >
                    Remove
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className={s.link}>
        <LockKeyhole />
        <span>Only invited people can open this link</span>
      </div>
      <div className={s.row}>
        <input
          aria-label="Project link"
          value={link}
          readOnly
          onFocus={(e) => e.target.select()}
        />
        <button
          disabled={busy}
          onClick={() =>
            run(async () => {
              await navigator.clipboard.writeText(link);
              setStatus("Link copied");
            })
          }
        >
          <Copy />
          Copy link
        </button>
      </div>
      {error ||
        (status && (
          <div className={s.success} role="status">
            <Check />
            {status}
          </div>
        ))}
      <footer>
        {local && <Inbox />}
        <button
          onClick={() =>
            run(async () => {
              await request("logout");
              location.replace("/");
            })
          }
        >
          Sign out
        </button>
      </footer>
    </>
  );
}
export function ShareDialog({ c }: { c: Context }) {
  return (
    <Dialog
      title={c.room ? "Share model" : "Share this model?"}
      className={s.share}
      close={() => c.setSharing(false)}
    >
      <div className={s.body}>
        {c.room ? (
          <Manage room={c.room} />
        ) : (
          <>
            <p>
              Move <b>{c.m.title}</b> to{" "}
              {location.hostname === "127.0.0.1"
                ? "this computer’s collaboration server"
                : "the collaboration server"}
              . Edits will sync to one shared model when connected. Verify your
              email to become the owner.
            </p>
            <Account>
              {(me, signOut) => <Enable c={c} me={me} signOut={signOut} />}
            </Account>
          </>
        )}
      </div>
    </Dialog>
  );
}
export function SyncWarning({ c }: { c: Context }) {
  if (!c.room || (c.live.connected && !c.live.conflict)) return null;
  const room = c.room;
  return (
    <Dialog
      title={c.live.conflict ? "Review unsynced changes" : "Reconnecting…"}
      className={s.locked + " " + s.share}
      close={() => {}}
    >
      <div className={s.body}>
        <p>
          {c.live.conflict ||
            "Shared edits are paused while disconnected. Objectify will reconnect automatically."}
        </p>
        {c.live.conflict && room.choice && (
          <>
            <dl className={s.diff}>
              <dt>Shared {room.choice.label}</dt>
              <dd>{room.choice.current || "Empty"}</dd>
              <dt>Your {room.choice.label}</dt>
              <dd>{room.choice.mine || "Empty"}</dd>
            </dl>
            <button className={s.primary} onClick={() => room.keepMine()}>
              Use my value
            </button>
          </>
        )}
        {c.live.dirty && (
          <button
            onClick={() => exportSnapshot(room.id, room.model!, "Unsynced")}
          >
            <Copy />
            Download my changes
          </button>
        )}
        {c.live.conflict ? (
          <button
            className={room.choice ? undefined : s.primary}
            onClick={() => room.discard()}
          >
            {room.choice ? "Use shared value" : "Discard my changes and reopen"}
          </button>
        ) : (
          <button className={s.primary} onClick={room.connect}>
            <RefreshCw />
            Retry now
          </button>
        )}
        {!c.live.dirty && <a href="/">Back to private projects</a>}
      </div>
    </Dialog>
  );
}

function Gate({ children }: { children: ReactNode }) {
  return (
    <div className={ui.app + " " + s.gate}>
      <section className={s.body}>
        <a href="/" className={s.logo}>
          <img alt="" width={27} src="/icons/objectify-192.png" />
          Objectify
        </a>
        <h1>Shared model</h1>
        {children}
        <a className={s.back} href="/">
          Back to private projects
        </a>
      </section>
    </div>
  );
}
type Render = (project: Project, room: Room) => ReactNode;
function Connected({
  id,
  email,
  signOut,
  children,
}: {
  id: string;
  email: string;
  signOut: () => void;
  children: Render;
}) {
  const [room] = useState(() => new Room(id, email));
  const state = useRoom(room);
  useEffect(room.start, [room]);
  useEffect(() => {
    if (state.project) rememberShared(id).catch(() => {});
  }, [state.project, id]);
  if (state.denied)
    return (
      <Gate>
        <p role="alert">{state.denied}</p>
        <small>Signed in as {email}</small>
        <button className={s.primary} onClick={signOut}>
          Use another email
        </button>
      </Gate>
    );
  if (!state.project)
    return (
      <Gate>
        <p role="status">Connecting to the shared model…</p>
        <button onClick={room.connect}>
          <WifiOff />
          Retry connection
        </button>
      </Gate>
    );
  return children(state.project, room);
}
export function SharedRoute({
  id,
  children,
}: {
  id: string;
  children: Render;
}) {
  const [me, set] = useState<Identity>();
  const { run, error, busy } = useTask();
  function load() {
    run(async () => set(await request<Identity>("session")));
  }
  useEffect(load, []);
  if (!me?.email)
    return (
      <Gate>
        <p>
          <KeyRound size={15} /> Verify the email address your teammate invited.
        </p>
        {me ? (
          <Verify local={me.local} done={(email) => set({ ...me, email })} />
        ) : (
          error || <p>Connecting…</p>
        )}
        {error && (
          <button onClick={load} disabled={busy}>
            Retry
          </button>
        )}
      </Gate>
    );
  return (
    <Connected
      key={me.email}
      id={id}
      email={me.email}
      signOut={() =>
        run(async () => {
          await request("logout");
          set({ local: me.local });
        })
      }
    >
      {children}
    </Connected>
  );
}
