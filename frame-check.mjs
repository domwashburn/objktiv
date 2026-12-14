import { exploreSample } from "./sample.mjs";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const p = await browser.newPage({ viewport: { width: 1560, height: 1080 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(4000);
  await mkdir("/tmp/objectify-ux", { recursive: true });
  await p.goto(process.env.OBJECTIFY_URL ?? "http://localhost:5173");
  await exploreSample(p);
  const frame = (name) => p.locator('[data-section="' + name + '"]');
  const card = (id) => p.locator('.react-flow__node[data-id="' + id + '"]');
  const group = (id, name) =>
    p.locator(
      '[data-group-name="' + name + '"] [data-connect-id="' + id + '"]',
    );
  const click = (id, label) =>
    card(id).getByRole("button", { name: label, exact: true }).click();
  const shot = (name) =>
    p.screenshot({ path: "/tmp/objectify-ux/" + name + ".png" });
  const settle = () => p.waitForTimeout(280);
  const undo = async () => {
    await p.getByTitle("Undo", { exact: true }).click();
    await settle();
  };
  const dimensions = (el) =>
    el.evaluate((e) => [e.offsetWidth, e.offsetHeight]);
  const contains = async (name, ...ids) => {
    const f = await frame(name).boundingBox();
    for (const id of ids) {
      const r = await card(id).boundingBox();
      const pad = r.width / 284;
      const margins = [
        r.x - f.x,
        f.x + f.width - r.x - r.width,
        r.y - f.y,
        f.y + f.height - r.y - r.height,
      ];
      assert.ok(
        margins.every((n, i) => n >= (i === 2 ? 58 : 30) * pad - 1.1),
        JSON.stringify({ name, id, margins, pad }),
      );
    }
  };
  const drag = async (id, dx, dy) => {
    const r = await card(id).boundingBox();
    const z = r.width / 284;
    const x = r.x + z * 66,
      y = r.y + z * 22;
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x + Math.sign(dx) * 2, y + Math.sign(dy));
    await p.mouse.move(x + dx * z, y + dy * z, { steps: 15 });
    await p.waitForTimeout(100);
  };
  const release = async () => {
    await p.mouse.up();
    await settle();
  };
  await card(5).waitFor();
  await p.getByTitle("Filter by Sharing").click();
  await p.waitForTimeout(650);
  const sharing = frame("Sharing");
  const base = await dimensions(sharing);
  const panels = ["Actions", "Views", "Access", "Roles"];
  for (const panel of panels) {
    const before = await dimensions(sharing);
    await click(5, panel);
    await settle();
    await contains("Sharing", 5, 9);
    assert.ok((await dimensions(sharing))[1] > before[1]);
  }
  await p.getByTitle("Fit diagram", { exact: true }).click();
  await p.waitForTimeout(520);
  await contains("Sharing", 5, 9);
  await p.mouse.move(10, 10);
  await shot("frame-expanded");
  for (const panel of panels) await click(5, panel);
  await settle();
  assert.deepEqual(await dimensions(sharing), base);
  assert.ok(await p.getByTitle("Undo", { exact: true }).isDisabled());
  await card(9).getByTitle("Toggle details").click();
  await settle();
  await contains("Sharing", 5, 9);
  assert.ok((await dimensions(sharing))[1] < base[1]);
  await undo();
  const load = async (rows) => {
    await p.locator("nav button[aria-expanded]").first().click();
    await p.locator("input[type=file]").setInputFiles({
      name: "groups.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(["id,name,section,x,y", ...rows].join("\n")),
    });
    await p.waitForTimeout(640);
  };
  // Imported positions force collision handling to displace the second card.
  await load(["a,File,Content,0,0", "b,Version,Content,0,125"]);
  await contains("Content", "a", "b");
  await click("a", "Actions");
  await settle();
  await contains("Content", "a", "b");
  await load([
    "a,File,Content,0,0",
    "b,Version,Content,0,280",
    "c,Team,People,740,0",
    "d,Member,People,740,560",
  ]);
  const content = frame("Content");
  const start = await dimensions(content);
  await drag("b", 0, -32);
  assert.ok((await dimensions(content))[1] < start[1] - 20);
  await release();
  await contains("Content", "a", "b");
  assert.ok((await dimensions(content))[1] < start[1] - 20);
  await undo();
  assert.deepEqual(await dimensions(content), start);
  await click("a", "Views");
  await settle();
  const tall = await dimensions(content);
  await drag("b", 195, 40);
  await contains("Content", "a", "b");
  await shot("frame-drag");
  await release();
  await group("b", "Content").waitFor();
  await contains("Content", "a", "b");
  const wider = await dimensions(content);
  assert.ok(
    wider[0] > tall[0] + 180 && wider[1] > tall[1] + 30,
    JSON.stringify({ wider, tall }),
  );
  await drag("b", -195, -40);
  await release();
  const returned = await dimensions(content);
  // Pointer positions round to screen pixels at fractional zoom.
  assert.ok(returned.every((n, i) => Math.abs(n - tall[i]) < 2));
  await click("a", "Views");
  await settle();
  assert.ok(
    (await dimensions(content)).every((n, i) => Math.abs(n - start[i]) < 2),
  );
  await drag("b", 395, 0);
  await card("b").getByText("Unassigned", { exact: true }).waitFor();
  await release();
  await group("b", "").waitFor();
  assert.equal((await dimensions(content))[1], 330);
  await undo();
  await drag("b", 740, 0);
  await card("b").getByText("Move to People", { exact: true }).waitFor();
  await release();
  await group("b", "People").waitFor();
  await contains("People", "b", "c", "d");
  await undo();
  await drag("b", -60, 40);
  await release();
  await contains("Content", "a", "b");
  const saved = await dimensions(content);
  await p.reload();
  await content.waitFor();
  await settle();
  assert.deepEqual(await dimensions(content), saved);
  await contains("Content", "a", "b");
  assert.deepEqual(errors, []);
  console.log(
    "Frame expansion, collision, live dragging, transfers, undo and persistence passed",
  );
} finally {
  await browser.close();
}
