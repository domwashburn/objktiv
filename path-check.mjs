import { exploreSample } from "./sample.mjs";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "@playwright/test";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  p.on("console", (e) => {
    if (e.type() === "error") errors.push(e.text());
  });
  p.setDefaultTimeout(4500);
  const press = (key) => p.keyboard.press(key);
  const path = p.locator('dialog[open][aria-label="Isolate path"]');
  const nodes = path.locator(".react-flow__node");
  const edges = path.locator(".react-flow__edge");
  const shot = async (name) => {
    await p.mouse.move(3, 3);
    await p.waitForTimeout(220);
    await p.screenshot({ path: "/tmp/objectify-ux/" + name + ".png" });
  };
  const button = (name, scope = path) =>
    scope.getByRole("button", { name, exact: true });
  const verify = async (ids, count) => {
    await nodes.first().waitFor();
    if (count) await edges.first().waitFor();
    assert.deepEqual(
      (await nodes.evaluateAll((row) => row.map((r) => r.dataset.id))).sort(),
      ids.split(" ").sort(),
    );
    assert.equal(await edges.count(), count);
  };
  await mkdir("/tmp/objectify-ux", { recursive: true });
  await p.goto(process.env.OBJECTIFY_URL ?? "http://localhost:5173");
  await exploreSample(p);
  await p.locator(".react-flow__node").first().waitFor();
  await p.getByTitle("Filter by Content").click();
  await p.locator("aside").getByText("Version", { exact: true }).click();
  const inspector = p.getByLabel("Object inspector");
  await inspector.waitFor();
  await p.waitForTimeout(450);
  const transform = () =>
    p
      .locator(".react-flow__viewport")
      .first()
      .evaluate((e) => e.style.transform);
  const initial = await transform();
  await press("Meta+Shift+i");
  await verify("1 3 6 8", 3);
  await shot("isolate-version");
  await path.getByTitle("File", { exact: true }).click();
  await verify("1 3 5 6 8 10", 5);
  await shot("isolate-file");
  await path.getByTitle("Workspace", { exact: true }).click();
  await verify("1 2 3 4 5 6 7 8 9 10", 11);
  await shot("isolate-workspace");
  await button("Back to previous path").click();
  await path.getByTitle("allows", { exact: true }).click();
  await verify("1 2 3 5 10", 5);
  await shot("isolate-link");
  await press("Escape");
  await path.waitFor({ state: "hidden" });
  assert.equal(await transform(), initial);
  assert.equal(await p.locator(".react-flow__node").count(), 3);
  await inspector.waitFor();
  assert.ok(await p.getByTitle("Undo", { exact: true }).isDisabled());

  // The editor can be on a different record from the underlying inspector.
  await p.getByTitle("Expand details", { exact: true }).click();
  const editor = p.locator('dialog[aria-label="Edit object"]');
  await button("Open File", editor).click();
  const field = editor.getByLabel("Name", { exact: true });
  await field.fill("Draft file");
  await press("Control+Shift+i");
  await verify("1 3 5 6 8 10", 5);
  await path.locator('button[aria-current][title="Draft file"]').waitFor();
  await press("Control+Shift+i");
  await path.waitFor({ state: "hidden" });
  assert.equal(await field.inputValue(), "Draft file");
  assert.ok(await field.evaluate((e) => e === document.activeElement));
  await button("Cancel", editor).click();
  assert.ok(await p.getByTitle("Undo", { exact: true }).isDisabled());
  await p.getByTitle("Close details").click();
  await p.getByTitle("Clear filters").click();
  await press("Meta+Shift+i");
  const chooser = p.getByRole("combobox", { name: "Isolate path" });
  await chooser.fill("Member writes Comment");
  await press("Enter");
  await verify("1 4 7 8", 3);
  await button("Exit isolate path").click();

  await p.getByRole("link", { name: "Table" }).click();
  await p.getByRole("tab", { name: /^Relationships/ }).click();
  const label = p.locator('tr[data-row="l6"] [aria-label="Label"]');
  await label.focus();
  await press("Meta+Shift+i");
  await verify("1 3 6 8", 3);
  await path.locator('[data-highlight="true"][title="has"]').waitFor();
  await press("Escape");
  assert.ok(await label.evaluate((e) => e === document.activeElement));
  await p.locator('tr[data-row="l6"] [title="Open relationship"]').click();
  const line = p.getByLabel("Relationship inspector");
  await button("Isolate path", line).click();
  await verify("1 3 6 8", 3);
  await press("Escape");
  await press("Meta+/");
  await p
    .getByRole("combobox", { name: "Search and commands" })
    .fill("Isolate path");
  await press("Enter");
  await verify("1 3 6 8", 3);
  await p.setViewportSize({ width: 360, height: 700 });
  await shot("isolate-mobile");
  assert.ok(
    await nodes.evaluateAll((cards) =>
      cards.every((e) => {
        const r = e.getBoundingClientRect();
        return (
          r.x >= 0 &&
          r.right <= innerWidth &&
          r.y >= 58 &&
          r.bottom < innerHeight - 50
        );
      }),
    ),
  );
  await press("Escape");
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.getByTitle("Close details").click();
  await p.getByText("File management", { exact: true }).click();
  const csv = [
    "kind,id,name,source,target,label,direction",
    ...["a", "b", "c", "d", "e", "f", "g", "h", "z"].map(
      (key) => "object," + key + "," + key.toUpperCase() + ",,,,",
    ),
    "link,ab,,a,b,starts,Forward",
    "link,cb,,c,b,passes,Reverse",
    "link,bc,,b,c,parallel,Forward",
    "link,bd,,b,d,sibling,Forward",
    "link,ec,,e,c,sibling2,Forward",
    "link,cf,,c,f,shares,Both",
    "link,gf,,g,f,connects,None",
    "link,gh,,g,h,continues,Forward",
    "link,hf,,h,f,returns,Forward",
  ].join("\n");
  await p
    .locator("input[type=file]")
    .setInputFiles({
      name: "paths.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });
  await p.locator('tr[data-row="a"]').waitFor();
  await p.getByRole("tab", { name: /^Relationships/ }).click();
  await p.locator('tr[data-row="cb"] [title="Open relationship"]').click();
  await button("Isolate path", line).click();
  await verify("a b c f g h", 6);
  await shot("isolate-cycle");
  await path.locator('button[title="passes"][data-highlight="true"]').waitFor();
  await path.getByTitle("B", { exact: true }).click();
  await verify("a b c d f g h", 8);
  await press("Alt+ArrowLeft");
  await verify("a b c f g h", 6);
  await press("Meta+Shift+i");
  await p.getByTitle("Close details").click();
  await p.getByRole("tab", { name: /^Objects/ }).click();
  await p.locator('tr[data-row="z"] [title="Open details"]').click();
  await button("Isolate path", inspector).click();
  await verify("z", 0);
  await path.getByText("No relationships yet").waitFor();
  await press("Escape");
  assert.deepEqual(errors, []);
  console.log(
    "Isolate path traversal, drafts, table, keyboard, filtering, cycles and direction passed",
  );
} finally {
  await browser.close();
}
