import { exploreSample } from "./sample.mjs";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (e) => {
    if (e.type() === "error") errors.push(e.text());
  });
  p.setDefaultTimeout(4000);
  await p.goto(process.env.OBJECTIFY_URL ?? "http://localhost:5173");
  await exploreSample(p);
  const nodes = p.locator(".react-flow__node");
  const workspace = nodes.filter({ hasText: "Workspace" }).first();
  await workspace.waitFor();
  await p.getByTitle("Filter by Workspace").click();
  await p.waitForTimeout(650);
  const rect = await workspace.boundingBox();
  const start = {
    x: rect.x + rect.width * 0.27,
    y: rect.y + rect.height * 0.3,
  };
  await p.mouse.move(start.x, start.y);
  await p.mouse.down();
  // Drag relative to the rendered card, since fitting a single group zooms in.
  await p.mouse.move(start.x + rect.width * 0.7, start.y, { steps: 24 });
  await p
    .locator('[data-section="Workspace"][data-destination="true"]')
    .waitFor();
  await p.mouse.move(start.x + rect.width * 0.95, start.y, { steps: 10 });
  await workspace.getByText("Unassigned", { exact: true }).waitFor();
  await p.waitForTimeout(150);

  assert.equal(await nodes.count(), 1, "Filtered drag must stay mounted");
  await p.mouse.up();
  await p.waitForTimeout(300);
  assert.equal(await nodes.count(), 10);
  await p.getByTitle("Undo", { exact: true }).click();
  await p.getByText("File management", { exact: true }).click();
  const csv = [
    "id,name,x,y",
    ...Array.from({ length: 16 }, (_, i) =>
      [i + 1, "Card " + (i + 1), Math.floor(i / 4) * 350, (i % 4) * 120].join(
        ",",
      ),
    ),
  ].join("\n");
  await p.locator("input[type=file]").setInputFiles({
    name: "dense.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  });
  await p.waitForTimeout(650);
  const assertSeparated = async () => {
    const boxes = await nodes.evaluateAll((list) =>
      list.map((n) => {
        const r = n.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      }),
    );
    assert.equal(boxes.length, 16);
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i];
      assert.ok(a.w > 0 && a.h > 0);
      for (const b of boxes.slice(i + 1)) {
        const gap = (a.w / 284) * 30;
        assert.ok(
          a.x + a.w + gap <= b.x ||
            b.x + b.w + gap <= a.x ||
            a.y + a.h + gap <= b.y ||
            b.y + b.h + gap <= a.y,
          JSON.stringify([a, b]),
        );
      }
    }
  };
  await assertSeparated();
  for (const title of [
    "Zoom in",
    "Zoom in",
    "Zoom in",
    "Zoom in",
    "Zoom out",
    "Zoom out",
    "Zoom out",
    "Zoom out",
  ]) {
    await p.getByTitle(title, { exact: true }).click();
    await p.waitForTimeout(150);
    await assertSeparated();
  }
  assert.equal(await nodes.locator("p").count(), 0);
  await p.getByRole("button", { name: /^\d+%$/ }).click();
  await p.waitForTimeout(200);
  assert.equal(await nodes.locator("p").count(), 16);
  await assertSeparated();
  for (let i = 0; i < 2; i++) {
    await p.getByTitle("Collapse or expand all").click();
    await p.waitForTimeout(100);
    await assertSeparated();
  }
  const viewport = p.locator(".react-flow__viewport");
  const transform = await viewport.evaluate((n) => n.style.transform);
  const card = nodes.nth(5);
  const r = await card.boundingBox();
  await p.mouse.move(r.x + 26, r.y + 25);
  await p.mouse.down();
  await p.mouse.move(r.x + 376, r.y + 25, { steps: 40 });
  assert.equal(await nodes.count(), 16);
  await p.mouse.up();
  await p.waitForTimeout(200);
  await assertSeparated();
  assert.equal(await viewport.evaluate((n) => n.style.transform), transform);
  assert.deepEqual(errors, []);
  console.log("Canvas drag, zoom, collapse and collision checks passed");
} finally {
  await browser.close();
}
