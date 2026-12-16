import { expect } from "@playwright/test";
import { readActiveModel } from "../sample.mjs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export async function checkMove({
  a,
  b,
  origin,
  store,
  owner,
  viewer,
  link,
  click,
}) {
  const id = link.split("/").pop();
  const post = (p, action, data = {}) =>
    p.request.post(origin + "/api/" + action, {
      headers: { Origin: origin },
      data: { id, ...data },
    });
  const table = (p) =>
    p.getByRole("link", { name: "Table", exact: true }).click();
  const name = (p, index) =>
    p.locator("tbody").getByLabel("Name", { exact: true }).nth(index);
  const edit = async (p, index, value) => {
    await name(p, index).fill(value);
    await name(p, index).press("Enter");
  };
  const account = a.getByRole("button", { name: "Account and projects" });
  const confirm = "Stop sharing and make local";
  expect(
    (await post(a, "invite", { email: viewer, role: "editor" })).status(),
  ).toBe(200);
  await b.reload();
  await b.getByRole("button", { name: "Share", exact: true }).waitFor();
  await click(b, "Share");
  await expect(b.getByRole("button", { name: "Make local" })).toHaveCount(0);
  expect((await post(b, "prepare-local", { revision: 1 })).status()).toBe(403);
  expect(
    (
      await post(b, "unshare", {
        as: viewer,
        to: crypto.randomUUID(),
        revision: 1,
      })
    ).status(),
  ).toBe(403);
  await click(b, "Close dialog");
  await a.getByText("2 online").waitFor();
  await click(a, "Make local");
  await click(a, "Cancel");
  await click(a, "Close dialog");
  await Promise.all([table(a), table(b)]);
  await edit(a, 0, "From HTTPS");
  await expect(name(b, 0)).toHaveValue("From HTTPS");
  await edit(b, 1, "From WebSocket");
  await expect(name(a, 1)).toHaveValue("From WebSocket");
  expect(
    (
      await post(a, "save-version", {
        revision: 3,
        details: { name: "While shared", note: "team" },
      })
    ).status(),
  ).toBe(200);
  await click(a, "Share");
  await click(a, "Make local");
  // A full disk must leave collaborators online and the server document intact.
  await a.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) {
      if (this.name === "models") {
        IDBObjectStore.prototype.add = add;
        throw new DOMException("No room", "QuotaExceededError");
      }
      return add.apply(this, args);
    };
  });
  await click(a, confirm);
  await expect(a.getByRole("alert")).toContainText("Sharing is still on");
  expect((await post(b, "access")).status()).toBe(200);
  // A last-second change must win over a stale return-to-local attempt.
  await a.route(
    "**/api/unshare",
    async (route) => {
      await edit(b, 2, "Late edit");
      await expect.poll(async () => (await store.load(id)).revision).toBe(4);
      await route.continue();
    },
    { times: 1 },
  );
  await click(a, confirm);
  await expect(a.getByRole("alert")).toContainText(
    "The model or its versions changed",
  );
  await expect(name(a, 2)).toHaveValue("Late edit");
  // Test the ambiguous case where the transaction commits and the reply is lost.
  await a.route(
    "**/api/unshare",
    async (route) => {
      const result = await route.fetch();
      expect(result.status()).toBe(200);
      await route.abort();
    },
    { times: 1 },
  );
  await click(a, confirm);
  await expect(b.getByRole("alert")).toContainText("Sharing stopped");
  await a.getByText("Saved locally", { exact: true }).waitFor();
  await expect(account).toBeVisible();
  const saved = await readActiveModel(a);
  expect(saved.objects.slice(0, 3).map((o) => o.name)).toEqual([
    "From HTTPS",
    "From WebSocket",
    "Late edit",
  ]);
  expect((await post(a, "access")).status()).toBe(403);
  expect((await post(b, "access")).status()).toBe(403);
  expect((await post(a, "create", { model: saved })).status()).toBe(409);
  expect((await post(b, "library").then((r) => r.json())).items).toEqual([]);
  const row = await store
    .sql("SELECT owner,title,revision,model FROM projects WHERE id=?")
    .get(id);
  expect(row).toEqual({ owner: "", title: "", revision: 0, model: "" });
  for (const table of ["presence", "edits", "members", "versions"]) {
    const key = table === "versions" ? "projectId" : "project";
    expect(
      (
        await store
          .sql("SELECT count(*) AS n FROM " + table + " WHERE " + key + "=?")
          .get(id)
      ).n,
    ).toBe(0);
  }
  await account.click();
  const library = a.getByRole("dialog", { name: "Projects", exact: true });
  await expect(library).toContainText(owner);
  await expect(library.getByRole("article")).toHaveCount(1);
  await click(a, "Close projects");
  const versions = await a.evaluate(async () => {
    const read = (req) =>
      new Promise((resolve) => (req.onsuccess = () => resolve(req.result)));
    const db = await read(indexedDB.open("objectify"));
    const versions = await read(
      db
        .transaction("versions")
        .objectStore("versions")
        .index("byProject")
        .getAll(sessionStorage.getItem("objectify.project")),
    );
    db.close();
    return versions.map((v) => v.name);
  });
  expect(versions).toEqual(
    expect.arrayContaining(["Before sharing", "While shared"]),
  );
  await a.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // The earlier, cached shell predates the online release. A normal reload
  // gets the new editor, while a disconnected reload keeps the local one.
  expect((await a.reload()).headers()["x-test-shell"]).toBe("current");
  await expect(account).toBeVisible();
  await a.context().setOffline(true);
  expect((await a.reload()).headers()["x-test-shell"]).toBe("initial");
  await expect(account).toBeVisible();
  await account.click();
  await expect(library).toContainText(owner);
  await a.context().setOffline(false);
  await expect(library.getByRole("button", { name: "Sign out" })).toBeVisible();
  await click(a, "Close projects");
  await click(a, "Share");
  await click(a, "Start sharing");
  await a.getByLabel("Project link").waitFor();
  expect(a.url()).not.toBe(link);
  expect(await store.member(a.url().split("/").pop(), viewer)).toBeUndefined();
  expect((await post(b, "access")).status()).toBe(403);
  const secondLink = a.url();
  const nextId = secondLink.split("/").pop();
  await a.goto(origin + "/?projects=1");
  const more = (p) => click(p, "Actions for shared File management");
  const access = a.getByRole("dialog", { name: "Manage collaborators" });
  const shot = async (target, name) => {
    if (process.env.OBJECTIFY_SHOTS)
      await target.screenshot({
        path: join(process.env.OBJECTIFY_SHOTS, name + ".png"),
      });
  };
  await more(a);
  await shot(library, "shared-menu");
  await click(a, "Copy link");
  await expect(library).toContainText("Link copied");
  expect(await a.evaluate(() => navigator.clipboard.readText())).toBe(
    secondLink,
  );
  await more(a);
  await click(a, "Manage collaborators");
  await access.getByLabel("Email address").fill(viewer);
  await access.getByLabel("Invite role").selectOption("editor");
  await click(access, "Add");
  await expect(access).toContainText("now has access");
  await click(access, "Close dialog");
  await b.goto(secondLink);
  await table(b);
  await edit(b, 3, "Fresh edit for download");
  await expect.poll(async () => (await store.load(nextId)).revision).toBe(2);
  const source = (await store.load(nextId)).model;
  expect(source.objects.map((o) => o.name)).toContain(
    "Fresh edit for download",
  );
  for (const label of ["Download .ooux", "Export CSV"]) {
    await more(a);
    const file = a.waitForEvent("download");
    await click(a, label);
    const data = await readFile(await (await file).path(), "utf8");
    expect(data).toContain("Fresh edit for download");
    if (label.endsWith(".ooux"))
      expect(JSON.parse(data).projectId).toBe(nextId);
  }
  expect((await post(a, "admin/grant", { email: viewer })).status()).toBe(200);
  await more(a);
  await click(a, "Manage collaborators");
  await click(access, "Manage " + viewer);
  await shot(access, "shared-manage");
  await click(access, "Transfer ownership");
  await click(access, "Transfer ownership");
  await expect(access).toContainText("Ownership transferred");
  await click(access, "Close dialog");
  await expect(library).toContainText("Shared · Editor");
  await more(a);
  await expect(
    library.getByRole("button", { name: "Unshare and make local" }),
  ).toHaveCount(0);
  await expect(
    library.getByRole("button", { name: "Download .ooux" }),
  ).toBeVisible();
  await a.keyboard.press("Escape");
  await b.goto(origin + "/?projects=1");
  await more(b);
  await click(b, "Manage collaborators");
  await click(b, "Manage " + owner);
  await click(b, "Transfer ownership");
  await click(b, "Transfer ownership");
  await b.getByText("Ownership transferred").waitFor();
  await a.reload();
  await expect(library).toContainText("Shared · Owner");
  await a.setViewportSize({ width: 375, height: 765 });
  await more(a);
  await shot(library, "shared-mobile");
  await click(a, "Unshare and make local");
  const stop = a.getByRole("dialog", { name: "Stop sharing?" });
  await stop.getByRole("button", { name: confirm }).waitFor();
  await shot(stop, "shared-stop");
  await click(a, confirm);
  await expect(
    library.getByRole("button", { name: "Open File management", exact: true }),
  ).toBeVisible();
  await expect(library.getByRole("article")).toHaveCount(1);
  await click(a, "Open File management");
  await expect(account).toBeVisible();
  await expect(library).toBeHidden();
  const returned = await readActiveModel(a);
  expect(returned).toEqual(source);
  await a.setViewportSize({ width: 1280, height: 820 });
  // A separate private model can have an identical name. Deleting the
  // shared project must only affect the confirmed project ID.
  const otherId = await a.evaluate(async () => {
    const read = (req) =>
      new Promise((resolve) => (req.onsuccess = () => resolve(req.result)));
    const db = await read(indexedDB.open("objectify"));
    const tx = db.transaction(["models", "projects"], "readwrite");
    const original = sessionStorage.getItem("objectify.project");
    const next = crypto.randomUUID();
    const meta = await read(tx.objectStore("projects").get(original));
    const model = await read(tx.objectStore("models").get(original));
    tx.objectStore("projects").add({ ...meta, id: next });
    tx.objectStore("models").add(model, next);
    await new Promise((resolve) => (tx.oncomplete = resolve));
    db.close();
    return next;
  });
  await click(a, "Share");
  await click(a, "Start sharing");
  await a.getByLabel("Project link").waitFor();
  const third = a.url();
  const finalId = third.split("/").pop();
  expect(
    (
      await post(a, "invite", { id: finalId, email: viewer, role: "editor" })
    ).status(),
  ).toBe(200);
  await b.goto(third);
  await table(b);
  const deletion = { id: finalId, confirm: true, revision: 1 };
  expect((await post(b, "delete", { ...deletion, as: viewer })).status()).toBe(
    403,
  );
  expect(
    (
      await post(a, "delete", { ...deletion, as: owner, confirm: false })
    ).status(),
  ).toBe(400);
  await edit(b, 0, "Final revision");
  await expect.poll(async () => (await store.load(finalId)).revision).toBe(2);
  expect((await post(a, "delete", { ...deletion, as: owner })).status()).toBe(
    409,
  );
  await a.goto(origin + "/?projects=1");
  await expect(library.getByRole("article")).toHaveCount(2);
  await more(a);
  await click(a, "Delete");
  const dialog = a.getByRole("dialog", { name: "Delete shared model?" });
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await click(dialog, "Cancel");
  expect((await post(b, "access", { id: finalId })).status()).toBe(200);
  await more(a);
  await click(a, "Delete");
  await shot(dialog, "delete");
  await click(dialog, "Delete everywhere");
  await expect(b.getByRole("alert")).toContainText("deleted");
  await expect(library.getByRole("article")).toHaveCount(1);
  await expect(
    library.getByRole("button", { name: "Open File management", exact: true }),
  ).toBeVisible();
  expect((await post(a, "download", { id: finalId })).status()).toBe(410);
  expect((await post(b, "access", { id: finalId })).status()).toBe(410);
  const cloud = await store
    .sql("SELECT title,model,owner FROM projects WHERE id=?")
    .get(finalId);
  expect(cloud).toEqual({ title: "", model: "", owner: "" });
  for (const table of ["edits", "members", "versions", "presence"]) {
    const key = table === "versions" ? "projectId" : "project";
    expect(
      (
        await store
          .sql("SELECT count(*) AS n FROM " + table + " WHERE " + key + "=?")
          .get(finalId)
      ).n,
    ).toBe(0);
  }
  const local = await a.evaluate(async () => {
    const read = (req) =>
      new Promise((resolve) => (req.onsuccess = () => resolve(req.result)));
    const db = await read(indexedDB.open("objectify"));
    const keys = await Promise.all(
      ["projects", "models", "versions", "versionModels"].map((k) =>
        read(db.transaction(k).objectStore(k).getAllKeys()),
      ),
    );
    db.close();
    return keys;
  });
  expect(local).toEqual([[otherId], [otherId], [], []]);
  console.log(
    "Owner-only deletion, cancellation, revision guard, disconnect, local and server cleanup, same-name private project preserved",
  );
  console.log(
    "Fresh shell on regular reload, offline account, library roles, downloads, ownership transfer and direct unshare passed",
  );
  console.log(
    "HTTP fallback, mixed edits, storage failure, stale revision, lost response, revocation, versions, offline sign-in and re-sharing passed",
  );
}
