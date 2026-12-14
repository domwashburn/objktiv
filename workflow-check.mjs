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
  const click = async (text) =>
    p.getByText(text, { exact: true }).first().click();
  const title = async (label) =>
    p.getByTitle(label, { exact: true }).first().click();
  const tab = async (name) =>
    p
      .getByRole("tab", { name: new RegExp("^" + name + "(?:\\s*\\d+)?$") })
      .click();
  const shot = async (name) => {
    await p.waitForTimeout(500);
    await p.screenshot({ path: "/tmp/objectify-ux/" + name + ".png" });
  };
  await p.goto(process.env.OBJECTIFY_URL ?? "http://localhost:5173");
  await exploreSample(p);
  await p.locator(".react-flow__node").first().waitFor();
  await shot("canvas");
  await p.keyboard.press("?");
  await p.getByRole("dialog", { name: "Keyboard & mouse" }).waitFor();
  await p.keyboard.press("Escape");
  await p.getByRole("dialog").waitFor({ state: "hidden" });
  await p.keyboard.press("/");
  await p.locator("aside input:focus").waitFor();
  await p.keyboard.type("Nonexistent folder");
  await p.getByText("No matching objects", { exact: true }).last().waitFor();
  await p.keyboard.press("Escape");
  await p.locator(".react-flow__node").first().waitFor();
  await p.waitForTimeout(450);
  await title("Zoom out");
  await p.waitForTimeout(400);
  const zoom = await p.getByTitle("Reset to 100%").innerText();
  await click("Table");
  await shot("objects");
  const chooseFields = () =>
    p.getByRole("button", { name: "Visible columns" }).click();
  await chooseFields();
  await p.getByRole("checkbox", { name: "Definition" }).uncheck();
  await shot("fields");
  await p.keyboard.press("Escape");
  assert.equal(await p.getByTitle("Sort by Definition").count(), 0);
  await title("Sort by Section");
  await tab("Actions");
  await p.getByLabel("Filter rows").fill("Share");
  await click("Group by object");
  await click("Diagram");
  await p.waitForTimeout(500);
  assert.equal(await p.getByTitle("Reset to 100%").innerText(), zoom);
  await click("Table");
  assert.equal(await p.getByLabel("Filter rows").inputValue(), "Share");
  assert.equal(
    await p
      .getByRole("button", { name: "Group by object" })
      .getAttribute("aria-pressed"),
    "false",
  );
  await tab("Objects");
  assert.equal(await p.getByTitle("Sort by Definition").count(), 0);
  await chooseFields();
  await click("Show all");
  await p.keyboard.press("Escape");
  await title("Clear sort");
  await p.getByTitle("Sort by Definition").waitFor();
  await p.locator('tr[data-row="10"]').getByTitle("Open details").click();
  await title("Show on diagram");
  await p.waitForTimeout(550);
  const box = await p.locator('.react-flow__node[data-id="10"]').boundingBox();
  assert.ok(
    box &&
      box.x >= 236 &&
      box.y >= 66 &&
      box.y + box.height < 840 &&
      box.x + box.width < 1120,
    "Reveals off-screen objects next to inspector",
  );
  assert.equal(await p.getByTitle("Reset to 100%").innerText(), "100%");
  await title("Show in table");
  await p.locator('tr[data-row="3"]').getByTitle("Open details").click();
  await title("Show on diagram");
  await shot("inspector");
  await title("Show in table");
  await p.locator('tr[data-row="3"][data-selected="true"]').waitFor();
  await title("Close details");
  await tab("Relationships");
  const destination = p
    .locator("tbody")
    .getByRole("button", { name: "To", exact: true })
    .first();
  await destination.click();
  await p.getByLabel("Search To", { exact: true }).fill("Permission");
  await p.keyboard.press("Enter");
  assert.equal(await destination.innerText(), "Permission");
  await title("Undo");
  assert.equal(await destination.innerText(), "Folder");
  await click("Add relationship");
  await p
    .getByRole("dialog")
    .getByLabel("From")
    .selectOption({ label: "Permission" });
  await p
    .getByRole("dialog")
    .getByLabel("To")
    .selectOption({ label: "Folder" });
  await p.getByRole("dialog").getByLabel("Label").fill("controls");
  await shot("relationship");
  await p
    .getByRole("dialog")
    .getByRole("button", { name: "Add relationship" })
    .click();
  assert.equal(await p.locator("tr[data-row]").count(), 12);
  await p.locator("tr[data-row]").last().hover();
  await p.getByTitle("Delete relationship").last().click();
  assert.equal(await p.locator("tr[data-row]").count(), 11);
  await p.getByRole("status").getByText("Undo").click();
  assert.equal(await p.locator("tr[data-row]").count(), 12);
  await tab("Access");
  await shot("access");
  await p.setViewportSize({ width: 390, height: 844 });
  await title("Show sidebar");
  await title("Hide sidebar");
  await shot("phone-table");
  const access = await p.getByRole("tab", { name: /^Access \d/ }).boundingBox();
  assert.ok(access && access.x + access.width <= 390);
  await click("Diagram");
  await shot("phone-canvas");
  await p.setViewportSize({ width: 1280, height: 800 });
  await click("File management");
  await click("New model");
  await shot("blank");
  await click("Create object");
  await p.getByLabel("Name", { exact: true }).fill("Issue");
  await p
    .getByRole("dialog")
    .getByRole("button", { name: "Create object" })
    .click();
  await title("Close details");
  await click("Add object");
  await p.getByLabel("Name", { exact: true }).fill("Project");
  await p
    .getByRole("dialog")
    .getByRole("button", { name: "Create object" })
    .click();
  await p.getByLabel("Connect object").selectOption({ label: "Issue" });
  await p.getByLabel("Relationship", { exact: true }).fill("includes");
  await title("Show in table");
  await p.locator("tr[data-selected=true]").waitFor();
  assert.equal(
    await p.getByLabel("Label", { exact: true }).first().inputValue(),
    "includes",
  );
  assert.deepEqual(errors, []);
  console.log("Workspace navigation, creation and recovery passed");
} finally {
  await b.close();
}
