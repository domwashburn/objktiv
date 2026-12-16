import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  Ellipsis,
  File,
  Link2,
  Monitor,
  Users,
  MonitorDown,
  PenLine,
  Plus,
  Search,
  Trash2,
  FileDown,
  X,
} from "lucide-react";
import type { Context } from "../main";
import { download } from "../model";
import { exportSnapshot } from "../ooux";
import {
  lastEmail,
  multiplayer,
  loginFlow,
  livePath,
  roleLabel,
  request,
  SharedProject,
  SharingError,
  type Identity,
  type LibraryEntry,
} from "../multiplayer";
import { reportLocalCount } from "../localCount";
import { ProjectFiles } from "./ProjectFiles";
import {
  deleteProject,
  editProject,
  exportModel,
  forgetDeleted,
  listProjects,
  openProject,
  ProjectConflict,
  resumeProject,
  sharedIds,
  UpgradeBlocked,
  type ProjectInfo,
} from "../projects";
import { Dialog, NameDialog } from "./Workspace";
import { OfflineStatus } from "./AppAccess";
import s from "./ProjectLibrary.module.scss";

export const AccountDialog =
  multiplayer &&
  lazy(() => import("./Account").then((m) => ({ default: m.AccountDialog })));
const LibrarySharing =
  multiplayer &&
  lazy(() => import("./Sharing").then((m) => ({ default: m.LibrarySharing })));

export function Preview({
  info: { nodes, edges, frames = [] },
}: {
  info: ProjectInfo;
}) {
  if (!nodes.length && !frames.length)
    return (
      <span className={s.blank}>
        <File /> Empty map
      </span>
    );
  const boxes = [
    ...frames,
    ...nodes.map((n) => ({ ...n, width: 284, height: 168 })),
  ];
  const left = Math.min(...boxes.map((b) => b.x)),
    top = Math.min(...boxes.map((b) => b.y));
  const width = Math.max(...boxes.map((b) => b.x + b.width)) - left;
  const height = Math.max(...boxes.map((b) => b.y + b.height)) - top;
  const compact = height > 950 || width > 1800;
  return (
    <svg
      className={s.map}
      aria-hidden="true"
      viewBox={[left - 15, top - 15, width + 30, height + 30].join(" ")}
    >
      {frames.map(({ x, y, width, height, color }, i) => (
        <rect
          key={i}
          x={x}
          y={y}
          width={width}
          height={height}
          rx="24"
          fill={color}
          fillOpacity=".08"
          stroke={color}
          strokeOpacity=".3"
          strokeWidth="5"
        />
      ))}
      {edges.map(([from, to], i) => {
        const a = nodes[from],
          b = nodes[to];
        const mid = (a.x + b.x) / 2 + 142;
        return (
          <path
            key={i}
            d={`M${a.x + 142},${a.y + 84} C${mid},${a.y + 84} ${mid},${b.y + 84} ${b.x + 142},${b.y + 84}`}
            stroke={a.color}
            strokeOpacity=".75"
            strokeWidth={compact ? 11 : 6}
            fill="none"
          />
        );
      })}
      {nodes.map(({ x, y, color, name }, i) => (
        <g key={i} transform={`translate(${x} ${y})`}>
          <rect
            width="284"
            height="168"
            rx="19"
            fill="white"
            stroke={compact ? color : "#c9cbd9"}
            strokeWidth={compact ? 7 : 4}
          />
          <rect
            width="284"
            height="62"
            rx="17"
            fill={color}
            opacity={compact ? 0.24 : 0.11}
          />
          <rect x="18" y="17" width="28" height="28" rx="7" fill={color} />
          <text x="59" y="40" fill="#29293b" fontSize="26" fontWeight="650">
            {name.length > 12 ? name.slice(0, 11) + "…" : name}
          </text>
          <path
            d="M24 90H251 M24 115H212 M24 140H142"
            stroke="#dfe0eb"
            strokeWidth="10"
            strokeLinecap="round"
          />
        </g>
      ))}
    </svg>
  );
}

function modified(date: number) {
  const minutes = Math.floor((Date.now() - date) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return minutes + " min ago";
  if (minutes < 1440) return Math.floor(minutes / 60) + " hr ago";
  return new Date(date).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

type Action = { kind: "Rename" | "Duplicate" | "Delete"; info: ProjectInfo };

export function ProjectLibrary({ c }: { c: Context }) {
  const panel = useRef<HTMLDialogElement>(null);
  const [projects, setProjects] = useState<ProjectInfo[]>();
  const [shared, setShared] = useState<LibraryEntry[]>([]);
  const [identity, identify] = useState<Identity>();
  const [unavailable, setUnavailable] = useState(false);
  const accountEmail =
    identity?.email ?? (multiplayer ? lastEmail() : undefined);
  const [login, signIn] = useState(
    () =>
      loginFlow() === "projects" &&
      new URLSearchParams(location.search).has("error"),
  );
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("recent");
  const [menu, setMenu] = useState<string>();
  const [managing, manage] = useState<{
    project: SharedProject;
    title: string;
    unshare: boolean;
  }>();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2400);
    return () => clearTimeout(timer);
  }, [copied]);
  const [action, setAction] = useState<Action>();
  const [deleting, setDeleting] = useState<{
    project: SharedProject;
    item: LibraryEntry;
  }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const active = c.autosave.ref.current;
  const canClose = active.revision > 0 || c.guide === "welcome";
  const close = () => {
    if (canClose && !busy) c.closeLibrary();
  };
  async function refresh() {
    try {
      const saved = await listProjects();
      setProjects(saved);
      if (multiplayer) {
        try {
          const user = await request<Identity>("session");
          identify(user);
          setUnavailable(false);
          if (!user.email) {
            setShared([]);
          } else {
            const known = await sharedIds(user.email);
            const data = await request<{
              items: LibraryEntry[];
              deleted: string[];
            }>("library", {
              as: user.email,
              known: known.slice(0, 500),
            });
            setShared(data.items);
            await forgetDeleted(data.deleted ?? []);
            const { recoverMoves } = await import("../moveLocal");
            const current = (await recoverMoves(user.email))
              ? await listProjects()
              : saved;
            setProjects(current);
            void reportLocalCount(current.length).catch(() => {});
          }
        } catch {
          setUnavailable(true);
          identify(undefined);
          setShared([]);
        }
      }
    } catch {
      setError(
        "Couldn't read projects. Check this site's browser storage and try again.",
      );
    }
  }
  useEffect(() => {
    const dialog = panel.current!;
    dialog.showModal();
    if (matchMedia("(pointer: fine)").matches)
      dialog.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    return () => {
      dialog.close();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
    };
  }, []);
  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (err) {
      setError(
        err instanceof SharingError
          ? err.message
          : err instanceof ProjectConflict
            ? "This project changed in another tab. Review the updated library and try again."
            : "Couldn't finish that change. Check your browser storage and try again.",
      );
      await refresh();
    } finally {
      setBusy(false);
    }
  }
  function open(info: ProjectInfo) {
    run(async () => {
      const selected = await openProject(info.id);
      if (selected.id === active.id && selected.revision === active.revision)
        close();
      else c.openProject(selected);
    });
  }
  function sharedActions(item: LibraryEntry, email: string) {
    const key = "shared-" + item.id;
    const project =
      item.id === c.room?.id && email === c.room.email
        ? c.room
        : new SharedProject(item.id, email);
    const show = (unshare: boolean) =>
      manage({ project, title: item.title, unshare });
    const save = (csv: boolean) =>
      run(async () => {
        const { model } = await project.download();
        if (csv) download(model);
        else exportSnapshot(item.id, model);
      });
    return (
      <>
        <button
          className={s.more}
          aria-label={"Actions for shared " + item.title}
          aria-expanded={menu === key}
          disabled={busy}
          onClick={(e) => {
            e.stopPropagation();
            setMenu(menu === key ? undefined : key);
          }}
        >
          <Ellipsis />
        </button>
        {menu === key && (
          <div className={s.menu + " " + s.sharedMenu}>
            {item.role === "owner" && (
              <button onClick={() => show(false)}>
                <Users /> Manage collaborators
              </button>
            )}
            <button
              onClick={() =>
                run(async () => {
                  try {
                    await navigator.clipboard.writeText(
                      location.origin + livePath(item.id),
                    );
                    setCopied(true);
                  } catch {
                    throw new SharingError(
                      0,
                      "Couldn’t copy the link. Allow clipboard access and try again.",
                    );
                  }
                })
              }
            >
              <Link2 /> Copy link
            </button>
            {item.role !== "viewer" && (
              <>
                <button onClick={() => save(false)}>
                  <FileDown /> Download .ooux
                </button>
                <button onClick={() => save(true)}>
                  <Download /> Export CSV
                </button>
              </>
            )}
            {item.role === "owner" && (
              <>
                <button onClick={() => show(true)}>
                  <Monitor /> Unshare and make local
                </button>
                <button
                  className={s.destructive}
                  onClick={() => setDeleting({ item, project })}
                >
                  <Trash2 /> Delete
                </button>
              </>
            )}
          </div>
        )}
      </>
    );
  }
  function change({ kind, info }: Action, name: string) {
    run(async () => {
      if (
        kind === "Rename" &&
        info.id === active.id &&
        info.revision === active.revision
      ) {
        c.update({ ...c.m, title: name });
        close();
        return;
      }
      await editProject(info, name, kind === "Duplicate");
      if (kind === "Rename" && info.id === active.id) {
        c.openProject(await openProject(info.id));
        return;
      }
      setQuery("");
      await refresh();
    });
  }
  function remove(info: ProjectInfo) {
    setAction(undefined);
    run(async () => {
      await deleteProject(info);
      if (info.id === active.id) c.openProject(await resumeProject());
      else await refresh();
    });
  }
  const visible = projects?.filter((p) =>
    p.title.toLowerCase().includes(query.trim().toLowerCase()),
  );
  if (sort === "name") visible?.sort((a, b) => a.title.localeCompare(b.title));
  const online = shared.filter((item) =>
    item.title.toLowerCase().includes(query.trim().toLowerCase()),
  );
  if (sort === "name") online.sort((a, b) => a.title.localeCompare(b.title));
  return (
    <>
      <dialog
        ref={panel}
        data-project-drop=""
        className={s.library}
        aria-labelledby="library-heading"
        onClick={(e) => {
          if (e.target === panel.current) close();
          setMenu(undefined);
        }}
        onCancel={(e) => {
          e.preventDefault();
          if (menu) setMenu(undefined);
          else close();
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <div className={s.body}>
          <header>
            <h1 id="library-heading">Projects</h1>
            {copied && (
              <span role="status" className={s.copied}>
                <Check /> Link copied
              </span>
            )}
            {multiplayer && !accountEmail && (
              <button className={s.signIn} onClick={() => signIn(true)}>
                Sign in
              </button>
            )}
            <div className={s.actions}>
              <ProjectFiles
                disabled={busy}
                preview={c.previewFile}
                create={c.createProject}
                error={setError}
              />
              <button disabled={busy} className={s.new} onClick={c.newModel}>
                <Plus />
                New model
              </button>
            </div>
            {canClose && (
              <button
                className={s.close}
                aria-label="Close projects"
                onClick={close}
              >
                <X />
              </button>
            )}
          </header>
          <div className={s.toolbar}>
            <div className={s.search}>
              <Search />
              <input
                type="search"
                aria-label="Search projects"
                placeholder="Search projects"
                value={query}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !busy &&
                    visible &&
                    visible.length + online.length === 1
                  ) {
                    if (visible.length) open(visible[0]);
                    else location.assign(livePath(online[0].id));
                  }
                }}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <select
              aria-label="Sort projects"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="recent">Last edited</option>
              <option value="name">Name</option>
            </select>
          </div>
          {error && (
            <div className={s.error} role="alert">
              {error}
              <button onClick={() => run(refresh)}>Refresh</button>
            </div>
          )}
          <div className={s.grid} aria-busy={busy || !projects}>
            {online.map((item) => (
              <article key={"live-" + item.id} className={s.card}>
                <button
                  className={s.open}
                  aria-label={"Open shared " + item.title}
                  disabled={busy}
                  onClick={() =>
                    item.id === c.room?.id
                      ? close()
                      : location.assign(livePath(item.id))
                  }
                >
                  <span className={s.preview}>
                    <span className={s.shared}>
                      <Users /> Shared · {roleLabel[item.role]}
                    </span>
                  </span>
                  <span className={s.name}>
                    <strong>{item.title}</strong>
                    {item.id === c.room?.id && (
                      <span className={s.badge}>
                        <Check />
                        Current
                      </span>
                    )}
                  </span>
                  <small>
                    {item.owner} · {modified(item.updatedAt)}
                  </small>
                </button>
                {multiplayer &&
                  identity?.email &&
                  sharedActions(item, identity.email)}
              </article>
            ))}
            {visible?.map((info) => (
              <article key={info.id} className={s.card}>
                <button
                  className={s.open}
                  aria-label={"Open " + info.title}
                  title={info.title}
                  disabled={busy}
                  onClick={() => open(info)}
                >
                  <span className={s.preview}>
                    <Preview info={info} />
                  </span>
                  <span className={s.name}>
                    <strong>{info.title}</strong>
                    {info.id === active.id &&
                      info.revision === active.revision && (
                        <span className={s.badge}>
                          <Check />
                          Current
                        </span>
                      )}
                  </span>
                  <small>
                    {info.count} {info.count === 1 ? "object" : "objects"} ·{" "}
                    <time
                      title={new Date(info.updatedAt).toLocaleString()}
                      dateTime={new Date(info.updatedAt).toISOString()}
                    >
                      {modified(info.updatedAt)}
                    </time>
                  </small>
                </button>
                <button
                  className={s.more}
                  aria-label={"Actions for " + info.title}
                  aria-expanded={menu === info.id}
                  disabled={busy}
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenu(menu === info.id ? undefined : info.id);
                  }}
                >
                  <Ellipsis />
                </button>
                {menu === info.id && (
                  <div className={s.menu}>
                    <button onClick={() => setAction({ kind: "Rename", info })}>
                      <PenLine />
                      Rename
                    </button>
                    <button
                      onClick={() => setAction({ kind: "Duplicate", info })}
                    >
                      <Copy />
                      Duplicate
                    </button>
                    <button
                      onClick={() =>
                        run(async () =>
                          exportSnapshot(info.id, await exportModel(info.id)),
                        )
                      }
                    >
                      <FileDown /> Export .ooux
                    </button>
                    <button
                      onClick={() =>
                        run(async () => download(await exportModel(info.id)))
                      }
                    >
                      <Download />
                      Export CSV
                    </button>
                    <button
                      className={s.destructive}
                      onClick={() => setAction({ kind: "Delete", info })}
                    >
                      <Trash2 />
                      Delete
                    </button>
                  </div>
                )}
              </article>
            ))}
            {!projects && !error && <p role="status">Loading projects…</p>}
            {visible?.length === 0 && !online.length && (
              <div className={s.empty}>
                {projects?.length || shared.length ? (
                  <>
                    <strong>No matching projects</strong>
                    <button onClick={() => setQuery("")}>Clear search</button>
                  </>
                ) : (
                  <>
                    <strong>No saved projects yet</strong>Start a new model or
                    open an .ooux file or a CSV.
                  </>
                )}
              </div>
            )}
          </div>
          <footer>
            {multiplayer ? (
              <span className={s.local}>
                {identity?.email ? (
                  <>
                    <button
                      className={s.account}
                      aria-label="Account settings"
                      title="Account settings"
                      onClick={() => signIn(true)}
                    >
                      <Users /> <span>{identity.email}</span> <ChevronDown />
                    </button>
                    {identity.admin && (
                      <a href="/admin" target="_blank" rel="noopener">
                        Admin
                      </a>
                    )}
                    {!identity.beta && (
                      <button onClick={() => signIn(true)}>Beta access</button>
                    )}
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
                  </>
                ) : accountEmail && unavailable ? (
                  <>
                    <Users />{" "}
                    <span>{accountEmail} · Shared models unavailable</span>
                  </>
                ) : (
                  <>
                    <Monitor />
                    Private projects stay in this browser.
                  </>
                )}
              </span>
            ) : (
              <span className={s.local}>
                <Monitor />
                {c.availability.installed
                  ? "Saved on this device."
                  : "Saved in this browser only."}{" "}
                Export .ooux for a backup.
              </span>
            )}
            {import.meta.env.PROD && (
              <button
                className={s.access}
                aria-label={c.accessLabel}
                onClick={() => c.showAccess(true)}
              >
                <OfflineStatus c={c} />
                {!c.availability.installed && (
                  <span>
                    <MonitorDown />
                    Install Objectify
                  </span>
                )}
              </button>
            )}
          </footer>
        </div>
      </dialog>
      {deleting && (
        <Dialog
          title="Delete shared model?"
          close={() => {
            if (!busy) setDeleting(undefined);
          }}
        >
          <p className={s.confirm}>
            Delete <b>{deleting.item.title}</b> from the cloud and this browser?
            This removes the model and all its versions, disconnects everyone
            and disables the link. This can’t be undone.
          </p>
          <footer>
            <button
              data-default-focus
              disabled={busy}
              onClick={() => setDeleting(undefined)}
            >
              Cancel
            </button>
            <button
              className={s.remove}
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const { item, project } = deleting;
                  try {
                    await project.call("delete", {
                      confirm: true,
                      revision: item.revision,
                    });
                    await forgetDeleted([item.id]);
                    if (item.id === c.room?.id)
                      location.replace("/?projects=1");
                    else await refresh();
                  } finally {
                    setDeleting(undefined);
                  }
                })
              }
            >
              {busy ? "Deleting…" : "Delete everywhere"}
            </button>
          </footer>
        </Dialog>
      )}
      {LibrarySharing && managing && (
        <Suspense fallback={null}>
          <LibrarySharing
            {...managing}
            close={() => {
              manage(undefined);
              void refresh();
            }}
          />
        </Suspense>
      )}
      {AccountDialog && login && (
        <Suspense fallback={null}>
          <AccountDialog
            total={projects?.length}
            close={() => {
              signIn(false);
              refresh();
            }}
          />
        </Suspense>
      )}
      {action &&
        (action.kind === "Delete" ? (
          <Dialog title="Delete project?" close={() => setAction(undefined)}>
            <p className={s.confirm}>
              “{action.info.title}” and its version history will be removed from
              this browser. This cannot be undone.
            </p>
            <footer>
              <button onClick={() => setAction(undefined)}>Cancel</button>
              <button className={s.remove} onClick={() => remove(action.info)}>
                Delete project
              </button>
            </footer>
          </Dialog>
        ) : (
          <NameDialog
            close={() => setAction(undefined)}
            request={{
              title: action.kind + " project",
              label: "Project name",
              value:
                action.info.title +
                (action.kind === "Duplicate" ? " copy" : ""),
              submit: action.kind === "Duplicate" ? "Duplicate" : "Save",
              save: (name) => change(action, name),
            }}
          />
        ))}
    </>
  );
}

export function SaveWarning({ c }: { c: Context }) {
  const [confirm, setConfirm] = useState(false);
  const conflict = c.autosave.state === "conflict";
  if (!conflict && c.autosave.state !== "failed") return null;
  return (
    <>
      <div className={s.warning} role="alert">
        <span>
          {conflict
            ? "This project changed or was deleted in another tab. Your edits are unsaved."
            : "Your edits couldn’t be saved. Check available browser storage."}
        </span>
        <button onClick={c.downloadProject}>Export .ooux</button>
        <button onClick={() => download(c.m)}>Export CSV</button>
        {!conflict && <button onClick={c.autosave.retry}>Retry save</button>}
        <button onClick={() => setConfirm(true)}>Reload</button>
      </div>
      {confirm && (
        <Dialog title="Discard unsaved edits?" close={() => setConfirm(false)}>
          <p>
            Reloading will discard edits in this tab. Export a file first to
            keep them.
          </p>
          <footer>
            <button onClick={() => setConfirm(false)}>Cancel</button>
            <button className={s.remove} onClick={c.autosave.discard}>
              Discard and reload
            </button>
          </footer>
        </Dialog>
      )}
    </>
  );
}

export function StorageError({ error }: { error: Error }) {
  return (
    <div className={s.startup} role="alert">
      <h1>Couldn’t open your projects</h1>
      <p>
        {error instanceof UpgradeBlocked
          ? "Close other Objectify tabs so this browser can update the project library."
          : "Check that browser storage is enabled for this site. Your saved projects haven’t been replaced."}
      </p>
      <button onClick={() => location.reload()}>Try again</button>
    </div>
  );
}
