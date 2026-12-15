import { chromium, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { exploreSample, readActiveModel } from "./sample.mjs";

const url = process.env.OBJECTIFY_URL ?? "http://localhost:5173";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
const errors = [];
async function session() {
  const context = await browser.newContext();
  context.setDefaultTimeout(7000);
  context.on("page", (page) =>
    page.on("pageerror", (error) => errors.push(error.message)),
  );
  const page = await context.newPage();
  await page.goto(url);
  return page;
}
const dialog = (page, name) => page.getByRole("dialog", { name, exact: true });
const button = (page, name) => page.getByRole("button", { name, exact: true });
const click = (page, name) => button(page, name).click();
const current = (page) =>
  page.evaluate(() => sessionStorage.getItem("objectify.project"));
const saved = (page) =>
  page.getByText("Saved locally", { exact: true }).waitFor();
const rename = async (page, from, name) => {
  await click(page, from);
  await click(page, "Rename model");
  await page.getByLabel("Model name").fill(name);
  await click(page, "Save");
  await saved(page);
};
async function upload(page, body) {
  const event = page.waitForEvent("filechooser");
  await click(page, "Open .ooux");
  const picker = await event;
  await picker.setFiles({
    name: "review.ooux",
    mimeType: "application/json",
    buffer: Buffer.from(body),
  });
  return dialog(page, "Open .ooux");
}
async function exportFile(page) {
  const event = page.waitForEvent("download");
  await click(page, "Export .ooux");
  const download = await event;
  expect(download.suggestedFilename()).toMatch(/\.ooux$/);
  return JSON.parse(await readFile(await download.path(), "utf8"));
}
async function counts(page) {
  return page.evaluate(async () => {
    const result = (r) =>
      new Promise((resolve, reject) => {
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
    const db = await result(indexedDB.open("objectify"));
    const names = ["projects", "versions", "versionModels"];
    const tx = db.transaction(names);
    try {
      return await Promise.all(
        names.map((name) => result(tx.objectStore(name).count())),
      );
    } finally {
      db.close();
    }
  });
}

// Start from a v2 library so the first visit exercises the real upgrade.
async function migration(browser, source) {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  p.setDefaultTimeout(6000);
  p.on("pageerror", (e) => errors.push(e.message));
  const home = new URL(url).href;
  await p.route(home, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Previous release</title>",
    }),
  );
  await p.goto(home);
  const model = structuredClone(source.model);
  const object = model.objects[0],
    t = model.tables;
  object.image =
    "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
  object.fields.push({
    id: "attr",
    name: "Payment",
    children: [
      {
        id: "child",
        name: "Billing",
        children: [
          { id: "leaf", name: "Type", allowedValues: ["Monthly", "Annual"] },
        ],
      },
    ],
  });
  object.localObjects = [
    { id: "local", name: "Billing contact", definition: "Primary contact" },
  ];
  model.objects[1].localObjects = structuredClone(object.localObjects);
  t.actions[0].actionOverrides = { roles: { [t.roles[0].id]: true } };
  t.views[0].image = object.image;
  t.columns.push({
    id: "custom",
    tab: "Objects",
    name: "Review",
    values: { [object.id]: "Ready" },
  });
  t.agents.push({
    id: "agent",
    name: "Reviewer",
    stage: "Ready",
    purpose: "Check work",
    scope: { kind: "object", object: object.id },
    triggers: [
      {
        kind: "observe",
        id: "trigger",
        detail: "",
        object: object.id,
        event: "Updated",
      },
    ],
    instructions: "Review updates",
    guardrails: "Ask before editing",
    users: "roles",
    callers: [t.roles[0].id],
    agentCallers: "none",
    invokers: [],
    approver: t.roles[0].id,
    limitToModel: true,
    role: t.roles[0].id,
    actingFor: "agent",
    person: "",
    personRole: "",
    parent: "",
    contacts: [],
    access: [
      {
        object: object.id,
        scope: "",
        attributes: [],
        actions: { [t.actions[0].id]: "approval" },
        views: [t.views[0].id],
      },
    ],
  });
  await p.evaluate(
    ({ model, id }) =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open("objectify", 2);
        req.onupgradeneeded = () => {
          const db = req.result;
          db.createObjectStore("settings").put(id, "active");
          db.createObjectStore("models").put(model, id);
          db.createObjectStore("projects", { keyPath: "id" }).add({
            id,
            title: model.title,
            revision: 7,
            updatedAt: Date.now(),
            frames: [],
            nodes: [],
            edges: [],
            count: model.objects.length,
          });
        };
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          req.result.close();
          resolve();
        };
      }),
    { model, id: source.projectId },
  );
  await p.unroute(home);
  await p.reload();
  await click(p, model.title);
  const file = await exportFile(p);
  expect(file.model).toEqual(model);
  expect(await counts(p)).toEqual([1, 0, 0]);
  expect(await current(p)).toBe(source.projectId);
  const fresh = await session();
  const preview = await upload(fresh, JSON.stringify(file));
  await click(preview, "Open project");
  await expect(preview).not.toBeVisible();
  expect(await readActiveModel(fresh)).toEqual(model);
  await fresh.reload();
  await button(fresh, model.title).waitFor();
  expect(await counts(fresh)).toEqual([1, 0, 0]);
  await fresh.context().close();
  await ctx.close();
  console.log(
    "V2 migration and a complete model with images, nested fields, permissions, custom columns and an agent passed",
  );
}

try {
  const p = await session();
  await exploreSample(p);
  await saved(p);
  const first = await current(p);
  const model = await readActiveModel(p);
  await click(p, "File management");
  const source = await exportFile(p);
  expect(source).toMatchObject({
    format: "ooux",
    version: 1,
    projectId: first,
  });
  expect(source.model).toEqual(JSON.parse(JSON.stringify(model)));
  await migration(browser, source);
  const raw = JSON.stringify(source);
  await click(p, "File management");
  await click(p, "Save version");
  await p.getByLabel("Version name").fill("Review one");
  await p
    .getByLabel("Description (optional)")
    .fill("Original roles and relationships");
  await click(dialog(p, "Save version"), "Save version");
  await rename(p, "File management", "New work");
  await p.reload();
  await click(p, "New work");
  await click(p, "Version history");
  const history = dialog(p, "Version history");
  await history.getByRole("button", { name: /Review one/ }).click();
  await expect(history).toContainText("Original roles and relationships");
  await expect(
    history.getByRole("heading", { name: "File management" }),
  ).toBeVisible();
  await click(history, "Folder");
  await expect(
    history.getByRole("region", { name: "Object preview" }),
  ).toContainText("A container for organizing files");
  await click(history, "Back to map");
  expect((await exportFile(p)).model).toEqual(source.model);
  await click(history, "Restore…");
  await click(p, "Cancel");
  expect((await readActiveModel(p)).title).toBe("New work");
  await click(history, "Restore…");
  await click(p, "Restore version");
  await button(p, "File management").waitFor();
  expect(await current(p)).toBe(first);
  expect(await counts(p)).toEqual([1, 2, 2]);
  await click(p, "File management");
  await click(p, "Version history");
  await history.getByRole("button", { name: /Before restore/ }).click();
  await expect(
    history.getByRole("heading", { name: "New work" }),
  ).toBeVisible();
  await click(history, "Edit version");
  await p.getByLabel("Version name").fill("Keep this");
  await click(p, "Save changes");
  await history.getByRole("button", { name: /Keep this/ }).waitFor();
  await click(history, "Delete version");
  await click(dialog(p, "Delete this version?"), "Delete version");
  await expect(history.getByRole("button", { name: /Keep this/ })).toHaveCount(
    0,
  );
  await click(history, "Close dialog");
  console.log(
    "Named versions, preview, restore, recovery, edit and delete passed",
  );

  const other = await session();
  const guide = other.locator("dialog[open]").first();
  await guide.getByRole("button", { name: "Open .ooux" }).waitFor();
  let preview = await upload(other, raw);
  await expect(preview).toContainText("10 objects");
  expect(await counts(other)).toEqual([0, 0, 0]);
  await click(preview, "Cancel");
  expect(await counts(other)).toEqual([0, 0, 0]);
  // Dragging a file onto the welcome screen also stops at a preview.
  await guide.evaluate((el, raw) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(
      new File([raw], "review.ooux", { type: "application/json" }),
    );
    for (const type of ["dragover", "drop"])
      el.dispatchEvent(
        new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }),
      );
  }, raw);
  await click(preview, "Open project");
  await expect(preview).not.toBeVisible();
  await button(other, "File management").waitFor();
  expect(await current(other)).toBe(first);
  expect(await counts(other)).toEqual([1, 0, 0]);
  expect(await readActiveModel(other)).toEqual(source.model);
  await rename(other, "File management", "In progress");
  expect(await counts(other)).toEqual([1, 1, 1]);
  await click(other, "Projects");
  preview = await upload(other, raw);
  await click(preview, "Open current project");
  await expect(preview).not.toBeVisible();
  await button(other, "In progress").waitFor();
  expect(await counts(other)).toEqual([1, 1, 1]);
  await click(other, "In progress");
  preview = await upload(other, raw);
  await click(preview, "Restore snapshot…");
  await click(other, "Restore version");
  await button(other, "File management").waitFor();
  expect(await counts(other)).toEqual([1, 2, 2]);
  expect(await current(other)).toBe(first);
  await click(other, "File management");
  preview = await upload(other, raw);
  await click(preview, "Save as new project");
  await button(other, "File management copy").waitFor();
  expect(await current(other)).not.toBe(first);
  expect(await counts(other)).toEqual([2, 2, 2]);
  console.log(
    "File transfer, read-only preview, drop, repeated open, restore and fork passed",
  );

  const invalid = structuredClone(source);
  invalid.model.links[0].source = "missing";
  const damaged = structuredClone(source);
  damaged.model.objects[0].fields[0].children = "bad";
  const malformed = structuredClone(source);
  malformed.model.tables.roles[0].grants = [];
  for (const body of [
    "{bad",
    JSON.stringify({ ...source, version: 99 }),
    JSON.stringify(invalid),
    JSON.stringify(damaged),
    JSON.stringify(malformed),
  ]) {
    await click(other, "File management copy");
    preview = await upload(other, body);
    await expect(preview.getByRole("alert")).toBeVisible();
    await click(preview, "Close");
    expect(await counts(other)).toEqual([2, 2, 2]);
    expect((await readActiveModel(other)).title).toBe("File management copy");
  }
  console.log(
    "Malformed files and unsupported versions leave saved data intact",
  );

  // A second tab can commit between the preview and the confirmation.
  const second = await p.context().newPage();
  await second.goto(url);
  await button(second, "File management").waitFor();
  await click(p, "File management");
  await click(p, "Version history");
  await history.getByRole("button", { name: /Review one/ }).click();
  await click(history, "Restore…");
  await rename(second, "File management", "From another tab");
  await click(p, "Restore version");
  await expect(
    dialog(p, "Restore this version?").getByRole("alert"),
  ).toContainText("another tab");
  expect((await readActiveModel(p)).title).toBe("From another tab");
  expect(await counts(p)).toEqual([1, 1, 1]);
  await p.close();

  await click(second, "From another tab");
  await click(second, "Version history");
  const list = dialog(second, "Version history");
  await list.getByRole("button", { name: /Review one/ }).click();
  await click(list, "Restore…");
  await second.evaluate(() => {
    const original = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) {
      if (this.name === "versionModels") {
        IDBObjectStore.prototype.add = original;
        throw new DOMException("Full", "QuotaExceededError");
      }
      return original.apply(this, args);
    };
  });
  await click(second, "Restore version");
  await expect(
    dialog(second, "Restore this version?").getByRole("alert"),
  ).toContainText("storage");
  expect((await readActiveModel(second)).title).toBe("From another tab");
  expect(await counts(second)).toEqual([1, 1, 1]);
  await click(second, "Cancel");
  await click(list, "Close dialog");
  // Advance the clock only inside this test profile. Automatic snapshots roll
  // over without removing a named version or filling the project library.

  let before = "From another tab";
  for (let i = 0; i < 12; i++) {
    await second.evaluate(() => {
      const now = Date.now() + 31 * 60_000;
      Date.now = () => now;
    });
    const after = "Review " + i;
    await rename(second, before, after);
    before = after;
  }
  expect(await counts(second)).toEqual([1, 11, 11]);
  await second.setViewportSize({ width: 375, height: 700 });
  await click(second, before);
  await click(second, "Version history");
  await expect(list.getByRole("button", { name: /Review one/ })).toHaveCount(1);
  await expect(list.getByRole("button", { name: /Autosave/ })).toHaveCount(10);
  expect(await list.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true);
  await click(list, "Close dialog");
  await click(second, before);
  await click(second, "Project library");
  await click(second, "Actions for " + before);
  await click(second, "Delete");
  await click(second, "Delete project");
  await expect(dialog(second, "Projects")).toContainText(
    "No saved projects yet",
  );
  expect(await counts(second)).toEqual([0, 0, 0]);
  expect(errors).toEqual([]);
  console.log(
    "Conflicts, quota rollback, automatic retention, mobile layout and project deletion passed",
  );
} finally {
  await browser.close();
}
