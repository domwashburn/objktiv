import { exploreSample } from "./sample.mjs";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  p.on("pageerror", (e) => {
    errors.push(e);
    console.log(e.message);
  });
  p.setDefaultTimeout(4000);
  const tab = (name) =>
    p
      .getByRole("tab", { name: new RegExp("^" + name + "(?:\\s*\\d+)?$") })
      .click();
  const button = (name) =>
    p.getByRole("button", { name, exact: typeof name === "string" });
  const shot = async (name) => {
    await p.mouse.move(5, 5);
    await p.screenshot({ path: "/tmp/objectify-ux/" + name + ".png" });
  };
  const input = (name, scope = p) => scope.getByLabel(name, { exact: true });
  const dialog = p.getByRole("dialog");
  const select = (name, label, scope = dialog) =>
    scope.getByRole("combobox", { name, exact: true }).selectOption({ label });
  await p.goto(
    (process.env.OBJECTIFY_URL ?? "http://localhost:5173") + "/table",
  );
  await exploreSample(p);
  await tab("Relationships");
  await button("List").click();
  await button("Workspace contains Folder").click();
  await shot("sentences");
  await input("Relationship").fill("organizes");
  await button("Workspace organizes Folder").waitFor();
  await button("Close details").click();
  await input("Filter rows").fill("Workspace organizes");
  assert.equal(await p.locator("button[data-row]").count(), 1);
  await button("Grid").click();
  assert.equal(await p.locator("tr[data-row]").count(), 1);
  assert.equal(await input("Label").first().inputValue(), "organizes");
  await input("Filter rows").fill("");
  await button("List").click();
  await tab("Access");
  const setMode = (name, value) => select("Access by for " + name, value, p);
  await setMode("File", "Roles");
  await input("Admins Read File").check();
  await input("Admins Delete File").check();
  await setMode("File", "Access levels");
  assert.equal(await input("Admins Delete File").count(), 0);
  await p.locator('tr[data-row="3"] td[colspan] button').click();
  assert.equal(await input("Permissions for").inputValue(), "3");
  const pick = (name) => select("Permissions for", name, p);
  await input("Owner action Share").check();
  await input("Contributor action Share").check();
  await input("Viewer view Detail").uncheck();
  await input("Creator Update File").uncheck();
  await shot("attributes");
  await input("Owner Read File").press("ArrowDown");
  assert.equal(
    await p.locator(":focus").getAttribute("aria-label"),
    "Creator Read File",
  );
  await p.keyboard.press("ArrowRight");
  assert.equal(
    await p.locator(":focus").getAttribute("aria-label"),
    "Creator Update File",
  );
  await p.keyboard.press("Space");
  assert.ok(await input("Creator Update File").isChecked());
  await p.keyboard.press("Space");
  assert.ok(!(await input("Creator Update File").isChecked()));
  await pick("Access level defaults");
  await input("Contributor Delete defaults").check();
  await pick("Folder");
  assert.ok(await input("Contributor Delete Folder").isChecked());
  await pick("Access level defaults");
  await input("Contributor Delete defaults").uncheck();
  await pick("Workspace");
  assert.equal(await input("Access by").inputValue(), "Attributes");
  await pick("Folder");
  assert.ok(await input("Creator Update Folder").isChecked());
  assert.equal(await input("Contributor action Share").isChecked(), false);
  await pick("File");
  await p.getByTitle("Preview as Viewer").click();
  const result = (name) =>
    p
      .locator('[aria-live="polite"] > div')
      .filter({ has: p.getByText(name, { exact: true }) })
      .first();
  const allowed = async (name, yes) =>
    assert.match(await result(name).innerText(), yes ? /Allowed/ : /No grant/);
  await allowed("Read", true);
  await allowed("Delete", false);
  await allowed("Share", false);
  await allowed("Detail", false);
  await allowed("Preview", true);
  await input("Has Commenter").check();
  await allowed("Detail", true);
  await allowed("Comment", true);
  await button("Clear").click();
  await allowed("Read", false);
  await allowed("Delete", false);
  await input("Has Contributor").check();
  await allowed("Share", true);
  await allowed("Update", true);
  await allowed("Delete", false);
  await shot("attribute-preview");
  await p.setViewportSize({ width: 390, height: 844 });
  await p.getByTitle("Show sidebar").waitFor();
  await shot("attribute-mobile");
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.getByTitle("Show sidebar").click();
  await button("Edit permissions").click();
  await button("Add access level").click();
  await input("Access level name", dialog).fill("Reviewer");
  await dialog.getByRole("button", { name: "Add access level" }).click();
  await input("Reviewer Read File").check();
  await input("Reviewer Comment File").check();
  await tab("Actions");
  await p
    .locator("tr[data-row]")
    .filter({
      has: p
        .getByRole("button", { name: "Object", exact: true })
        .filter({ hasText: "File" }),
    })
    .getByLabel("Access levels…", { exact: true })
    .click();
  await p
    .locator("[popover]:popover-open button")
    .filter({ hasText: "Reviewer" })
    .click();
  await shot("attribute-actions");
  await p.keyboard.press("Escape");
  await tab("Access levels");
  assert.ok(await input("Reviewer action Share").isChecked());
  await tab("Views");
  const viewAs = (label) => select("View as", label, p);
  await viewAs("Viewer");
  assert.equal(await p.locator('input[value="Detail"]').count(), 0);
  await tab("Objects");
  assert.equal(await p.locator("tr[data-row]").count(), 3);
  await viewAs("Admins");
  assert.equal(await p.locator('tr[data-row="3"]').count(), 0);
  await tab("Access");
  await button("Matrix").click();
  await setMode("File", "Roles");
  assert.ok(await input("Admins Delete File").isChecked());
  await setMode("File", "Access levels");
  await tab("Access levels");
  await button("Edit Reviewer").click();
  await button("Delete access level").click();
  await p.getByRole("status").getByText("Undo").click();
  assert.ok(await input("Reviewer action Share").isChecked());
  await p.waitForTimeout(450);
  await p.reload();
  await tab("Access levels");
  await pick("File");
  assert.ok(await input("Reviewer action Share").isChecked());
  assert.ok(!(await input("Creator Update File").isChecked()));
  await button("File management").click();
  const dl = p.waitForEvent("download");
  await button("Export CSV").click();
  const path = await (await dl).path();
  await button("File management").click();
  await button("New model").click();
  await button("Untitled model").click();
  await p.locator("input[type=file]").setInputFiles(path);
  await button("File management").waitFor();
  await tab("Access levels");
  await pick("File");
  assert.ok(await input("Reviewer action Share").isChecked());
  assert.ok(!(await input("Creator Update File").isChecked()));
  assert.ok(!(await input("Viewer view Detail").isChecked()));
  await p.getByText("Diagram", { exact: true }).first().click();
  const card = p.locator('.react-flow__node[data-id="3"]');
  await card.getByTitle("Object details").click();
  await button("Edit access level permissions").click();
  await input("Permissions for").waitFor();
  assert.equal(await input("Permissions for").inputValue(), "3");
  await p.getByText("Diagram", { exact: true }).first().click();
  await p
    .locator('.react-flow__node[data-id="2"] [data-field="permissions"]')
    .dblclick();
  await input("Permissions for").waitFor();
  assert.equal(await input("Permissions for").inputValue(), "2");
  await button("File management").click();
  await button("New model").click();
  await button("Add object").first().click();
  assert.equal(await input("Access by").inputValue(), "Attributes");
  await input("Name", dialog).fill("Document");
  await dialog.getByRole("button", { name: "Create object" }).click();
  await button("Edit access level permissions").click();
  await button("Preview access").click();
  await input("Has Owner").check();
  await allowed("Read", true);
  await button("Untitled model").click();
  await p.locator("input[type=file]").setInputFiles({
    name: "old.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("name,access\nDocument,Members"),
  });
  await button("Imported model").waitFor();
  await tab("Access");
  await button("Matrix").click();
  assert.ok(await input("Members Read Document").isChecked());
  assert.deepEqual(errors, []);
  console.log(
    "Relationship list, access level permissions, role isolation, preview, undo, CSV and inspector checks passed",
  );
} finally {
  await b.close();
}
