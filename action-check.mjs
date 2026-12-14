import { exploreSample } from "./sample.mjs";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  await mkdir("/tmp/objectify-ux", { recursive: true });
  const p = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(4500);
  const shot = async (name) => {
    await p.mouse.move(8, 8);
    await p.waitForTimeout(240);
    await p.screenshot({ path: "/tmp/objectify-ux/" + name + ".png" });
  };
  const card = (id) => p.locator('.react-flow__node[data-id="' + id + '"]');
  const folder = card(2);
  const team = card(4);
  const button = (name, scope = p) =>
    scope.getByRole("button", { name, exact: true });
  const field = (name) => p.getByLabel(name, { exact: true });
  const popup = p.locator("[popover]:popover-open");
  const tab = (name) =>
    p
      .getByRole("tab", { name: new RegExp("^" + name + "(?:\\s*\\d+)?$") })
      .click();
  const summary = (name, scope = folder) =>
    button("Permissions for " + name, scope);
  const diagram = () => p.getByText("Diagram", { exact: true }).first().click();
  const matrix = () => button("Action matrix", popup).click();
  const close = () => p.keyboard.press("Escape");
  const undo = () => p.getByTitle("Undo", { exact: true }).click();
  await p.goto(process.env.OBJECTIFY_URL ?? "http://localhost:5173");
  await exploreSample(p);
  await button("Actions", folder).click();
  const names = () =>
    folder
      .getByRole("list", { name: "Actions" })
      .locator('button[title="Edit action name"]')
      .allTextContents();
  const original = [
    "Create",
    "Move",
    "Share",
    "Read",
    "Update",
    "Delete",
    "Comment",
  ];
  assert.deepEqual(await names(), original);
  await button("Reorder Update", folder).press("ArrowUp");
  assert.equal((await names())[3], "Update");
  await undo();
  assert.deepEqual(await names(), original);
  assert.match(await summary("Create").innerText(), /Contributor/);
  assert.match(await summary("Move").innerText(), /Assign/);
  await summary("Move").click();
  await button("Owner", popup).click();
  await close();
  await summary("Share").click();
  await button("Contributor", popup).click();
  await button("Creator", popup).click();
  await close();
  await shot("action-rows");
  const dialog = p.locator("dialog[open]");
  await button("Update", folder).dblclick();
  await field("Action name").fill("Revise");
  await p.keyboard.press("Enter");
  assert.match(await summary("Revise").innerText(), /Creator/);
  const removeDelete = async () => {
    await button("Options for Delete", folder).click();
    await button("Remove action", popup).click();
    await button("Remove", dialog).click();
    assert.equal(await summary("Delete").count(), 0);
  };
  await removeDelete();
  await undo();
  await summary("Delete").waitFor();
  await removeDelete();
  await button("Add action", folder).click();
  await field("New action").fill("Delete");
  await p.keyboard.press("Enter");
  assert.match(await summary("Delete").innerText(), /Owner/);
  await undo();
  await button("Add access level", folder).click();
  assert.ok(await field("Creator Revise").isChecked());
  assert.equal(await field("Creator Update").count(), 0);
  assert.equal(await field("Owner Delete").count(), 0);
  await button("Cancel", dialog).click();
  await button("Access", folder).click();
  await summary("Create").click();
  assert.equal(
    await button("Owner", popup).getAttribute("aria-pressed"),
    "true",
  );
  await button("Viewer", popup).click();
  await shot("action-grants");
  await matrix();
  assert.equal(await field("Action permissions for").inputValue(), "2");
  assert.ok(await field("Viewer action Create").isChecked());
  assert.ok(await field("Creator action Revise").isChecked());
  assert.equal(await field("Owner action Delete").count(), 0);
  assert.ok(await field("Owner action Move").isChecked());
  assert.ok(await field("Creator action Share").isChecked());
  assert.ok(!(await field("Creator action Move").isChecked()));
  await shot("action-matrix");
  await field("Viewer action Share").check();
  await button("Preview").click();
  await field("Has Viewer").check();
  const results = p.locator('[aria-live="polite"] > div');
  const result = (name) =>
    results.filter({ has: p.getByText(name, { exact: true }) });
  assert.match(await result("Create").first().innerText(), /No grant/);
  assert.match(await result("Create").last().innerText(), /Allowed/);
  assert.match(await result("Share").innerText(), /Allowed/);
  assert.equal(await result("Delete").count(), 0);
  assert.equal(await result("Revise").count(), 1);
  await button("Edit permissions").click();
  assert.ok(!(await field("Viewer Create Folder").isChecked()));
  assert.ok(await field("Viewer action Share").isChecked());
  await tab("Actions");
  const folderActions = p
    .locator("tr[data-row]")
    .filter({ has: button("Object").filter({ hasText: "Folder" }) });
  assert.equal(await folderActions.count(), 6);
  assert.equal(await folderActions.locator('input[value="Revise"]').count(), 1);
  assert.equal(await folderActions.locator('input[value="Delete"]').count(), 0);
  await folderActions
    .getByLabel("Access levels for Create", { exact: true })
    .click();
  assert.equal(
    await button("Viewer", popup).getAttribute("aria-pressed"),
    "true",
  );
  await button("Creator", popup).click();
  await close();
  await diagram();
  assert.match(await summary("Create").innerText(), /\+2/);
  await summary("Create").click();
  await button("Use Create defaults", popup).click();
  await close();
  assert.doesNotMatch(await summary("Create").innerText(), /\+/);
  assert.match(await summary("Share").innerText(), /\+1/);
  await undo();
  assert.match(await summary("Create").innerText(), /\+2/);
  await summary("Move").click();
  await field("Search access levels").fill("Delegated");
  await p.keyboard.press("Enter");
  assert.match(await summary("Move").innerText(), /Delegated/);

  await button("Actions", team).click();
  await summary("Delete", team).waitFor();
  await summary("Update", team).waitFor();
  await summary("Create", team).click();
  await button("Members", popup).click();
  await field("Search roles").fill("Designer");
  await p.keyboard.press("Enter");
  assert.match(await summary("Create", team).innerText(), /Designer/);
  await summary("Create", team).click();
  await matrix();
  assert.equal(await field("Action permissions for").inputValue(), "4");
  assert.ok(await field("Designer action Create").isChecked());
  assert.ok(!(await field("Designer action Invite").isChecked()));
  await field("Designer action Invite").check();
  await button("Matrix").click();
  assert.ok(!(await field("Designer Create Team").isChecked()));
  assert.ok(!(await field("Designer Read Team").isChecked()));
  await field("Admins Create Team").check();
  await button("Action matrix").click();
  assert.ok(await field("Admins action Create").isChecked());
  await field("Admins action Create").uncheck();
  assert.ok(!(await field("Admins action Create").isChecked()));
  await p.getByText("Saved locally", { exact: true }).waitFor();
  await p.reload();
  await tab("Access");
  await button("Action matrix").click();
  await field("Action permissions for").selectOption("4");
  assert.ok(!(await field("Admins action Create").isChecked()));
  assert.ok(await field("Designer action Invite").isChecked());
  await field("Action permissions for").selectOption("2");
  assert.ok(await field("Delegated action Move").isChecked());
  assert.ok(await field("Creator action Revise").isChecked());
  assert.equal(await field("Owner action Delete").count(), 0);
  await button("File management").click();
  const download = p.waitForEvent("download");
  await button("Export CSV").click();
  const path = await (await download).path();
  await button("File management").click();
  await button("New model").click();
  await button("Untitled model").click();
  await p.locator("input[type=file]").setInputFiles(path);
  await button("File management").waitFor();
  await tab("Access");
  await button("Action matrix").click();
  await field("Action permissions for").selectOption("4");
  assert.ok(!(await field("Admins action Create").isChecked()));
  assert.ok(await field("Designer action Invite").isChecked());
  await field("Action permissions for").selectOption("2");
  assert.ok(await field("Viewer action Create").isChecked());
  assert.ok(await field("Delegated action Move").isChecked());
  assert.ok(await field("Creator action Revise").isChecked());
  assert.equal(await field("Owner action Delete").count(), 0);
  await p.setViewportSize({ width: 390, height: 844 });
  await shot("action-matrix-phone");
  assert.equal(await p.evaluate(() => document.body.scrollWidth), 390);
  assert.deepEqual(errors, []);
  console.log(
    "Action badges, pickers, role and access level matrices, object defaults, preview, table sync, undo and persistence passed",
  );
} finally {
  await browser.close();
}
