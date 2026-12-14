import { exploreSample } from "./sample.mjs";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const p = await b.newPage({ viewport: { width: 1440, height: 810 } });
  p.setDefaultTimeout(3500);
  const errors = [];
  p.on("pageerror", (e) => {
    errors.push(e);
    console.error(e.message);
  });
  await p.goto(
    (process.env.OBJECTIFY_URL ?? "http://localhost:5173") + "/table",
  );
  await exploreSample(p);
  const tab = (name) =>
    p
      .getByRole("tab", { name: new RegExp("^" + name + "(?:\\s*\\d+)?$") })
      .click();
  const field = (name) =>
    p.locator("tbody").getByLabel(name, { exact: true }).first();
  const fill = async (name, value) => {
    await field(name).fill(value);
    await field(name).press("Enter");
  };
  await field("Name").waitFor();
  await p.screenshot({ path: "/tmp/table.png" });
  await field("Definition").click();
  await p.locator("textarea").fill("Saved on click outside");
  await p.getByLabel("Filter rows").click();
  assert.equal(await field("Definition").innerText(), "Saved on click outside");
  await tab("Actions");
  await field("Description").click();
  await p.locator("textarea").fill("First line\nNext line");
  await p.keyboard.press("Control+Enter");
  assert.equal(
    await field("Description").textContent(),
    "First line\nNext line",
  );
  await field("Description").click();
  await p.locator("textarea").fill("Discard");
  await p.keyboard.press("Escape");
  assert.match(await field("Description").innerText(), /First line/);
  await field("Roles…").click();
  await p.getByPlaceholder("Search…", { exact: true }).fill("Admin");
  await p.locator("[popover] button").filter({ hasText: "Admins" }).click();
  await p.screenshot({ path: "/tmp/actions.png" });
  await p.keyboard.press("Escape");
  assert.match(await field("Roles…").innerText(), /Admins/);
  await fill("Action", "Publish");
  await tab("Views");
  await fill("Prototype", "https://example.org");
  await tab("Relationships");
  assert.deepEqual(await p.locator("th button").allTextContents(), [
    "From",
    "Label",
    "To",
    "Line",
    "Direction",
    "Color",
    "Local name",
    "Relationship notes",
  ]);
  await field("Direction").selectOption("Both");
  await tab("Sections");
  await fill("Section", "Workspaces");
  await tab("Roles");

  await p.getByRole("button", { name: "Column", exact: true }).click();
  await p.getByLabel("Column name").fill("Notes");
  await p.getByLabel("Column name").press("Enter");
  await fill("Notes", "Hello");
  await tab("Access");
  await field("Access by for Workspace").selectOption("Roles");
  await field("Admins Read Workspace").check();
  await tab("Roles");
  assert.match(await p.locator("tbody tr").nth(1).innerText(), /Workspace/);
  await p.getByLabel("View as").selectOption({ label: "Admins" });
  await tab("Objects");
  assert.equal(await p.locator("tr[data-row]").count(), 6);
  await p.getByLabel("Filter rows").fill("Workspaces");
  assert.equal(await p.locator("tr[data-row]").count(), 1);
  await p.waitForTimeout(400);
  await p.reload();
  await tab("Roles");
  assert.equal(await field("Notes").inputValue(), "Hello");
  await tab("Actions");
  assert.equal(await field("Action").inputValue(), "Publish");
  assert.match(await field("Roles…").innerText(), /Admins/);
  await p.getByTitle("Add action to Folder", { exact: true }).click();
  await p.keyboard.type("Archive");
  await p.keyboard.press("Enter");
  assert.equal(await p.locator('input[value="Archive"]').count(), 1);
  await p.getByText("File management", { exact: true }).click();
  const dl = p.waitForEvent("download");
  await p.getByText("Export CSV").click();
  const path = await (await dl).path();
  await p.getByText("File management", { exact: true }).click();
  await p.getByText("New model").click();
  await p.getByText("Untitled model", { exact: true }).click();
  await p.locator("input[type=file]").setInputFiles(path);
  await p.getByText("File management", { exact: true }).waitFor();
  await tab("Actions");
  assert.match(await field("Roles…").innerText(), /Admins/);
  assert.equal(
    await field("Description").textContent(),
    "First line\nNext line",
  );
  await tab("Views");
  assert.equal(await field("Prototype").inputValue(), "https://example.org");
  await tab("Relationships");
  assert.equal(await field("Direction").inputValue(), "Both");
  await tab("Access");
  assert.ok(await field("Admins Read Workspace").isChecked());
  await tab("Roles");
  assert.equal(await field("Notes").inputValue(), "Hello");
  assert.deepEqual(errors, []);
  console.log("Table interactions passed");
} finally {
  await b.close();
}
