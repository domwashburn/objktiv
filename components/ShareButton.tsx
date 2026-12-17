import type { Context } from "../main";
import { identityColor, identityInk } from "../identity";
import { roleLabel } from "../multiplayer";
import { useId } from "react";
import { useActivity } from "../activity";
import { Users, ScanEye, Radio, Group } from "lucide-react";
import s from "./Sharing.module.scss";
export function Avatar({
  email,
  online,
  color,
}: {
  email: string;
  online?: boolean;
  color?: string;
}) {
  const backgroundColor = color ?? identityColor(email);
  return (
    <span
      title={email}
      aria-hidden="true"
      className={s.avatar}
      data-online={online}
      style={{ backgroundColor, color: identityInk(backgroundColor) }}
    >
      {email.charAt(0).toUpperCase()}
    </span>
  );
}

export function AccountButton({
  email,
  open,
  color,
}: {
  email?: string;
  color?: string;
  open: () => void;
}) {
  return (
    <button
      className={s.accountButton}
      aria-label={email ? "Account and projects" : "Sign in"}
      title={email ? "Account and projects · " + email : "Sign in"}
      onClick={open}
    >
      {email ? <Avatar email={email} color={color} /> : "Sign in"}
    </button>
  );
}

function CanvasPeople({ c, email }: { c: Context; email: string }) {
  const peers = useActivity(c.room?.activity, "people");
  const person = peers.find((p) => p.email === email && p.camera);
  const self = email === c.room?.email;
  const active = self ? !!c.spotlight : !!person && person.key === c.following;
  const gathering = self && active && c.gather === c.spotlight;
  const label = self
    ? active
      ? gathering
        ? "End gather"
        : "End spotlight"
      : "Spotlight me"
    : (active ? "Stop following" : "Follow") + " " + email;
  return (
    <button
      className={s.follow}
      aria-label={label}
      aria-pressed={active}
      title={!self && !person ? "Not on the canvas" : label}
      disabled={!self && !person}
      onClick={(e) => {
        if (self) {
          c.follow("");
          c.spotlightMe(active ? "" : crypto.randomUUID());
        } else if (person) {
          c.spotlightMe("");
          c.follow(active ? "" : person.key);
        }
        e.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
      }}
    >
      {self ? <Radio /> : <ScanEye />}
      {self ? (active ? "End" : "Spotlight") : active ? "Stop" : "Follow"}
    </button>
  );
}
function FollowHint({ c }: { c: Context }) {
  const peers = useActivity(c.room?.activity, "people");
  if (peers.some((p) => p.email !== c.room?.email && p.camera)) return null;
  return (
    <p className={s.hint}>
      {c.live.limited
        ? "Follow will be available when live previews reconnect."
        : "You can follow someone when another collaborator is on the canvas."}
    </p>
  );
}
export function PeopleButton({ c }: { c: Context }) {
  const id = useId();
  const canvas = (!c.isTable && !c.isAgents) || c.readOnly;
  const {
    online,
    members,
    owner,
    participants = [],
    colors,
    limited,
    connected,
  } = c.live;
  const peers = participants.filter((p) => p.email !== c.room?.email);
  const absent = [
    ...(owner ? [{ email: owner, role: "owner" as const, joined: 1 }] : []),
    ...members,
  ].filter((p) => !online.includes(p.email));
  const groups = [
    { label: "Online", rows: participants },
    { label: "Offline", rows: absent.filter((p) => p.joined) },
    { label: "Invited", rows: absent.filter((p) => !p.joined) },
  ];
  return (
    <>
      <button
        className={s.peopleButton}
        aria-label="People"
        title={connected ? online.length + " online" : "Reconnecting"}
        popoverTarget={id}
      >
        <span className={s.stack}>
          {peers.length ? (
            peers
              .slice(0, 3)
              .map((p) => (
                <Avatar key={p.email} email={p.email} color={p.color} />
              ))
          ) : (
            <Users />
          )}
          {peers.length > 3 && <strong>+{peers.length - 3}</strong>}
        </span>
        <span>{connected ? online.length : "…"}</span>
      </button>
      {canvas && (
        <button
          className={s.followMenu}
          aria-label="Follow collaborator"
          popoverTarget={id}
          title="Follow a collaborator or spotlight your view"
        >
          <ScanEye />
          {c.following ? "Following" : "Follow"}
        </button>
      )}
      {limited && (
        <small title="Live previews interrupted">Reconnecting previews…</small>
      )}
      <div id={id} popover="auto" className={s.people} aria-label="People">
        <div className={s.peopleTitle}>
          <strong>People</strong>
          {connected && canvas && !c.readOnly && !c.spotlight && (
            <button
              className={s.follow}
              title="Bring everyone to your view after a five-second countdown"
              disabled={limited || !peers.length}
              onClick={(e) => {
                const id = crypto.randomUUID();
                c.follow("");
                c.setGather(id);
                c.spotlightMe(id);
                e.currentTarget
                  .closest<HTMLElement>("[popover]")
                  ?.hidePopover();
              }}
            >
              <Group />
              Gather
            </button>
          )}
        </div>
        {connected && canvas && <FollowHint c={c} />}
        {!connected ? (
          <p>Reconnecting…</p>
        ) : (
          groups.map(
            ({ label, rows }) =>
              rows.length > 0 && (
                <section key={label}>
                  <h3>
                    {label} · {rows.length}
                  </h3>
                  {rows.map((p) => (
                    <div key={p.email}>
                      <Avatar
                        email={p.email}
                        color={colors?.[p.email]}
                        online={label === "Online"}
                      />
                      <span title={p.email}>
                        {p.email}
                        {p.email === c.room?.email ? " (you)" : ""}
                      </span>
                      <small>{roleLabel[p.role]}</small>
                      {label === "Online" && canvas && (
                        <CanvasPeople c={c} email={p.email} />
                      )}
                    </div>
                  ))}
                </section>
              ),
          )
        )}
      </div>
    </>
  );
}
export function ShareButton({ c }: { c: Context }) {
  return (
    <>
      {c.room && <PeopleButton c={c} />}
      <button
        aria-label="Share"
        title="Share model"
        className={s.trigger}
        onClick={c.share}
      >
        <Users />
        <span className={s.text}>Share</span>
      </button>
    </>
  );
}
