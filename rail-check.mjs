import { exploreSample } from "./sample.mjs";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  p.setDefaultTimeout(4500);
  await mkdir("/tmp/objectify-ux", { recursive: true });
  const shot = (name) =>
    p.screenshot({ path: "/tmp/objectify-ux/" + name + ".png" });
  const press = (key) => p.keyboard.press(key);
  const head = (name) => p.locator('[data-move-section="' + name + '"]');
  const row = (id) => p.locator('aside [data-connect-id="' + id + '"]');
  const card = (id) =>
    p.locator('.react-flow__node [data-connect-id="' + id + '"]');
  const text = (name) => p.getByLabel(name, { exact: true });
  const title = (name) => p.getByTitle(name, { exact: true }).click();
  const section = (name) => p.locator('[data-section="' + name + '"]');
  const dialog = p.locator("dialog[open]");
  const panel = text("Object inspector");
  const edges = p.locator(".react-flow__edge");
  const drag = async (
    start,
    end,
    { key, cancel, screenshot, where = 0.5 } = {},
  ) => {
    const a = await start.boundingBox(),
      b = await end.boundingBox();
    await p.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    if (key) await p.keyboard.down(key);
    await p.mouse.down();
    await p.mouse.move(b.x + b.width / 2, b.y + b.height * where, {
      steps: 14,
    });
    if (screenshot) await shot(screenshot);
    if (cancel) await press("Escape");
    await p.mouse.up();
    if (key) await p.keyboard.up(key);
    await p.waitForTimeout(290);
  };
  const search = async (query, key = "Meta+Slash") => {
    await press(key);
    const field = dialog.locator("input[role=combobox]");
    await field.waitFor();
    assert.ok(await field.evaluate((el) => el === document.activeElement));
    await field.fill(query);
  };
  const run = async (query) => {
    await search(query);
    await press("Enter");
  };
  await p.goto(process.env.OBJECTIFY_URL ?? "http://localhost:5173");
  await exploreSample(p);
  await card(3).waitFor();
  await p.waitForTimeout(500);
  const count = await edges.count();
  assert.ok(count > 0);
  await head("Content").dblclick();
  const edit = text("Section name");
  await edit.fill("People");
  await press("Enter");
  await p.getByText("Section already exists", { exact: true }).waitFor();
  await edit.fill("Resources");
  await shot("rail-rename");
  await press("Enter");
  await section("Resources").waitFor();
  await section("Resources").locator("strong").dblclick();
  await edit.fill("Content");
  await press("Enter");
  await head("Content").waitFor();
  await row(3).press("F2");
  await text("Object name").fill("Discard this");
  await press("Escape");
  assert.equal(await row(3).innerText(), "File");
  await row(3).dblclick();
  await text("Object name").fill("Document");
  await press("Enter");
  assert.equal(await row(3).innerText(), "Document");
  await title("Undo");
  await drag(head("People"), head("Workspace"), { where: 0.1 });
  const first = p.locator("[data-move-section]").first();
  assert.equal(await first.getAttribute("data-move-section"), "People");
  await first.press("Alt+ArrowDown");
  assert.equal(await first.getAttribute("data-move-section"), "Workspace");
  await head("People").click();
  await row(4).waitFor({ state: "hidden" });
  await drag(row(3), head("People"));
  await p.locator('[data-group-name="People"] [data-connect-id="3"]').waitFor();
  await title("Undo");
  await p
    .locator('[data-group-name="Content"] [data-connect-id="3"]')
    .waitFor();
  await drag(row(3), row(4), { key: "Meta", cancel: true });
  assert.equal(await edges.count(), count);
  await drag(row(3), row(4), { key: "Meta", screenshot: "rail-wire" });
  await text("Relationship inspector").waitFor();
  assert.equal(await edges.count(), count + 1);
  await title("Undo");
  await p.waitForTimeout(380);
  const original = await card(2).boundingBox();
  await drag(card(2), card(3), { key: "Control" });
  await text("Relationship inspector").waitFor();
  assert.equal(await edges.count(), count + 1);
  await title("Undo");
  await p.waitForTimeout(360);
  assert.deepEqual(await card(2).boundingBox(), original);
  console.log("Rename, reorder, move, cancel, wire and undo passed");
  await search("", "Control+Slash");
  await shot("commands");
  await press("ArrowDown");
  assert.equal(
    await dialog.locator('[aria-selected="true"]').innerText(),
    "Add section",
  );
  await press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await search("missing result");
  await p.getByText("No results found").waitFor();
  await dialog.locator("input[role=combobox]").fill("file");
  await dialog.getByText(/A saved revision of a/).waitFor();
  assert.equal(await dialog.getByText("Member", { exact: true }).count(), 0);
  await shot("palette");
  await press("Enter");
  await panel.waitFor();
  assert.equal(
    await panel.getByLabel("Name", { exact: true }).inputValue(),
    "File",
  );
  await title("Expand details");
  await dialog.getByLabel("Name", { exact: true }).fill("File in draft");
  await run("Team");
  await dialog.getByRole("button", { name: "Back to File in draft" }).waitFor();
  await press("Alt+ArrowLeft");
  assert.equal(
    await dialog.getByLabel("Name", { exact: true }).inputValue(),
    "File in draft",
  );
  await dialog.getByLabel("Name", { exact: true }).fill("File");
  await press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await run("Add relationship");
  assert.equal(await dialog.getByLabel("From").inputValue(), "3");
  await dialog.getByRole("combobox", { name: /^To/ }).selectOption("4");
  await dialog.getByLabel("Label").fill("belongs to");
  await dialog.getByRole("button", { name: "Add relationship" }).click();
  await text("Relationship inspector").waitFor();
  await title("Undo");
  await run("Workspace stores File");
  await text("Relationship inspector").waitFor();
  await run("Sections");
  await p.getByRole("tab", { selected: true, name: /^Sections/ }).waitFor();
  assert.equal(
    await p.locator("tbody tr td input").first().inputValue(),
    "Workspace",
  );
  assert.equal(
    await p.locator("tbody tr").nth(1).locator("td input").first().inputValue(),
    "People",
  );
  await run("Actions");
  await p.getByRole("tab", { selected: true, name: /^Actions/ }).waitFor();
  await run("Team");
  await p.getByRole("tab", { selected: true, name: /^Objects/ }).waitFor();
  await panel.waitFor();
  await run("Content");
  await section("Content").waitFor();
  await run("Add object");
  await p.getByRole("dialog", { name: "New object" }).waitFor();
  await press("Escape");
  await press("/");
  assert.ok(
    await text("Search objects").evaluate(
      (el) => el === document.activeElement,
    ),
  );
  await p.setViewportSize({ width: 390, height: 844 });
  await p.getByRole("button", { name: "Search and commands" }).click();
  await dialog.locator("input[role=combobox]").waitFor();
  await shot("palette-mobile");
  await press("Escape");
  await shot("rail-mobile");
  for (const width of [320, 375, 481, 600, 800, 801, 1000, 1050, 1200, 1400]) {
    await p.setViewportSize({ width, height: 844 });
    const overflow = await p
      .locator("nav")
      .first()
      .evaluate((nav) => {
        const children = Array.from(nav.children).map((node) =>
          node.getBoundingClientRect(),
        );
        return children.some(
          (box, i) =>
            box.right > innerWidth || (i && box.left < children[i - 1].right),
        );
      });
    assert.ok(!overflow, "toolbar fits " + width);
  }
  assert.deepEqual(errors, []);
  console.log(
    "Command palette, record traversal, table navigation and mobile passed",
  );
} finally {
  await browser.close();
}
