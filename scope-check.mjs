import { exploreSample } from "./sample.mjs";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  await mkdir("/tmp/objectify-ux", { recursive: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
  });
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const btn = (name, root = page) =>
    root.getByRole("button", { name, exact: true });
  const click = (name, root) => btn(name, root).click();
  const field = (name, root = page) => root.getByLabel(name, { exact: true });
  const card = (id) => page.locator('.react-flow__node[data-id="' + id + '"]');
  const folder = card(2),
    team = card(4);
  const dialog = page.locator("dialog[open]");
  const save = () => click("Save permissions", dialog);
  const undo = () => page.getByTitle("Undo", { exact: true }).click();
  const tab = (name) =>
    page
      .getByRole("tab", { name: new RegExp("^" + name + "(?:\\s*\\d+)?$") })
      .click();
  const mode = (value) =>
    field("Role scope", dialog).selectOption({ label: value });
  const shot = async (name) => {
    await page.mouse.move(5, 5);
    await page.waitForTimeout(260);
    await page.screenshot({ path: "/tmp/objectify-ux/" + name + ".png" });
  };
  const allowed = async (name, yes) => {
    const result = page
      .locator('[aria-live="polite"] > div')
      .filter({ has: page.getByText(name, { exact: true }) })
      .last();
    assert.match(await result.innerText(), yes ? /Allowed/ : /No grant/, name);
  };
  await page.goto(process.env.OBJECTIFY_URL ?? "http://localhost:5173");
  await exploreSample(page);
  await click("Add access level", card(3));
  await field("Include Editor", dialog).check();
  assert.ok(await field("Editor action Edit", dialog).isChecked());
  await field("Editor Update", dialog).uncheck();
  assert.ok(!(await field("Editor action Edit", dialog).isChecked()));
  await field("Editor action Edit", dialog).check();
  await field("Editor Read", dialog).uncheck();
  assert.ok(await field("Editor action Edit", dialog).isChecked());
  assert.ok(!(await field("Editor Update", dialog).isChecked()));
  await click("Cancel", dialog);
  await click("Access", card(3));
  await click("Add access level", team);
  await field("Include Viewer", dialog).check();
  await save();
  await click("Roles", team);
  await btn("Admins", team).waitFor();
  assert.equal(await btn("Owner", team).count(), 0);
  await btn("Viewer", team).waitFor();
  await click("Actions", team);
  await click("Permissions for Invite", team);
  const popup = page.locator("[popover]:popover-open");
  await click("Viewer", popup);
  await click("Roles", popup);
  await click("Admins", popup);
  await click("Action matrix", popup);
  assert.ok(await field("Viewer action Invite").isChecked());
  assert.ok(await field("Admins action Invite").isChecked());
  await click("Preview");
  await field("Has Viewer").check();
  await allowed("Invite", true);
  await field("Has Viewer").uncheck();
  await allowed("Invite", false);
  await field("Preview role").selectOption({ label: "Admins" });
  await allowed("Invite", true);
  await page.getByText("Diagram", { exact: true }).first().click();
  await click("Actions", team);
  await click("Add role", folder);
  await field("Include Guest", dialog).check();
  await field("Guest Comment", dialog).check();
  assert.ok(!(await field("Guest Create", dialog).isChecked()));
  await save();
  await btn("Guest", folder).waitFor();
  assert.equal(await btn("Members", folder).count(), 0);
  await undo();
  assert.equal(await btn("Guest", folder).count(), 0);
  await click("Roles", folder);
  await click("Add access level", folder);
  await field("Access level name", dialog).fill("Temporary");
  await click("Add access level", dialog);
  await mode("Selected roles");
  await click("Guest", dialog);
  await click("Cancel", dialog);
  await click("Add access level", folder);
  assert.equal(await field("Include Temporary", dialog).count(), 0);
  assert.equal(await field("Role scope", dialog).inputValue(), "Attributes");
  assert.equal(
    await dialog
      .getByRole("columnheader", { name: "Create", exact: true })
      .count(),
    1,
  );
  await field("Include Reviewer", dialog).check();
  await field("Reviewer action Share", dialog).check();
  await mode("Selected roles");
  assert.ok(await btn("Save permissions", dialog).isDisabled());
  await click("Admins", dialog);
  await click("User", dialog);
  await click("Guest", dialog);
  await click("Guest", dialog);
  await field("Access level name", dialog).fill("Approver");
  await field("Access level name", dialog).press("Enter");
  await field("Approver action Move", dialog).check();
  await field("Owner action Move", dialog).check();
  await field("Owner action Share", dialog).check();
  await field("Contributor action Share", dialog).check();
  await shot("scope-grid");
  await page.setViewportSize({ width: 390, height: 844 });
  await field("Approver action Move", dialog).scrollIntoViewIfNeeded();
  await shot("scope-mobile");
  assert.ok(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  await page.setViewportSize({ width: 1440, height: 960 });
  await save();
  await page.getByTitle("Show sidebar").click();
  await btn("Approver", folder).waitFor();
  await click("Edit access level permissions", folder);
  await click("Preview access");
  await field("Has Reviewer").check();
  await allowed("Share", false);
  await field("Preview role").selectOption({ label: "Guest" });
  await allowed("Read", false);
  await allowed("Share", false);
  await field("Preview role").selectOption({ label: "Admins" });
  await allowed("Read", true);
  await allowed("Share", true);
  await allowed("Move", false);
  await field("Has Approver").check();
  await allowed("Move", true);
  await shot("scope-preview");
  await click("Clear");
  await allowed("Read", false);
  await allowed("Share", false);
  await click("Edit permissions");
  await field("Access by").selectOption("All roles");
  await click("Preview access");
  await field("Has Reviewer").check();
  await allowed("Share", false);
  await field("Preview role").selectOption({ label: "Members" });
  await allowed("Share", true);
  await click("Edit permissions");
  await field("Access by").selectOption("Attributes");
  await click("Preview access");
  await field("Has Reviewer").check();
  await allowed("Share", true);
  await click("Edit permissions");
  await field("Access by").selectOption("Selected roles");
  await page.getByText("Saved locally", { exact: true }).waitFor();
  await page.reload();
  await tab("Access levels");
  await field("Permissions for").selectOption("2");
  assert.equal(await field("Access by").inputValue(), "Selected roles");
  await click("Preview access");
  await field("Preview role").selectOption({ label: "User" });
  await field("Has Approver").check();
  await allowed("Move", true);
  await click("File management");
  const download = page.waitForEvent("download");
  await click("Export CSV");
  const path = await (await download).path();
  await click("File management");
  await click("New model");
  await click("Untitled model");
  await page.locator("input[type=file]").setInputFiles(path);
  await btn("File management").waitFor();
  await tab("Access levels");
  await field("Permissions for").selectOption("2");
  assert.equal(await field("Access by").inputValue(), "Selected roles");
  await click("Preview access");
  await field("Preview role").selectOption({ label: "Admins" });
  await field("Has Approver").check();
  await allowed("Move", true);
  await field("Preview role").selectOption({ label: "Members" });
  await allowed("Move", false);
  await tab("Objects");
  await field("View as").selectOption({ label: "Approver" });
  assert.equal(await page.locator('tr[data-row="2"]').count(), 0);
  await field("View with role").selectOption({ label: "Admins" });
  await page.locator('tr[data-row="2"]').waitFor();
  await field("View with role").selectOption({ label: "Guest" });
  assert.equal(await page.locator('tr[data-row="2"]').count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Scoped role and access level grids, paired grants, cancellation, preview, mobile and CSV passed",
  );
} finally {
  await browser.close();
}
