import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Bookmark,
  BookmarkPlus,
  Box,
  Clock3,
  Copy,
  Download,
  FileClock,
  History,
  Pencil,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { download, split, uid, type Model, type Obj } from "../model";
import type { Context } from "../main";
import {
  exportSnapshot,
  readSnapshot,
  InvalidSnapshot,
  type Snapshot,
} from "../ooux";
import {
  automaticLimit,
  checkpointMinutes,
  editVersion,
  listVersions,
  openProject,
  projectInfo,
  ProjectConflict,
  restoreSnapshot,
  saveProject,
  saveVersion,
  summarize,
  versionModel,
  type Project,
  type ProjectInfo,
  type ProjectRef,
  type Version,
} from "../projects";
import { SharingError, livePath } from "../multiplayer";
import { Dialog } from "./Workspace";
import { Preview } from "./ProjectLibrary";
import s from "./Snapshots.module.scss";

export type SnapshotView = "history" | "save" | { file: File };
const date = (time: number | string) =>
  new Date(time).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
function message(e: unknown) {
  if (e instanceof SharingError) return e.message;
  if (e instanceof InvalidSnapshot) return e.message;
  if (e instanceof ProjectConflict)
    return "This project or version changed in another tab. Close the preview and open the project again.";
  if (e instanceof DOMException && e.name === "QuotaExceededError")
    return "Not enough browser storage. Export a backup, free some space and try again.";
  return "Couldn’t finish that change. Check your browser storage and try again.";
}

function ObjectPreview({
  model,
  object,
  back,
}: {
  model: Model;
  object: Obj;
  back: () => void;
}) {
  const names = new Map(model.objects.map((o) => [o.id, o.name]));
  const links = model.links.filter(
    (l) => l.source === object.id || l.target === object.id,
  );
  const details = [
    ["Attributes", object.fields?.map((f) => f.name).join(", ")],
    ["Actions", split(object.actions).join(", ")],
    ["Views", split(object.views).join(", ")],
    ["Related objects", object.localObjects?.map((o) => o.name).join(", ")],
    [
      "Relationships",
      links
        .map((l) =>
          [names.get(l.source), l.label || "→", names.get(l.target)].join(" "),
        )
        .join("\n"),
    ],
    ["Notes", object.notes],
  ];
  return (
    <section aria-label="Object preview" className={s.objectPreview}>
      <button onClick={back}>
        <ArrowLeft />
        Back to map
      </button>
      <h3>{object.name || "Untitled"}</h3>
      {object.definition && <p>{object.definition}</p>}
      <dl>
        {details.map(
          ([name, value]) =>
            value && (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ),
        )}
      </dl>
    </section>
  );
}

function Summary({ model }: { model: Model }) {
  const [id, inspect] = useState("");
  const object = model.objects.find((o) => o.id === id);
  const counts = [
    [model.objects.length, "object"],
    [model.links.length, "relationship"],
    [model.sections.length, "section"],
    [model.tables?.agents.length ?? 0, "agent"],
  ] as const;
  return (
    <div className={s.summary}>
      <div className={s.map}>
        {object ? (
          <ObjectPreview
            key={object.id}
            model={model}
            object={object}
            back={() => inspect("")}
          />
        ) : (
          <Preview info={summarize({ id: "", revision: 0 }, model)} />
        )}
      </div>
      <h2>{model.title}</h2>
      <div className={s.stats}>
        {counts.map(([n, word]) => (
          <span key={word}>
            {n} {word}
            {n === 1 ? "" : "s"}
          </span>
        ))}
      </div>
      {!!model.objects.length && (
        <div className={s.objects}>
          {model.objects.map((o) => (
            <button
              key={o.id}
              aria-pressed={o.id === id}
              onClick={() => inspect(o.id === id ? "" : o.id)}
            >
              <Box />
              {o.name || "Untitled"}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function useTask() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, setError, run };
}

function VersionEditor({
  entry,
  close,
  submit,
}: {
  entry?: Version;
  close: () => void;
  submit: (name: string, note: string) => Promise<void>;
}) {
  const [name, setName] = useState(
    entry?.kind === "automatic" ? "" : (entry?.name ?? ""),
  );
  const [note, setNote] = useState(entry?.note ?? "");
  const { busy, error, run } = useTask();
  return (
    <Dialog
      title={entry ? "Edit version" : "Save version"}
      className={s.form}
      close={() => {
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) run(() => submit(name.trim(), note.trim()));
        }}
      >
        <label>
          Version name
          <input
            value={name}
            required
            maxLength={140}
            placeholder="Before design review"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Description (optional)
          <textarea
            value={note}
            rows={3}
            maxLength={2000}
            placeholder="What changed?"
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <small>
          Named versions stay in the project’s history until removed.
        </small>
        {error && <span role="alert">{error}</span>}
        <footer>
          <button type="button" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button className={s.primary} disabled={busy || !name.trim()}>
            {entry ? "Save changes" : "Save version"}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

function Confirm({
  kind,
  title,
  close,
  confirm,
}: {
  kind: "restore" | "delete";
  title: string;
  close: () => void;
  confirm: () => Promise<void>;
}) {
  const { busy, error, run } = useTask();
  const restore = kind === "restore";
  return (
    <Dialog
      title={restore ? "Restore this version?" : "Delete this version?"}
      className={s.form}
      close={() => {
        if (!busy) close();
      }}
    >
      <p>
        {restore ? (
          <>
            Restore this snapshot in <b>{title}</b>? Your current work will be
            saved as <b>Before restore</b> in version history.
          </>
        ) : (
          <>
            “{title}” will be removed from version history. The current project
            will stay intact. This cannot be undone.
          </>
        )}
      </p>
      {error && <p role="alert">{error}</p>}
      <footer>
        <button data-default-focus disabled={busy} onClick={close}>
          Cancel
        </button>
        <button
          disabled={busy || !!error}
          className={restore ? s.primary : s.remove}
          onClick={() => run(confirm)}
        >
          {restore ? "Restore version" : "Delete version"}
        </button>
      </footer>
    </Dialog>
  );
}

// The preview never changes the active project. Only a committed write or
// deliberate open can switch the editor, including from the welcome screen.
function actions(c: Context) {
  function activate(project: Project) {
    c.closeSnapshots();
    c.closeLibrary();
    c.showGuide(undefined);
    c.openProject(project);
  }
  async function create(model: Model, id?: string) {
    const next = id ? model : { ...model, title: model.title + " copy" };
    const ref = await saveProject({ id: id ?? uid(), revision: 0 }, next);
    activate({ ...ref, model: next });
  }
  async function restore(ref: ProjectRef, model: Model, source?: Version) {
    const active = c.autosave.ref.current;
    if (active.id === ref.id && active.revision !== ref.revision)
      throw new ProjectConflict();
    activate(await restoreSnapshot(ref, model, source));
  }
  return { create, activate, restore };
}
function FilePreview({ c, file }: { c: Context; file: File }) {
  const [data, load] = useState<{
    snapshot: Snapshot;
    existing?: ProjectInfo;
  }>();
  const [confirm, setConfirm] = useState(false);
  const { busy, error, setError, run } = useTask();
  const { create, activate, restore } = actions(c);
  useEffect(() => {
    let mounted = true;
    async function preview() {
      const snapshot = await readSnapshot(file);
      const existing = await projectInfo(snapshot.projectId);
      if (mounted) load({ snapshot, existing });
    }
    preview().catch((e) => {
      if (mounted) setError(message(e));
    });
    return () => {
      mounted = false;
    };
  }, [file]);
  const { existing, snapshot } = data ?? {};
  return (
    <>
      <Dialog
        title="Open .ooux"
        className={s.file}
        close={() => {
          if (!busy) c.closeSnapshots();
        }}
      >
        {snapshot ? (
          <div>
            <div className={s.time}>
              <FileClock /> Exported {date(snapshot.exportedAt)}
            </div>
            <Summary model={snapshot.model} />
            <p>
              {existing?.shared ? (
                "This snapshot belongs to a shared model. Open the live project to continue editing, or start a separate private project."
              ) : existing ? (
                <>
                  This snapshot belongs to <b>{existing.title}</b>, last edited{" "}
                  {date(existing.updatedAt)}. Open the current project or
                  restore the file into it.
                </>
              ) : (
                <>
                  Opening this snapshot adds one project to your library.
                  Changes save in this browser. The file stays unchanged.
                </>
              )}
            </p>
          </div>
        ) : (
          !error && <p role="status">Checking file…</p>
        )}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button disabled={busy} onClick={c.closeSnapshots}>
            {snapshot ? "Cancel" : "Close"}
          </button>
          {snapshot &&
            (existing?.shared ? (
              <>
                <button
                  disabled={busy}
                  onClick={() => run(() => create(snapshot.model))}
                >
                  Save as new project
                </button>
                <button
                  className={s.primary}
                  onClick={() => location.assign(livePath(existing.id))}
                >
                  Open live project
                </button>
              </>
            ) : existing ? (
              <>
                <button
                  disabled={busy}
                  onClick={() => run(() => create(snapshot.model))}
                >
                  Save as new project
                </button>
                <button disabled={busy} onClick={() => setConfirm(true)}>
                  Restore snapshot…
                </button>
                <button
                  className={s.primary}
                  disabled={busy}
                  onClick={() =>
                    run(async () => activate(await openProject(existing.id)))
                  }
                >
                  Open current project
                </button>
              </>
            ) : (
              <button
                disabled={busy}
                className={s.primary}
                onClick={() =>
                  run(() => create(snapshot.model, snapshot.projectId))
                }
              >
                Open project
              </button>
            ))}
        </footer>
      </Dialog>
      {snapshot && existing && confirm && (
        <Confirm
          kind="restore"
          title={existing.title}
          close={() => setConfirm(false)}
          confirm={() => restore(existing, snapshot.model)}
        />
      )}
    </>
  );
}

function Versions({ c }: { c: Context }) {
  const [entries, setEntries] = useState<Version[]>();
  const [selection, select] = useState<Version>();
  const [preview, setPreview] = useState<{ id: string; model: Model }>();
  const [action, setAction] = useState<
    "save" | "edit" | "restore" | "delete"
  >();
  const { busy, error, setError, run } = useTask();
  const { create, restore } = actions(c);
  const ref = c.autosave.ref.current;
  const room = c.room;
  const owner = !room || room.email === c.live.owner;
  const [privateIds, setPrivateIds] = useState(new Set<string>());
  const prior = !!selection && privateIds.has(selection.id);
  const [base, setBase] = useState(0);
  async function entriesFor() {
    if (!room) return listVersions(ref.id);
    const shared = await room.versions();
    const local =
      (await projectInfo(ref.id))?.sharedBy === room.email
        ? await listVersions(ref.id)
        : [];
    setPrivateIds(new Set(local.map((item) => item.id)));
    return [...shared, ...local];
  }
  const model = selection
    ? preview?.id === selection.id
      ? preview.model
      : undefined
    : c.m;
  useEffect(() => {
    let live = true;
    entriesFor()
      .then((rows) => {
        if (live) setEntries(rows);
      })
      .catch((e) => {
        if (live) setError(message(e));
      });
    return () => {
      live = false;
    };
  }, [ref.id, c.live.history]);
  useEffect(() => {
    let live = true;
    setPreview(undefined);
    if (selection)
      (room && !prior ? room.version(selection) : versionModel(selection))
        .then((model) => {
          if (live) setPreview({ id: selection.id, model });
        })
        .catch((e) => {
          if (live) setError(message(e));
        });
    return () => {
      live = false;
    };
  }, [selection]);
  async function refresh(id?: string) {
    const rows = await entriesFor();
    setAction(undefined);
    setEntries(rows);
    select(rows.find((row) => row.id === id));
    setError("");
  }
  const closeAction = () => setAction(undefined);
  return (
    <>
      <Dialog
        title="Version history"
        className={s.history}
        close={() => {
          if (!busy) c.closeSnapshots();
        }}
      >
        <div className={s.layout}>
          <div className={s.detail}>
            {model ? (
              <Summary key={selection?.id ?? "current"} model={model} />
            ) : (
              !error && <p role="status">Loading preview…</p>
            )}
            {selection && (
              <div className={s.note}>
                <div>
                  <strong>{selection.name}</strong>
                  {(owner || prior) && (
                    <>
                      <button
                        aria-label="Edit version"
                        title="Edit version"
                        onClick={() => setAction("edit")}
                      >
                        <Pencil />
                      </button>
                      <button
                        aria-label="Delete version"
                        title="Delete version"
                        onClick={() => setAction("delete")}
                      >
                        <Trash2 />
                      </button>
                    </>
                  )}
                </div>
                {selection.note && <p>{selection.note}</p>}
              </div>
            )}
            {error && <p role="alert">{error}</p>}
            {model && (
              <footer>
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () =>
                      exportSnapshot(ref.id, model, selection?.name),
                    )
                  }
                >
                  <Download />
                  Export .ooux
                </button>
                <button disabled={busy} onClick={() => download(model)}>
                  <Download />
                  Export CSV
                </button>
                {selection && (
                  <>
                    <button
                      disabled={busy}
                      onClick={() => run(() => create(model))}
                    >
                      <Copy />
                      Save as new project
                    </button>
                    {owner && !prior && (
                      <button
                        disabled={busy}
                        className={s.primary}
                        onClick={() => {
                          setBase(room?.revision ?? 0);
                          setAction("restore");
                        }}
                      >
                        <RotateCcw />
                        Restore…
                      </button>
                    )}
                  </>
                )}
              </footer>
            )}
          </div>
          <div className={s.timeline}>
            <button className={s.primary} onClick={() => setAction("save")}>
              <BookmarkPlus />
              Save version
            </button>
            <div className={s.list}>
              <button
                aria-pressed={!selection}
                onClick={() => {
                  select(undefined);
                  setError("");
                }}
              >
                <History />
                <span>
                  Current version<small>{c.status}</small>
                </span>
              </button>
              {entries?.map((entry) => {
                const Icon =
                  entry.kind === "automatic"
                    ? Clock3
                    : entry.kind === "restore"
                      ? RotateCcw
                      : Bookmark;
                return (
                  <button
                    key={entry.id}
                    aria-pressed={entry.id === selection?.id}
                    onClick={() => {
                      select(entry);
                      setError("");
                    }}
                  >
                    <Icon />
                    <span>
                      {entry.name}
                      <small>
                        {privateIds.has(entry.id) && "Private · "}
                        {date(entry.createdAt)}
                      </small>
                    </span>
                  </button>
                );
              })}
            </div>
            <small>
              As you edit, Objectify keeps up to {automaticLimit} automatic
              versions, {checkpointMinutes} minutes apart. Name one to keep it.
            </small>
          </div>
        </div>
      </Dialog>
      {(action === "save" || action === "edit") && (
        <VersionEditor
          entry={action === "edit" ? selection : undefined}
          close={closeAction}
          submit={async (name, note) => {
            if (action === "edit" && selection) {
              await (room && !prior
                ? room.edit(selection, { name, note })
                : editVersion(selection, { name, note }));
              await refresh(selection.id);
            } else {
              const entry = await (room
                ? room.save(name, note)
                : saveVersion(ref, c.m, name, note));
              await refresh(entry.id);
            }
          }}
        />
      )}
      {selection && action === "delete" && (
        <Confirm
          kind="delete"
          title={selection.name}
          close={closeAction}
          confirm={async () => {
            await (room && !prior
              ? room.edit(selection)
              : editVersion(selection));
            await refresh();
          }}
        />
      )}
      {selection && model && action === "restore" && (
        <Confirm
          kind="restore"
          title={c.m.title}
          close={closeAction}
          confirm={async () => {
            if (room) {
              await room.restore(selection, base);
              c.closeSnapshots();
            } else await restore(ref, model, selection);
          }}
        />
      )}
    </>
  );
}

export function SnapshotDialogs({
  c,
  view,
}: {
  c: Context;
  view: SnapshotView;
}) {
  if (view === "history") return <Versions c={c} />;
  if (view === "save")
    return (
      <VersionEditor
        close={c.closeSnapshots}
        submit={async (name, note) => {
          if (c.room) await c.room.save(name, note);
          else await saveVersion(c.autosave.ref.current, c.m, name, note);
          c.closeSnapshots();
          c.notify("Version saved");
        }}
      />
    );
  return <FilePreview c={c} file={view.file} />;
}
