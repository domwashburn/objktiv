import { exploreSample } from "./sample.mjs";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
const b = await chromium.launch({
  timeout: 8000,
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.on("pageerror", (e) => console.log(e.message));
  p.on("console", (e) => {
    if (["error", "warning"].includes(e.type()))
      console.log(e.text().slice(0, 170));
  });
  p.setDefaultTimeout(3000);
  await p.goto(process.env.OBJECTIFY_URL ?? "http://localhost:5173");
  await exploreSample(p);
  await p.waitForTimeout(1600);
  await p.screenshot({ path: "/tmp/diagram.png" });
  const frame = p.locator('[data-section="Content"]');
  const folder = p.locator('.react-flow__node[data-id="2"]');
  const drag = async (locator, dx, dy) => {
    const { x, y, width, height } = await locator.boundingBox();
    await p.mouse.move(x + width / 2, y + height / 2);
    await p.mouse.down();
    await p.mouse.move(x + width / 2 + dx, y + height / 2 + dy, { steps: 12 });
    await p.mouse.up();
    await p.waitForTimeout(160);
  };
  const initialFrame = await frame.boundingBox();
  const initialCard = await folder.boundingBox();
  await drag(frame.locator('[data-resize="e"]'), 30, 0);
  assert.ok(
    Math.abs((await frame.boundingBox()).width - initialFrame.width - 30) < 2,
    "resize",
  );
  await drag(frame.locator('[title^="Drag section"]'), 18, -24);
  assert.ok(
    Math.abs((await folder.boundingBox()).x - initialCard.x - 18) < 2,
    "section drag",
  );
  await drag(folder.locator("header"), 0, -270);
  await p
    .getByRole("group", { name: "Unassigned" })
    .getByText("Folder")
    .waitFor();
  await drag(folder.locator("header"), 0, 270);
  await p.getByRole("group", { name: "Content" }).getByText("Folder").waitFor();
  await p.reload();
  await frame.waitFor();
  assert.ok(
    Math.abs((await frame.boundingBox()).width - initialFrame.width - 30) < 2,
    "saved size",
  );
  await p.getByText("Table", { exact: true }).click();
  await p.locator("td input").first().fill("Drive");
  await p.getByText("Diagram", { exact: true }).click();
  await p.reload();
  await p.locator(".react-flow__node header").getByText("Drive").waitFor();
  const content = p.getByRole("group", { name: "Content", exact: true });
  await content.getByTitle("Content", { exact: true }).click();
  await content
    .getByText("Version", { exact: true })
    .waitFor({ state: "hidden" });
  assert.equal(await content.getByText("Version", { exact: true }).count(), 0);
  assert.equal(await p.locator(".react-flow__node").count(), 10);
  await p.getByTitle("Search", { exact: true }).click();
  await p.getByPlaceholder("Search objects…").fill("Version");
  await content.getByText("Version", { exact: true }).waitFor();
  await p.waitForTimeout(600);
  assert.equal(await p.locator(".react-flow__node").count(), 1);
  await p.keyboard.press("Escape");
  await p.getByTitle("Add object to Content").click();
  const modal = p.getByRole("dialog");
  const create = () =>
    modal.getByRole("button", { name: "Create object", exact: true }).click();
  await modal.getByLabel("Name", { exact: true }).fill("New object 1");
  await create();
  await content.getByText("New object 1").waitFor();
  await p.getByTitle("Undo", { exact: true }).click();
  await p.getByText("File management", { exact: true }).click();
  await p.getByText("Export CSV").waitFor();
  const dl = p.waitForEvent("download");
  await p.getByText("Export CSV").click();
  const path = await (await dl).path();
  await p.getByText("File management", { exact: true }).click();
  await p.getByText("New model").click();
  assert.equal(await p.locator(".react-flow__node").count(), 0);
  await p.getByText("Untitled model", { exact: true }).click();
  await p.locator("input[type=file]").setInputFiles(path);
  await p.keyboard.press("Escape");
  await p.waitForTimeout(500);
  assert.equal(await p.locator(".react-flow__node").count(), 10);
  await p.waitForTimeout(400);
  assert.ok(
    Math.abs((await frame.boundingBox()).width - initialFrame.width - 30) < 2,
    "CSV frame size",
  );
  await p.getByText("stores", { exact: true }).click();
  await p.getByLabel("Line style").selectOption("Dashed");
  await p.getByLabel("Direction").selectOption("Both");
  await p.keyboard.press("Escape");
  await p.getByText("stores", { exact: true }).click();
  assert.equal(await p.getByLabel("Direction").inputValue(), "Both");
  await p.keyboard.press("Escape");
  const handle = await p
    .locator('[data-id="2"] .react-flow__handle-bottom')
    .boundingBox();
  await p.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await p.mouse.down();
  await p.mouse.move(260, 310, { steps: 12 });
  await p.mouse.up();
  await p.screenshot({ path: "/tmp/drop.png" });
  await p.getByText("New object", { exact: true }).click();
  await p.getByLabel("Name", { exact: true }).fill("Document");
  await create();
  assert.equal(await p.locator(".react-flow__node").count(), 11);
  await p.keyboard.press("Escape");
  await p.locator("aside").getByText("Document", { exact: true }).click();
  await p.getByText("Duplicate object", { exact: true }).click();
  await create();
  await p.getByText("Keep this object and move links here").click();
  assert.equal(await p.locator(".react-flow__node").count(), 11);
  await p.locator(".react-flow__edge").nth(11).waitFor({ state: "attached" });
  await p.keyboard.press("Escape");
  await p.getByTitle("Fit diagram").click();
  await p.waitForTimeout(550);
  await p.screenshot({ path: "/tmp/overview.png" });
  assert.equal(await p.locator("[data-section]").count(), 5);
  assert.equal(await folder.locator("p").count(), 0);
} finally {
  await b.close();
}
