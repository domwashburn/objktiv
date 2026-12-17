import { identityColors } from "../identity";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  KeyRound,
  LockKeyhole,
  Monitor,
  RefreshCw,
  WifiOff,
} from "lucide-react";
import { Dialog } from "./Workspace";
import { Wordmark } from "./Wordmark";
import type { Context } from "../main";
import {
  projectInfo,
  rememberShared,
  forgetDeleted,
  type Project,
} from "../projects";
import { exportSnapshot } from "../ooux";
import {
  request,
  livePath,
  useRoom,
  roleLabel,
  SharedProject,
  type People,
  type InviteRole,
  type Identity,
} from "../multiplayer";
import s from "./Sharing.module.scss";
import { Room } from "../room";
import { makeLocal, recoverMoves } from "../moveLocal";
import { Avatar } from "./ShareButton";
import ui from "./ui.module.scss";
import { useAccount, Inbox, Redeem, useTask } from "./Account";

const Viewer = lazy(() => import("./Viewer"));

function Enable({ c, lock }: { c: Context; lock: (value: boolean) => void }) {
  const { me, prompt, signOut, activate } = useAccount("share");
  const { busy, error, run } = useTask();
  if (!me) return prompt;
  return (
    <>
      {prompt}
      <div className={s.row}>
        <span>{me.email}</span>
        <button disabled={busy} onClick={signOut}>
          Switch account
        </button>
      </div>
      {!me.beta ? (
        <Redeem me={me} activate={activate} />
      ) : (
        <>
          <p>
            Move <b>{c.m.title}</b> from this browser to Shared projects. Only
            people you invite can open it. Earlier private versions stay in this
            browser. You can make the model local again at any time.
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
                lock(true);
                try {
                  await request("create", {
                    id: ref.id,
                    as: me.email,
                    model: c.m,
                  });
                  await rememberShared(ref.id, { ref, email: me.email });
                  location.replace(livePath(ref.id) + "?share=1");
                } catch (err) {
                  lock(false);
                  throw err;
                }
              })
            }
          >
            {busy ? "Starting…" : "Start sharing"}
            <ArrowRight />
          </button>
        </>
      )}
    </>
  );
}

function Manage({
  project,
  title,
  lock,
  unshare = false,
  close,
}: {
  project: SharedProject;
  title: string;
  lock: (value: boolean) => void;
  unshare?: boolean;
  close: () => void;
}) {
  const room = project instanceof Room ? project : undefined;
  const live = useRoom(room);
  const [roster, setRoster] = useState<People>();
  const [local, showLocal] = useState(unshare);
  const [inviteRole, setInviteRole] = useState<InviteRole>("viewer");
  const [email, setEmail] = useState("");
  const [session, setSession] = useState<Identity>();
  const manual = session?.manualInvites;
  const [status, setStatus] = useState("");
  const [menu, open] = useState("");
  const [confirm, setConfirm] = useState<{
    email: string;
    action: "remove" | "transfer";
  }>();
  const { busy, error, run, clearError } = useTask();
  const loadPeople = async () => {
    if (!room) setRoster(await project.call<People>("people"));
  };
  useEffect(() => {
    request<Identity>("session")
      .then(setSession)
      .catch(() => {});
    if (!room) void run(loadPeople);
  }, [project]);
  if (!room && !roster)
    return error ? (
      <>
        {error}
        <button onClick={() => run(loadPeople)}>Retry</button>
      </>
    ) : (
      <p role="status">Checking access…</p>
    );
  const { owner, members, online } = roster ?? live;
  const isOwner = owner === project.email && (!room || live.role === "owner");
  const link = location.origin + livePath(project.id);
  const list = [
    { email: owner, joined: 1, role: "owner" as const },
    ...members,
  ];
  const colors = live.colors ?? identityColors(list.map((p) => p.email));
  const changeRole = (email: string, role: InviteRole) =>
    run(async () => {
      setStatus("");
      await project.call("role", { email, role });
      await loadPeople();
      open("");
      setStatus(
        email + " is now " + (role === "viewer" ? "a viewer" : "an editor"),
      );
    });
  const invite = (email: string, role: InviteRole) =>
    run(async () => {
      setStatus("");
      const result = await project.call<{ manualInvites?: boolean }>("invite", {
        email,
        role,
      });
      await loadPeople();
      setEmail("");
      setInviteRole("viewer");
      open("");
      setStatus(
        result.manualInvites
          ? email + " now has access. Copy the link and send it to them."
          : "Invitation sent to " + email,
      );
    });
  if (local && isOwner) {
    return (
      <>
        <p>
          Make <b>{title}</b> local to this browser?
        </p>
        <p>
          Objectify will save the latest synced model and its versions here,
          then remove the shared model. Everyone else will be disconnected. The
          link and all invitations will stop working.
        </p>
        <p>Sharing again creates a new link. You’ll stay signed in.</p>
        {error}
        <footer>
          <button
            disabled={busy}
            onClick={() => {
              clearError();
              if (unshare) close();
              else showLocal(false);
            }}
          >
            Cancel
          </button>
          <button
            className={s.danger}
            disabled={
              busy ||
              (!!room && (live.dirty || !live.connected || !!live.conflict))
            }
            onClick={() =>
              run(async () => {
                lock(true);
                try {
                  await makeLocal(project, room);
                  if (!room) close();
                } catch (e) {
                  lock(false);
                  throw e;
                }
              })
            }
          >
            {busy ? "Saving locally…" : "Stop sharing and make local"}
          </button>
        </footer>
      </>
    );
  }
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
            ? "The new owner needs beta access. They’ll manage invitations and restores. You’ll stay an editor."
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
                await project.call(confirm.action, { email: confirm.email });
                await loadPeople();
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
      {!room && <strong className={s.subject}>{title}</strong>}
      {isOwner && manual && (
        <p>
          Add an email address, then send the private link yourself. Each person
          signs in with their own email code.
        </p>
      )}
      {isOwner && (
        <form
          className={s.invite}
          onSubmit={(e) => {
            e.preventDefault();
            invite(email.trim(), inviteRole);
          }}
        >
          <label>
            {manual ? "Email address" : "Invite by email"}
            <input
              type="email"
              required
              autoComplete="off"
              placeholder="coworker@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            Role
            <select
              aria-label="Invite role"
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as InviteRole)}
            >
              <option value="viewer">Viewer</option>
              <option value="editor">Editor</option>
            </select>
          </label>
          <button className={s.primary} disabled={busy || !email.trim()}>
            {manual ? "Add" : "Invite"}
          </button>
        </form>
      )}
      <div className={s.caption}>
        <strong>People with access</strong>
        <small>{online.length} online</small>
      </div>
      <div className={s.list}>
        {list.map((person) => {
          const self = person.email === project.email;
          const role = roleLabel[person.role];
          return (
            <div key={person.email}>
              <div className={s.person}>
                <Avatar
                  color={colors[person.email]}
                  email={person.email}
                  online={online.includes(person.email)}
                />
                <span title={person.email}>
                  {person.email}
                  {self && " (you)"}
                  {!person.joined && (
                    <small>{manual ? "Not joined" : "Invited"}</small>
                  )}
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
              {isOwner && person.role !== "owner" && menu === person.email && (
                <div className={s.manage}>
                  <button
                    disabled={busy}
                    onClick={() =>
                      changeRole(
                        person.email,
                        person.role === "editor" ? "viewer" : "editor",
                      )
                    }
                  >
                    {person.role === "editor" ? "Make viewer" : "Make editor"}
                  </button>
                  {person.joined && person.role === "editor" && (
                    <button
                      onClick={() =>
                        setConfirm({ action: "transfer", email: person.email })
                      }
                    >
                      {room ? "Make owner" : "Transfer ownership"}
                    </button>
                  )}
                  {!manual && !person.joined && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        invite(person.email, person.role as InviteRole)
                      }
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
      {isOwner && (
        <button
          className={s.makeLocal}
          disabled={busy}
          onClick={() => {
            open("");
            clearError();
            setStatus("");
            showLocal(true);
          }}
        >
          <Monitor /> Make local
        </button>
      )}
      {room && (
        <footer>
          {session?.local && <Inbox />}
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
      )}
    </>
  );
}
export function LibrarySharing({
  project,
  title,
  unshare,
  close,
}: {
  project: SharedProject;
  title: string;
  unshare: boolean;
  close: () => void;
}) {
  const [locked, lock] = useState(false);
  return (
    <Dialog
      title={unshare ? "Stop sharing?" : "Manage collaborators"}
      className={s.share + (locked ? " " + s.locked : "")}
      close={() => {
        if (!locked) close();
      }}
    >
      <div className={s.body}>
        <Manage
          project={project}
          title={title}
          lock={lock}
          unshare={unshare}
          close={close}
        />
      </div>
    </Dialog>
  );
}
export function ShareDialog({ c }: { c: Context }) {
  const [locked, lock] = useState(false);
  return (
    <Dialog
      title="Share model"
      className={s.share + (locked ? " " + s.locked : "")}
      close={() => {
        if (!locked) c.setSharing(false);
      }}
    >
      <div className={s.body}>
        {c.room ? (
          <Manage
            project={c.room}
            title={c.m.title}
            lock={lock}
            close={() => c.setSharing(false)}
          />
        ) : (
          <Enable c={c} lock={lock} />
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
        {!c.live.dirty && <a href="/?projects=1">Back to projects</a>}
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
          <Wordmark />
        </a>
        <h1>Shared model</h1>
        {children}
        <a className={s.back} href="/?projects=1">
          Back to projects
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
    if (!state.denied) return;
    if (state.deleted) {
      void forgetDeleted([id]).catch(() => {});
      return;
    }
    void recoverMoves(email, id)
      .then((moved) => {
        if (moved) location.replace("/");
      })
      .catch(() => {});
  }, [email, id, state.denied, state.deleted]);
  useEffect(() => {
    if (state.project) rememberShared(id).catch(() => {});
  }, [state.project?.id, id]);
  if (state.denied)
    return (
      <Gate>
        <p role="alert">{state.denied}</p>
        <small>Signed in as {email}</small>
        {!state.deleted && (
          <button className={s.primary} onClick={signOut}>
            Use another email
          </button>
        )}
      </Gate>
    );
  if (!state.project)
    return (
      <Gate>
        {state.connectionError ? (
          <>
            <p role="status">{state.connectionError} Retrying automatically.</p>
            <button onClick={room.connect}>
              <WifiOff /> Retry connection
            </button>
          </>
        ) : (
          <p role="status">Opening the shared model…</p>
        )}
      </Gate>
    );
  if (state.role === "viewer")
    return (
      <Suspense fallback={<Gate>Opening model…</Gate>}>
        <Viewer model={state.project.model} room={room} signOut={signOut} />
      </Suspense>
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
  const { me, prompt, signOut } = useAccount("join");
  if (!me)
    return (
      <Gate>
        <p>
          <KeyRound size={15} /> Sign in with the email address your teammate
          invited.
        </p>
        {prompt}
      </Gate>
    );
  return (
    <Connected key={me.email} id={id} email={me.email} signOut={signOut}>
      {children}
    </Connected>
  );
}
