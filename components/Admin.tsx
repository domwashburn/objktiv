import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Copy,
  Database,
  Globe,
  LayoutGrid,
  Mail,
  Monitor,
  Network,
  Plus,
  RefreshCw,
  Search,
  UserCheck,
  Users,
  Waypoints,
} from "lucide-react";
import brand from "../identity.svg?url";
import { Wordmark } from "./Wordmark";
import { request, SharingError, type Identity } from "../multiplayer";
import { useAccount, useTask } from "./Account";
import ui from "./ui.module.scss";
import share from "./Sharing.module.scss";
import s from "./Admin.module.scss";

const tabs = { Overview: LayoutGrid, Users, Invitations: Mail };
type Tab = keyof typeof tabs;
const projects = "/?projects=1";
const when = (at: number) =>
  new Date(at).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

export default function Admin() {
  const { me, prompt, signOut } = useAccount("admin");
  const [tab, select] = useState<Tab>("Overview");
  useEffect(() => {
    document.title = "Objectify · Administration";
    if (!me?.admin) return;
    // A sign-out or account switch in another tab invalidates this view.
    const verify = async () => {
      try {
        const current = await request<Identity>("session");
        if (!current.admin || current.email !== me.email) location.reload();
      } catch {
        location.reload();
      }
    };
    window.addEventListener("focus", verify);
    window.addEventListener("pageshow", verify);
    return () => {
      window.removeEventListener("focus", verify);
      window.removeEventListener("pageshow", verify);
    };
  }, [me?.email, me?.admin]);
  if (!me?.admin)
    return (
      <div className={ui.app + " " + share.gate}>
        <section className={share.body}>
          <a className={share.logo} href={projects}>
            <img src={brand} width={26} alt="" />
            <Wordmark />
          </a>
          <h1>Administration</h1>
          {me ? (
            <>
              <p role="alert">{me.email} doesn’t have administrator access.</p>
              <button className={share.primary} onClick={signOut}>
                Switch account
              </button>
            </>
          ) : (
            <p>Sign in with the administrator email address.</p>
          )}
          {prompt}
          <a className={share.back} href={projects}>
            <ArrowLeft /> Back to projects
          </a>
        </section>
      </div>
    );
  return (
    <div className={ui.app + " " + s.console}>
      <header>
        <div className={s.wrap}>
          <div className={s.brand}>
            <img src={brand} width="27" alt="" />
            <Wordmark /> <i /> <span>Admin</span>
          </div>
          <a href={projects}>
            Projects <ArrowUpRight />
          </a>
          <span className={s.email}>{me.email}</span>
          <button onClick={signOut}>Sign out</button>
        </div>
      </header>
      <div className={s.wrap}>
        <div className={s.tabs} role="navigation" aria-label="Admin">
          {(Object.keys(tabs) as Tab[]).map((key) => {
            const Icon = tabs[key];
            return (
              <button
                key={key}
                aria-current={tab === key ? "page" : undefined}
                onClick={() => select(key)}
              >
                <Icon />
                {key}
              </button>
            );
          })}
        </div>
        {prompt}
        {tab === "Overview" ? (
          <Overview email={me.email} />
        ) : tab === "Users" ? (
          <Accounts email={me.email} />
        ) : (
          <Invitations email={me.email} />
        )}
      </div>
    </div>
  );
}

function usePanel<T>(email: string, action: string) {
  const [data, set] = useState<T>();
  const { run, busy, error } = useTask();
  function update(route = action, body: object = {}, done?: () => void) {
    return run(async () => {
      try {
        const result = await request<T>(route, { as: email, ...body });
        set(result);
        done?.();
      } catch (err) {
        if (err instanceof SharingError && [401, 403].includes(err.status))
          location.reload();
        throw err;
      }
    });
  }
  useEffect(() => {
    update();
  }, [email, action]);
  return {
    data,
    busy,
    update,
    status: error ?? (!data && <p role="status">Loading…</p>),
    refresh: (
      <button
        disabled={busy}
        aria-label="Refresh"
        title="Refresh"
        onClick={() => update()}
      >
        <RefreshCw />
      </button>
    ),
  };
}

const verbs = {
  issue: "Created a beta code",
  revoke: "Revoked a beta code",
  redeem: "Redeemed a beta code",
  grant: "Granted beta access",
  signout: "Revoked sessions",
  suspend: "Suspended account",
  restore: "Restored account",
};
type Event = {
  id: number;
  at: number;
  actor: string;
  action: keyof typeof verbs;
  target: string;
};
type LocationRow = { name: string; opens: number };
type Locations = {
  total: number;
  minimum: number;
  countries: LocationRow[];
  states: LocationRow[];
};
type Summary = {
  users: number;
  signedIn: number;
  connections: number;
  shared: number;
  bytes: number;
  local: { browsers: number; min: number; max: number | null };
  locations: Locations | null;
  events: Event[];
};

function estimate({ browsers, min, max }: Summary["local"]) {
  if (!browsers) return "—";
  if (max === null) return min + "+";
  return min === max ? min : min + "–" + max;
}
function size(bytes: number) {
  if (bytes < 1048576) return Math.ceil(bytes / 1024) + " KB";
  return (bytes / 1048576).toFixed(1) + " MB";
}
function LocationList({ title, rows }: { title: string; rows: LocationRow[] }) {
  const total = rows.reduce((sum, row) => sum + row.opens, 0);
  return (
    <section className={s.places} aria-label={title}>
      <h3>
        {title}
        <small>
          {total.toLocaleString()} {total === 1 ? "open" : "opens"}
        </small>
      </h3>
      <ul>
        {rows.map(({ name, opens }) => (
          <li key={name}>
            <span>{name}</span>
            <span className={s.track} aria-hidden="true">
              <span style={{ width: (100 * opens) / total + "%" }} />
            </span>
            <strong>{opens.toLocaleString()}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}

function LocationStats({ data }: { data: Locations | null }) {
  return (
    <>
      <div className={s.heading}>
        <h2>App opens by location</h2>
        <small>Last 30 days</small>
      </div>
      <div className={s.panel}>
        {data?.total ? (
          <>
            <div className={s.locations}>
              <LocationList title="Countries" rows={data.countries} />
              {data.states.length > 0 && (
                <LocationList title="U.S. states" rows={data.states} />
              )}
            </div>
            <small className={s.hint}>
              Estimated from network location. Reloads count as opens. Places
              with fewer than {data.minimum} opens are grouped.
            </small>
          </>
        ) : (
          <div className={s.placeholder}>
            <Globe />
            <span>
              {data
                ? "No online app opens reported yet."
                : "Location reporting is off."}
              <small>
                {data
                  ? "Country and U.S. state totals will appear as people open the app."
                  : "A trusted proxy can supply country and U.S. state codes when the app is hosted."}
              </small>
            </span>
          </div>
        )}
      </div>
    </>
  );
}

function Overview({ email }: { email: string }) {
  const { data, status, refresh } = usePanel<Summary>(email, "admin/overview");
  const n = data?.local.browsers;
  const metrics =
    data &&
    ([
      [Users, "Total users", data.users, "Verified accounts"],
      [UserCheck, "Signed in", data.signedIn, "Users with unexpired sessions"],
      [Network, "Live connections", data.connections, "Open shared model tabs"],
      [Waypoints, "Shared models", data.shared, "Stored on this server"],
      [
        Monitor,
        "Local models",
        estimate(data.local),
        n
          ? `${n} opted-in browser${n === 1 ? "" : "s"} · Last 30 days`
          : "No opted-in browsers · Last 30 days",
      ],
      [
        Database,
        "Database size",
        size(data.bytes),
        "Includes shared version history",
      ],
    ] as const);
  return (
    <>
      <div className={s.heading}>
        <h1>Usage</h1>
        {refresh}
      </div>
      {status}
      {metrics && (
        <div className={s.metrics}>
          {metrics.map(([Icon, label, value, note]) => (
            <div key={label}>
              <span>
                <Icon />
                {label}
              </span>
              <strong>{value}</strong>
              <small>{note}</small>
            </div>
          ))}
        </div>
      )}
      {data && (
        <>
          <LocationStats data={data.locations} />
          <div className={s.heading}>
            <h2>Recent activity</h2>
          </div>
          <div className={s.panel}>
            {!data.events.length && (
              <p className={s.empty}>
                Account and beta invitation changes will appear here.
              </p>
            )}
            {data.events.map(({ id, actor, target, action, at }) => (
              <div className={s.row} key={id}>
                <div className={s.detail}>
                  <strong>{verbs[action]}</strong>
                  <small>{actor}</small>
                </div>
                <span className={s.target}>
                  {target.includes("@") ? target : "•••• " + target}
                </span>
                <time title={new Date(at).toLocaleString()}>{when(at)}</time>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

type User = {
  email: string;
  admin: number;
  beta: number;
  sessions: number;
  owned: number;
  suspendedAt: number | null;
};
const changes = {
  grant: [
    "Grant beta access",
    "They’ll be able to create and own shared models.",
  ],
  suspend: [
    "Suspend",
    "This ends all sessions and blocks new sign-ins. Their models and permissions stay in place.",
  ],
  restore: [
    "Restore access",
    "They’ll be able to sign in again with their existing permissions.",
  ],
  signout: [
    "Revoke sessions",
    "They’ll be signed out on all devices. They can sign back in.",
  ],
};
type Change = keyof typeof changes;

function Accounts({ email }: { email: string }) {
  const { data, busy, update, refresh, status } = usePanel<{ users: User[] }>(
    email,
    "admin/users",
  );
  const [query, setQuery] = useState("");
  const [pending, confirm] = useState<{ action: Change; user: string }>();
  const [notice, notify] = useState("");
  const users = data?.users.filter((user) =>
    user.email.includes(query.trim().toLowerCase()),
  );
  function control(user: string, action: Change) {
    return (
      <button
        disabled={busy}
        onClick={() => {
          notify("");
          confirm({ user, action });
        }}
      >
        {changes[action][0]}
      </button>
    );
  }
  return (
    <>
      <div className={s.heading}>
        <h1>Accounts</h1>
        <label className={s.search}>
          <Search />
          <input
            type="search"
            aria-label="Search users"
            placeholder="Search by email"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              confirm(undefined);
              notify("");
            }}
          />
        </label>
        {refresh}
      </div>
      {status}
      {notice && <p role="status">{notice}</p>}
      {users && (
        <div className={s.panel}>
          {!users.length && (
            <p className={s.empty}>No accounts match your search.</p>
          )}
          {users.map((person) => {
            const target = person.email;
            return (
              <div key={target} className={s.record}>
                <div className={s.row}>
                  <div className={s.detail}>
                    <strong>{target}</strong>
                    <small>
                      {person.owned} shared{" "}
                      {person.owned === 1 ? "model" : "models"} owned ·{" "}
                      {person.sessions}{" "}
                      {person.sessions === 1 ? "session" : "sessions"}
                    </small>
                  </div>
                  <span
                    className={s.badge}
                    data-danger={!!person.suspendedAt}
                    data-active={!!person.beta}
                  >
                    {person.suspendedAt
                      ? "Suspended"
                      : person.admin
                        ? "Admin"
                        : person.beta
                          ? "Beta"
                          : "Standard"}
                  </span>
                  {!person.admin && pending?.user !== target && (
                    <div className={s.actions}>
                      {person.suspendedAt ? (
                        control(target, "restore")
                      ) : (
                        <>
                          {!person.beta && control(target, "grant")}
                          {person.sessions > 0 && control(target, "signout")}
                          {control(target, "suspend")}
                        </>
                      )}
                    </div>
                  )}
                </div>
                {pending?.user === target && (
                  <div className={s.confirm}>
                    <p>{changes[pending.action][1]}</p>
                    <button disabled={busy} onClick={() => confirm(undefined)}>
                      Cancel
                    </button>
                    <button
                      className={s.primary}
                      disabled={busy}
                      onClick={() =>
                        update(
                          "admin/" + pending.action,
                          { email: target },
                          () => {
                            notify(verbs[pending.action] + " · " + target);
                            confirm(undefined);
                          },
                        )
                      }
                    >
                      Confirm {changes[pending.action][0].toLowerCase()}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

type Invite = { id: string; tail: string; expires: number };
type Codes = {
  code?: string;
  invites: Invite[];
  history: {
    id: string;
    tail: string;
    closedAt: number;
    status: string;
    usedBy: string | null;
  }[];
};

function Invitations({ email }: { email: string }) {
  const { data, busy, update, refresh, status } = usePanel<Codes>(
    email,
    "beta/list",
  );
  const [copied, copy] = useState(false);
  const clipboard = useTask();
  const code = data?.code;
  return (
    <>
      <div className={s.heading}>
        <h1>Beta invitations</h1>
        <button
          className={s.primary}
          disabled={busy}
          onClick={() => update("beta/issue", {}, () => copy(false))}
        >
          <Plus /> Generate invite code
        </button>
        {refresh}
      </div>
      <p>
        Each code lets one person create and own shared models. Codes expire
        after seven days. To invite a viewer or editor to a model, use Share in
        that model.
      </p>
      {status}
      {code && (
        <div className={s.code}>
          <input
            aria-label="New beta invite code"
            readOnly
            value={code}
            onFocus={(e) => e.target.select()}
          />
          <button
            onClick={() =>
              clipboard.run(async () => {
                await navigator.clipboard.writeText(code);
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
          <small>Copy this code now. You won’t see the full code again.</small>
          {clipboard.error}
        </div>
      )}
      {data && (
        <>
          <div className={s.heading}>
            <h2>Unused codes</h2>
            <small>{data.invites.length}</small>
          </div>
          <div className={s.panel}>
            {!data.invites.length && (
              <p className={s.empty}>No unused codes.</p>
            )}
            {data.invites.map(({ id, tail, expires }) => (
              <div key={id} className={s.row}>
                <code>•••• {tail}</code>
                <time>Expires {when(expires)}</time>
                <button
                  disabled={busy}
                  aria-label={"Revoke code ending in " + tail}
                  onClick={() => update("beta/revoke", { id })}
                >
                  Revoke
                </button>
              </div>
            ))}
          </div>
          {data.history.length > 0 && (
            <>
              <div className={s.heading}>
                <h2>Recent history</h2>
              </div>
              <div className={s.panel}>
                {data.history.map(({ id, tail, status, closedAt, usedBy }) => (
                  <div key={id} className={s.row}>
                    <code>•••• {tail}</code>
                    <span className={s.badge} data-active={!!usedBy}>
                      {status}
                    </span>
                    {usedBy && <span className={s.target}>{usedBy}</span>}
                    <time>{when(closedAt)}</time>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}
