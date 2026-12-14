import { exploreSample } from "./sample.mjs";
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  p.setDefaultTimeout(3000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(process.env.OBJECTIFY_URL ?? "http://localhost:5173");
  await exploreSample(p);

  await p.locator('[data-section="Content"]').waitFor();
  await p.waitForTimeout(500);
  const transit = p.getByRole("button", { name: "Transit view" });
  assert.equal(await transit.getAttribute("aria-pressed"), "true");
  const stores = p.getByText("stores", { exact: true });
  await stores.hover();
  await p.locator('[data-route="active"]').waitFor();
  assert.equal(await p.locator('[data-trace="endpoint"]').count(), 2);
  await p.mouse.move(330, 180);
  await p.waitForTimeout(250);
  await p.screenshot({ path: "/tmp/transit-default.png" });
  await transit.click();
  assert.equal(await transit.getAttribute("aria-pressed"), "false");
  await transit.click();
  await p.mouse.dblclick(427, 235);
  const input = p.getByLabel("Object name", { exact: true });
  assert.equal(await input.inputValue(), "New object 1");
  await input.fill("Brief");
  await input.press("Enter");
  await p.mouse.dblclick(1250, 235);
  assert.equal(await input.inputValue(), "New object 2");
  await input.press("Escape");
  assert.equal(await p.locator(".react-flow__node").count(), 11);
  const first = p.locator(".react-flow__node").filter({ hasText: "Brief" });
  await first.locator("strong").dblclick();
  await input.fill("Proposal");
  await input.press("Enter");
  const node = p.locator(".react-flow__node").filter({ hasText: "Proposal" });
  await node.locator("p").dblclick();
  const definition = p.getByLabel("definition", { exact: true });
  await definition.fill("Approval draft");
  await definition.press("Enter");
  await node.getByText("Approval draft").waitFor();
  await p.getByText("stores", { exact: true }).dblclick();
  const label = p.getByLabel("Relationship label");
  await label.fill("owns");
  await label.press("Enter");
  await p.getByText("owns", { exact: true }).waitFor();
  await p.getByText("File management", { exact: true }).click();
  const data = [
    "kind,id,name,x,y,source,target",
    "object,a,Left,0,0,,",
    "object,b,Right,620,0,,",
    "link,c,,,,a,b",
  ].join("\n");
  await p.locator("input[type=file]").setInputFiles({
    name: "edge.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(data),
  });
  await p.waitForTimeout(620);
  const edge = p.locator(".react-flow__edge-interaction");
  const path = await edge.getAttribute("d");
  const portFaces = () =>
    p
      .locator("[data-station] circle")
      .evaluateAll((circles) =>
        circles.map((circle) =>
          circle.parentElement.getAttribute("data-station"),
        ),
      );
  assert.deepEqual(await portFaces(), ["right", "left"]);
  assert.equal(await p.locator("[data-station] line").count(), 0);
  assert.ok(
    await p.locator(".react-flow__edge-path").getAttribute("marker-end"),
  );
  assert.equal(path.match(/L/g)?.length, 1);
  const box = await edge.boundingBox();
  await p.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await label.fill("requires");
  await label.press("Enter");
  await p.getByText("requires", { exact: true }).waitFor();
  const left = p.locator('.react-flow__node[data-id="a"]');
  const right = p.locator('.react-flow__node[data-id="b"]');
  const r = await right.boundingBox(),
    l = await left.boundingBox();
  await p.mouse.move(r.x + 32, r.y + 25);
  await p.mouse.down();
  await p.mouse.move(r.x + 30, r.y + 26);
  await p.mouse.move(l.x + 35, l.y + 25 + (312 * l.width) / 284, { steps: 18 });
  await p.waitForTimeout(120);
  const vertical = await edge.boundingBox();
  assert.deepEqual(await portFaces(), ["bottom", "top"]);

  assert.ok(
    vertical.height > 25 && vertical.width < 2,
    "snap and switch to vertical ports",
  );
  await p.mouse.up();
  await p.getByText("Imported model", { exact: true }).click();
  await p.locator("input[type=file]").setInputFiles({
    name: "obstacle.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      data.replace("620,0", "740,0") + "\nobject,d,Obstacle,370,0,,",
    ),
  });
  await p.waitForTimeout(650);
  const obstructed = await edge.evaluate((path) => {
    const len = path.getTotalLength();
    for (let i = 0; i < len; i++) {
      const { x, y } = path.getPointAtLength(i);
      if (x >= 370 && x <= 654 && y >= 0 && y <= 242) return true;
    }
    return false;
  });
  assert.equal(obstructed, false, "edge crosses obstacle");
  await p.getByText("Imported model", { exact: true }).click();
  const hub = [data.split("\n")[0], "object,hub,Hub,1440,480,,"];
  for (let i = 0; i < 9; i++)
    hub.push(
      "object,n" + i + ",Branch " + i + "," + i * 360 + ",0,,",
      "link,e" + i + ",,,,n" + i + ",hub",
    );
  await p.locator("input[type=file]").setInputFiles({
    name: "hub.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(hub.join("\n")),
  });
  await p.waitForTimeout(650);
  assert.equal(await p.locator('[data-station="top"]').count(), 9);
  const terminals = await edge.evaluateAll((paths) =>
    paths.map((path) => path.getPointAtLength(path.getTotalLength()).x),
  );
  assert.equal(new Set(terminals).size, 9);
  assert.deepEqual(
    terminals,
    terminals.slice().sort((a, b) => a - b),
  );
  await p.screenshot({ path: "/tmp/transit.png" });
  assert.equal(terminals[1] - terminals[0], 14);
  await p.getByText("Imported model", { exact: true }).click();
  const crowded = [
    data.split("\n")[0],
    "object,a,Team,0,0,,",
    "object,b,Project,330,0,,",
    "object,c,Member,0,320,,",
    "object,d,Item,330,320,,",
    "object,e,Comment,-65,665,,",
    "object,f,Download,252,665,,",
    "object,g,File,-400,320,,",
    "link,l1,,,,a,c",
    "link,l2,,,,b,d",
    "link,l3,,,,b,d",
    "link,l4,,,,b,f",
    "link,l5,,,,d,f",
    "link,l6,,,,g,f",
    "link,l7,,,,c,e",
    "link,l8,,,,g,e",
  ];
  await p.locator("input[type=file]").setInputFiles({
    name: "crowded.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(crowded.join("\n")),
  });
  await p.waitForTimeout(650);
  await p.screenshot({ path: "/tmp/crowded.png" });
  const lines = await edge.evaluateAll((paths) =>
    paths.map((p) => p.getAttribute("d")),
  );
  // Measure clearance along the actual curves instead of assuming a fixed row.
  const conflict = await edge.evaluateAll((paths) => {
    const bypass = paths[3],
      track = paths[5];
    const length = bypass.getTotalLength();
    for (let step = 0; step <= length; step++) {
      if (track.isPointInStroke(bypass.getPointAtLength(step))) return true;
    }
    return false;
  });
  assert.equal(conflict, false, "bypass crosses the neighboring track");
  assert.ok(
    lines.slice(1, 3).every((line) => !/[AQ]/.test(line)),
    "parallel bundle should be straight",
  );
  await p.getByText("Imported model", { exact: true }).click();
  const turns = [
    data.split("\n")[0],
    "object,h,Hub,640,0,,",
    "object,a,Outer left,0,360,,",
    "object,b,Inner left,320,382,,",
    "object,c,Right,960,360,,",
    "link,t1,,,,h,a",
    "link,t2,,,,h,b",
    "link,t3,,,,h,c",
  ];
  await p.locator("input[type=file]").setInputFiles({
    name: "turns.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(turns.join("\n")),
  });
  await p.waitForTimeout(650);
  const arcs = await edge.evaluateAll((paths) =>
    paths.slice(0, 3).map((path) => {
      const d = path.getAttribute("d");
      const numbers = d.match(/-?[0-9.]+/g).map(Number);
      const [x, , , y, r] = numbers;
      return { center: [x - r, y], r };
    }),
  );
  assert.deepEqual(arcs[0].center, arcs[1].center);
  assert.equal(arcs[1].r - arcs[0].r, 14);
  assert.equal(arcs[1].r, arcs[2].r, "mirrored fork radius");
  assert.equal(arcs[1].center[1], arcs[2].center[1], "mirrored fork tangent");
  const arrowWidth = await p
    .locator(".react-flow__arrowhead .arrowclosed")
    .first()
    .evaluate((poly) => {
      const marker = poly.closest("marker");
      return (
        (poly.getBBox().height * marker.markerWidth.baseVal.value) /
        marker.viewBox.baseVal.height
      );
    });
  assert.ok(
    arrowWidth >= 13,
    "normal arrowheads should be at least 13 units wide",
  );
  await p.screenshot({ path: "/tmp/bends.png" });
  // Three left turns with only 48 units for the last S-bend, and a
  // fourth lane whose default elbow is well below the others.
  await p.getByText("Imported model", { exact: true }).click();
  const extreme = [
    data.split("\n")[0],
    "object,h,Hub,660,0,,",
    "object,a,A,-30,390,,",
    "object,b,B,298,390,,",
    "object,c,File,619,390,,",
    "object,d,D,986,710,,",
    "link,t1,,,,h,a",
    "link,t2,,,,h,b",
    "link,t3,,,,h,c",
    "link,t4,,,,h,d",
  ];
  await p.locator("input[type=file]").setInputFiles({
    name: "split.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(extreme.join("\n")),
  });
  await p.waitForTimeout(650);
  await p.screenshot({ path: "/tmp/extreme.png" });
  const split = await edge.evaluateAll((paths) =>
    paths.map((path) => {
      const [x, , , y, r] = path
        .getAttribute("d")
        .match(/-?[0-9.]+/g)
        .map(Number);
      return { x, y, r };
    }),
  );
  assert.equal(split.length, 4);
  assert.deepEqual(
    split.map((t) => t.y),
    Array(4).fill(split[0].y),
    "all fork tangents should align",
  );
  assert.equal(split[0].r + 14, split[1].r);
  assert.equal(split[1].r + 14, split[2].r);
  assert.equal(split[2].r, split[3].r);
  assert.deepEqual(errors, []);
  console.log("Editing and connector tests passed");
} finally {
  await browser.close();
}
