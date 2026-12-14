import { colors, initialize, uid, type Model } from "./model";
import { normalize } from "./modeling";

export type ProjectRef = { id: string; revision: number };
export type Project = ProjectRef & { model: Model; recovering?: boolean };
export class ProjectConflict extends Error {}
export class UpgradeBlocked extends Error {}

// Keep the library cheap to read even when the models contain large images.
function summarize(ref: ProjectRef, model: Model) {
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
    count: model.objects.length,
    nodes,
    edges,
    frames,
  };
}
export type ProjectInfo = ReturnType<typeof summarize>;

let database: Promise<IDBDatabase> | undefined;
function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("objectify", 2);
    request.onupgradeneeded = (event) => {
      const db = request.result;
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
  ) => Promise<T>,
) {
  const db = await (database ??= openDatabase());
  const tx = db.transaction(["projects", "models", "settings"], mode);
  return new Promise<T>((resolve, reject) => {
    const pending = run(
      tx.objectStore("projects"),
      tx.objectStore("models"),
      tx.objectStore("settings"),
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
    (await result(projects.getAll())).sort(recentFirst),
  );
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
  if (!info) throw new ProjectConflict();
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
    const id =
      tab && (await result(projects.getKey(tab)))
        ? tab
        : await result(settings.get("active"));
    if (!id) return undefined;
    const project = await read(projects, models, id);
    remember(id);
    return project;
  });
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
  if ((info?.revision ?? 0) !== ref.revision) throw new ProjectConflict();
}

export async function saveProject(ref: ProjectRef, model: Model) {
  const next = { id: ref.id, revision: ref.revision + 1 };
  await transaction("readwrite", async (projects, models, settings) => {
    if (!ref.revision) {
      projects.add(summarize(next, model));
      models.add(model, ref.id);
      settings.put(ref.id, "active");
      return;
    }
    await checkRevision(projects, ref);
    projects.put(summarize(next, model));
    models.put(model, ref.id);
  });
  if (!ref.revision) remember(ref.id);
  return next;
}

export function editProject(
  ref: ProjectRef,
  title: string,
  duplicate: boolean,
) {
  return transaction("readwrite", async (projects, models) => {
    await checkRevision(projects, ref);
    const model: Model = await result(models.get(ref.id));
    model.title = title;
    const next = duplicate
      ? { id: uid(), revision: 1 }
      : { id: ref.id, revision: ref.revision + 1 };
    projects.put(summarize(next, model));
    models.put(model, next.id);
  });
}

export async function deleteProject(ref: ProjectRef) {
  await transaction("readwrite", async (projects, models, settings) => {
    await checkRevision(projects, ref);
    projects.delete(ref.id);
    models.delete(ref.id);
    if ((await result(settings.get("active"))) === ref.id) {
      const next = (await result(projects.getAll())).sort(recentFirst)[0];
      if (next) settings.put(next.id, "active");
      else settings.delete("active");
    }
  });
  try {
    localStorage.removeItem("objectify.viewport." + ref.id);
  } catch {
    /* Optional. */
  }
}
