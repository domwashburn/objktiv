import type { Context } from "../main";
import { Users } from "lucide-react";
import s from "./Sharing.module.scss";
export function Avatar({ email, online }: { email: string; online?: boolean }) {
  const colors = ["#6244cd", "#007d72", "#b64286", "#185995", "#98551c"];
  const n = [...email].reduce((s, x) => s + x.charCodeAt(0), 0);
  return (
    <span
      title={email}
      aria-hidden="true"
      className={s.avatar}
      data-online={online}
      style={{ backgroundColor: colors[n % colors.length] }}
    >
      {email.charAt(0).toUpperCase()}
    </span>
  );
}

export function AccountButton({
  email,
  open,
}: {
  email?: string;
  open: () => void;
}) {
  return (
    <button
      className={s.accountButton}
      aria-label={email ? "Account and projects" : "Sign in"}
      title={email ? "Account and projects · " + email : "Sign in"}
      onClick={open}
    >
      {email ? <Avatar email={email} /> : "Sign in"}
    </button>
  );
}

export function ShareButton({ c }: { c: Context }) {
  const peers = c.live.online.filter((email) => email !== c.room?.email);
  return (
    <button
      aria-label="Share"
      title={peers.length ? "Online with " + peers.join(", ") : "Share model"}
      className={s.trigger}
      onClick={c.share}
    >
      {peers.length ? (
        <span className={s.stack}>
          {peers.slice(0, 2).map((email) => (
            <Avatar key={email} email={email} />
          ))}
          {peers.length > 2 && <strong>+{peers.length - 2}</strong>}
        </span>
      ) : (
        <Users />
      )}
      <span className={s.text}>Share</span>
    </button>
  );
}
