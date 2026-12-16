import { colors, initialize, uid, type Model } from "./model";
import { normalize } from "./modeling";

export type ProjectRef = { id: string; revision: number };
export type Project = ProjectRef & { model: Model; recovering?: boolean };
export class ProjectConflict extends Error {}
export class UpgradeBlocked extends Error {}

// Keep the library cheap to read even when the models contain large images.
export function summarize(ref: ProjectRef, model: Model, checkpointAt = 0) {
  const palette = new Map(
    model.tables?.sections?.map((s) => [s.name, s.color]),
  );
  const frames = (model.frames ?? [])
    .slice(0, 24)
    .map(({ name, x, y, width, height }) => ({
      x,
      y,
      width,
      height,
      color: palette.get(name) || colors[5],
    }));
  const sample = model.objects.slice(0, 80);
  const nodes = sample.map((o) => ({
    x: o.x,
    y: o.y,
    name: o.name.slice(0, 24),
    color: o.color || palette.get(o.section) || colors[5],
  }));
  const indices = new Map(sample.map((o, i) => [o.id, i]));
  const edges: [number, number][] = [];
  for (const link of model.links) {
    const from = indices.get(link.source),
      to = indices.get(link.target);
    if (from !== undefined && to !== undefined) edges.push([from, to]);
    if (edges.length >= 120) break;
  }
  return {
    id: ref.id,
    revision: ref.revision,
    title: model.title,
    updatedAt: Date.now(),
    checkpointAt,
    count: model.objects.length,
    nodes,
    edges,
    frames,
  };
}
export type ProjectInfo = ReturnType<typeof summarize> & {
  shared?: boolean;
  sharedBy?: string;
  returning?: { from: string; email: string };
};

export type Version = {
  id: string;
  projectId: string;
  revision: number;
  createdAt: number;
  kind: "named" | "automatic" | "restore";
  name: string;
  note: string;
};
export const automaticLimit = 10;
export const checkpointMinutes = 30;

let database: Promise<IDBDatabase> | undefined;
function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("objectify", 3);
    request.onupgradeneeded = (event) => {
      const db = request.result;
      // Keep large version bodies out of both lists. A v2 library already
      // has projects, models and settings. Its contents need no rewriting.
      db.createObjectStore("versions", { keyPath: "id" }).createIndex(
        "byProject",
        "projectId",
      );
      db.createObjectStore("versionModels");
      if (event.oldVersion >= 2) return;
      const projects = db.createObjectStore("projects", { keyPath: "id" });
      const settings = db.createObjectStore("settings");
      if (!event.oldVersion) {
        db.createObjectStore("models");
        return;
      }
      // All of these writes, including removal of the former key, commit together.
      const models = request.transaction!.objectStore("models");
      const legacy = models.get("active");
      legacy.onsuccess = () => {
        if (!legacy.result) return;
        const ref = { id: uid(), revision: 1 };
        projects.add(summarize(ref, legacy.result));
        models.add(legacy.result, ref.id);
        settings.put(ref.id, "active");
        models.delete("active");
      };
    };
    request.onblocked = () => reject(new UpgradeBlocked());
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Only await IndexedDB requests inside a transaction. A successful request
// alone doesn't guarantee that its transaction committed (e.g. quota errors).
async function transaction<T>(
  mode: IDBTransactionMode,
  run: (
    projects: IDBObjectStore,
    models: IDBObjectStore,
    settings: IDBObjectStore,
    versions: IDBObjectStore,
    bodies: IDBObjectStore,
  ) => Promise<T>,
  options?: IDBTransactionOptions,
) {
  const db = await (database ??= openDatabase());
  const tx = db.transaction(
    ["projects", "models", "settings", "versions", "versionModels"],
    mode,
    options,
  );
  return new Promise<T>((resolve, reject) => {
    const pending = run(
      tx.objectStore("projects"),
      tx.objectStore("models"),
      tx.objectStore("settings"),
      tx.objectStore("versions"),
      tx.objectStore("versionModels"),
    );
    pending
      .then(() => {
        // Dispatch the commit as soon as all writes are queued. A reload can
        // otherwise abort the transaction while success events are in flight.
        if (mode === "readwrite") tx.commit?.();
      })
      .catch((error) => {
        reject(error);
        try {
          tx.abort();
        } catch {
          /* Already aborted by IndexedDB. */
        }
      });
    tx.oncomplete = () => resolve(pending);
    tx.onabort = () => reject(tx.error);
  });
}

const recentFirst = (a: ProjectInfo, b: ProjectInfo) =>
  b.updatedAt - a.updatedAt;
export function listProjects(): Promise<ProjectInfo[]> {
  return transaction("readonly", async (projects) =>
    (await result<ProjectInfo[]>(projects.getAll()))
      .filter((p) => !p.shared)
      .sort(recentFirst),
  );
}

export function projectInfo(id: string): Promise<ProjectInfo | undefined> {
  return transaction("readonly", async (projects) => result(projects.get(id)));
}

export function prepare(model: Model) {
  return normalize(initialize(model));
}

// A reload should stay on this tab's project even if a second tab opened another one.
const tabKey = "objectify.project";
const pendingKey = "objectify.pending";
function remember(id: string) {
  try {
    sessionStorage.setItem(tabKey, id);
  } catch {
    /* Use the last opened project. */
  }
}

// A cached shell can reload before IndexedDB finishes its revision read.
// Keep just the interrupted edit in this tab until the next boot. It must
// pass the usual revision check, even if another tab edited or deleted it.
export function checkpoint(ref: ProjectRef, model: Model) {
  try {
    sessionStorage.setItem(pendingKey, JSON.stringify({ ...ref, model }));
  } catch {
    // The unload warning still protects larger models and restricted storage.
  }
}

export async function restoreTab(): Promise<Project | undefined> {
  let pending: Project | undefined;
  try {
    const text = sessionStorage.getItem(pendingKey);
    if (text) pending = JSON.parse(text);
  } catch {
    /* Optional tab storage. */
  }
  if (!pending) return resumeProject();
  const { id, revision, model } = pending;
  const stored = await transaction("readonly", async (_, models) =>
    result(models.get(id)),
  );
  const committed = JSON.stringify(stored) === JSON.stringify(model);
  if (committed) remember(id);
  const restored = committed
    ? await resumeProject()
    : { id, revision, model: prepare(model), recovering: true };
  sessionStorage.removeItem(pendingKey);
  return restored;
}

async function read(
  projects: IDBObjectStore,
  models: IDBObjectStore,
  id: string,
): Promise<Project> {
  const info: ProjectInfo | undefined = await result(projects.get(id));
  if (!info || info.shared) throw new ProjectConflict();
  const model: Model = await result(models.get(id));
  return { id, revision: info.revision, model: prepare(model) };
}

export function resumeProject() {
  return transaction("readonly", async (projects, models, settings) => {
    let tab: string | null = null;
    try {
      tab = sessionStorage.getItem(tabKey);
    } catch {
      /* Optional. */
    }
    const current = tab
      ? await result<ProjectInfo | undefined>(projects.get(tab))
      : undefined;
    let id =
      current && !current.shared ? tab : await result(settings.get("active"));
    if (
      !id ||
      (await result<ProjectInfo | undefined>(projects.get(id)))?.shared
    )
      id = (await result<ProjectInfo[]>(projects.getAll()))
        .filter((p) => !p.shared)
        .sort(recentFirst)[0]?.id;
    if (!id) return undefined;
    const project = await read(projects, models, id);
    remember(id);
    return project;
  });
}

// A shared entry is a marker, never a second editable model. Keep private
// checkpoints local. Older tabs fail their next revision check.
export function rememberShared(
  id: string,
  source?: { ref: ProjectRef; email: string },
) {
  return transaction("readwrite", async (projects, models, settings) => {
    const prior: ProjectInfo | undefined = await result(projects.get(id));
    if (prior?.shared || (!source && prior)) return;
    if (source) await checkRevision(projects, source.ref);
    projects.put({
      id,
      shared: true,
      sharedBy: source?.email,
      revision: (prior?.revision ?? 0) + 1,
      updatedAt: Date.now(),
    });
    models.delete(id);
    if ((await result(settings.get("active"))) === id)
      settings.delete("active");
  });
}

// Keep the destination hidden and read-only until the server confirms
// that the old URL is retired. A failed write here never ends sharing.
export type LocalMove = { from: string; email: string; to: string };
export function stageLocal(
  move: LocalMove,
  model: Model,
  history: { entry: Version; model: Model }[],
) {
  const { from, email, to } = move;
  return transaction(
    "readwrite",
    async (projects, models, _settings, versions, bodies) => {
      projects.add({
        ...summarize({ id: to, revision: 1 }, model, Date.now()),
        shared: true,
        returning: { from, email },
      });
      models.add(model, to);
      for (const { entry, model: snapshot } of history) {
        // Never overwrite a prior local version, even across two attempts.
        const id = uid();
        versions.add({ ...entry, id, projectId: to });
        bodies.add(snapshot, id);
      }
    },
    { durability: "strict" },
  );
}

export function pendingMoves(
  email: string,
  from?: string,
): Promise<LocalMove[]> {
  return transaction("readonly", async (projects) =>
    (await result<ProjectInfo[]>(projects.getAll())).flatMap((p) =>
      p.returning?.email === email && (!from || p.returning.from === from)
        ? [{ ...p.returning, to: p.id }]
        : [],
    ),
  );
}

// Only send IDs that have already been shared by this account. Private
// models and the IDs of unpublished moves never go into library requests.
export function sharedIds(email: string) {
  return transaction("readonly", async (projects) => {
    const ids = new Set<string>();
    for (const p of await result<ProjectInfo[]>(projects.getAll())) {
      if (!p.shared) continue;
      if (p.returning?.email === email) ids.add(p.returning.from);
      else if (p.sharedBy === email) ids.add(p.id);
    }
    return [...ids];
  });
}

export async function forgetDeleted(ids: string[]) {
  if (!ids.length) return;
  const deleted = new Set(ids);
  await transaction(
    "readwrite",
    async (projects, models, settings, versions, bodies) => {
      const active = await result(settings.get("active"));
      for (const p of await result<ProjectInfo[]>(projects.getAll())) {
        if (!p.shared || !deleted.has(p.returning?.from ?? p.id)) continue;
        await eraseProject(p.id, projects, models, versions, bodies);
        if (active === p.id) settings.delete("active");
      }
    },
  );
  for (const id of ids) {
    try {
      localStorage.removeItem("objectify.viewport." + id);
      if (sessionStorage.getItem(tabKey) === id)
        sessionStorage.removeItem(tabKey);
      for (const key of Object.keys(sessionStorage))
        if (key.startsWith("objectify.waiting." + id + "."))
          sessionStorage.removeItem(key);
      if (JSON.parse(sessionStorage.getItem(pendingKey) ?? "null")?.id === id)
        sessionStorage.removeItem(pendingKey);
    } catch {
      /* Optional storage. */
    }
  }
}

async function eraseProject(
  id: string,
  projects: IDBObjectStore,
  models: IDBObjectStore,
  versions: IDBObjectStore,
  bodies: IDBObjectStore,
) {
  for (const v of await versionsFor(versions, id)) {
    versions.delete(v.id);
    bodies.delete(v.id);
  }
  projects.delete(id);
  models.delete(id);
}

export async function finishMove(
  { from, email, to }: LocalMove,
  moved: boolean,
  activate: boolean,
) {
  await transaction(
    "readwrite",
    async (projects, models, settings, versions, bodies) => {
      const target: ProjectInfo | undefined = await result(projects.get(to));
      if (!target?.returning) {
        if (moved && !target) throw new ProjectConflict();
        return;
      }
      if (target.returning.from !== from || target.returning.email !== email)
        throw new ProjectConflict();
      if (!moved) {
        await eraseProject(to, projects, models, versions, bodies);
        return;
      }
      const prior: ProjectInfo | undefined = await result(projects.get(from));
      if (prior?.shared && prior.sharedBy === email) {
        for (const version of await versionsFor(versions, from))
          versions.put({ ...version, projectId: to });
        projects.delete(from);
      }
      delete target.returning;
      delete target.shared;
      projects.put(target);
      if (activate) settings.put(to, "active");
    },
  );
  if (moved && activate) remember(to);
}

export async function openProject(id: string) {
  const project = await transaction(
    "readwrite",
    async (projects, models, settings) => {
      const value = await read(projects, models, id);
      settings.put(id, "active");
      return value;
    },
  );
  remember(id);
  return project;
}

export function exportModel(id: string) {
  return transaction(
    "readonly",
    async (projects, models) => (await read(projects, models, id)).model,
  );
}

async function checkRevision(projects: IDBObjectStore, ref: ProjectRef) {
  const info: ProjectInfo | undefined = await result(projects.get(ref.id));
  if (info?.shared || (info?.revision ?? 0) !== ref.revision)
    throw new ProjectConflict();
  return info;
}

async function versionsFor(store: IDBObjectStore, projectId: string) {
  const rows: Version[] = await result(
    store.index("byProject").getAll(projectId),
  );
  return rows.sort(
    (a, b) => b.createdAt - a.createdAt || b.revision - a.revision,
  );
}

export function listVersions(projectId: string) {
  return transaction("readonly", async (_p, _m, _s, versions) =>
    versionsFor(versions, projectId),
  );
}

function addVersion(
  versions: IDBObjectStore,
  bodies: IDBObjectStore,
  ref: ProjectRef,
  model: Model,
  kind: Version["kind"],
  name: string,
  note = "",
  createdAt = Date.now(),
) {
  const entry: Version = {
    id: uid(),
    projectId: ref.id,
    revision: ref.revision,
    createdAt,
    kind,
    name,
    note,
  };
  versions.add(entry);
  bodies.add(model, entry.id);
  return entry;
}

export function saveVersion(
  ref: ProjectRef,
  model: Model,
  name: string,
  note: string,
) {
  return transaction(
    "readwrite",
    async (projects, _m, _s, versions, bodies) => {
      const info = await checkRevision(projects, ref);
      if (!info) throw new ProjectConflict();
      const saved = addVersion(
        versions,
        bodies,
        ref,
        model,
        "named",
        name,
        note,
      );
      projects.put({ ...info, checkpointAt: saved.createdAt });
      return saved;
    },
  );
}

async function checkVersion(versions: IDBObjectStore, entry: Version) {
  const saved: Version | undefined = await result(versions.get(entry.id));
  if (
    !saved ||
    saved.projectId !== entry.projectId ||
    saved.name !== entry.name ||
    saved.note !== entry.note ||
    saved.kind !== entry.kind
  )
    throw new ProjectConflict();
}

export function versionModel(entry: Version) {
  return transaction("readonly", async (_p, _m, _s, versions, bodies) => {
    await checkVersion(versions, entry);
    return prepare(await result(bodies.get(entry.id)));
  });
}

export function editVersion(
  entry: Version,
  details?: Pick<Version, "name" | "note">,
) {
  return transaction("readwrite", async (_p, _m, _s, versions, bodies) => {
    await checkVersion(versions, entry);
    if (details) versions.put({ ...entry, ...details, kind: "named" });
    else {
      versions.delete(entry.id);
      bodies.delete(entry.id);
    }
  });
}

async function writeProject(ref: ProjectRef, model: Model, automatic: boolean) {
  const next = { id: ref.id, revision: ref.revision + 1 };
  let savingSnapshot = false;
  await transaction(
    "readwrite",
    async (projects, models, settings, versions, bodies) => {
      if (!ref.revision) {
        await checkRevision(projects, ref);
        projects.add(summarize(next, model));
        models.add(model, ref.id);
        settings.put(ref.id, "active");
        return;
      }
      const info = (await checkRevision(projects, ref))!;
      let checkpointAt = info.checkpointAt ?? 0;
      // Preserve the state before the first edit in a new interval. No timer
      // runs on idle tabs and no full model is read on ordinary autosaves.
      if (
        automatic &&
        Date.now() - checkpointAt >= checkpointMinutes * 60_000
      ) {
        const previous = await result(models.get(ref.id));
        const old = (await versionsFor(versions, ref.id)).filter(
          (v) => v.kind === "automatic",
        );
        for (const v of old.slice(automaticLimit - 1)) {
          versions.delete(v.id);
          bodies.delete(v.id);
        }
        savingSnapshot = true;
        addVersion(
          versions,
          bodies,
          ref,
          previous,
          "automatic",
          "Autosave",
          "",
          info.updatedAt,
        );
        checkpointAt = Date.now();
      }
      models.put(model, ref.id);
      projects.put(summarize(next, model, checkpointAt));
    },
  ).catch(async (error) => {
    // A large automatic snapshot must never crowd out the actual edit.
    if (
      savingSnapshot &&
      error instanceof DOMException &&
      error.name === "QuotaExceededError"
    ) {
      await writeProject(ref, model, false);
      return;
    }
    throw error;
  });
  if (!ref.revision) remember(ref.id);
  return next;
}

export function saveProject(ref: ProjectRef, model: Model) {
  return writeProject(ref, model, true);
}

// A restore only advances the current project. Its safety copy and the new
// revision commit together, including when IndexedDB runs out of space.
export async function restoreSnapshot(
  ref: ProjectRef,
  model: Model,
  source?: Version,
) {
  const next = { id: ref.id, revision: ref.revision + 1 };
  await transaction(
    "readwrite",
    async (projects, models, settings, versions, bodies) => {
      const info = await checkRevision(projects, ref);
      if (!info) throw new ProjectConflict();
      if (source) {
        if (source.projectId !== ref.id) throw new ProjectConflict();
        await checkVersion(versions, source);
      }
      const previous = await result(models.get(ref.id));
      addVersion(
        versions,
        bodies,
        ref,
        previous,
        "restore",
        "Before restore",
        info.title,
      );
      models.put(model, ref.id);
      projects.put(summarize(next, model, Date.now()));
      settings.put(ref.id, "active");
    },
  );
  remember(ref.id);
  return { ...next, model };
}

export function editProject(
  ref: ProjectRef,
  title: string,
  duplicate: boolean,
) {
  return transaction("readwrite", async (projects, models) => {
    const info = await checkRevision(projects, ref);
    const model: Model = await result(models.get(ref.id));
    model.title = title;
    const next = duplicate
      ? { id: uid(), revision: 1 }
      : { id: ref.id, revision: ref.revision + 1 };
    projects.put(summarize(next, model, duplicate ? 0 : info?.checkpointAt));
    models.put(model, next.id);
  });
}

export async function deleteProject(ref: ProjectRef) {
  await transaction(
    "readwrite",
    async (projects, models, settings, versions, bodies) => {
      await checkRevision(projects, ref);
      await eraseProject(ref.id, projects, models, versions, bodies);
      if ((await result(settings.get("active"))) === ref.id) {
        const next = (await result<ProjectInfo[]>(projects.getAll()))
          .filter((p) => !p.shared)
          .sort(recentFirst)[0];
        if (next) settings.put(next.id, "active");
        else settings.delete("active");
      }
    },
  );
  try {
    localStorage.removeItem("objectify.viewport." + ref.id);
  } catch {
    /* Optional. */
  }
}
