import { exploreSample, readActiveModel } from "./sample.mjs";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  p.setDefaultTimeout(4000);
  const url = process.env.OBJECTIFY_URL ?? "http://localhost:5173";
  const modal = p.locator("dialog[open]");
  const path = modal.getByRole("navigation", { name: "Record path" });
  const arrows = path.getByRole("img", {
    name: "Breadcrumb relationship",
    exact: true,
  });
  const tooltip = path.getByRole("tooltip");
  const hoverLink = async (index, label) => {
    await arrows.nth(index).hover();
    assert.equal(await tooltip.textContent(), label);
  };
  const trail = () =>
    path
      .locator("span[title], button[aria-label^='Back to ']:visible")
      .allTextContents();
  const button = (name, scope = modal) =>
    scope.getByRole("button", { name, exact: true });
  const field = (name) => modal.getByLabel(name, { exact: true });
  const done = () => button("Done").click();
  const savedModel = async () => {
    await modal.getByText("Saved locally", { exact: true }).waitFor();
    return readActiveModel(p);
  };
  const name = () => field("Name").inputValue();
  const title = (name) => p.getByTitle(name, { exact: true }).first().click();
  const open = (label) =>
    p.locator("aside").getByText(label, { exact: true }).click();
  const shot = async (file) => {
    await p.mouse.move(5, 5);
    await p.waitForTimeout(250);
    await p.screenshot({ path: "/tmp/objectify-ux/" + file + ".png" });
  };
  const add = () => button("Add object", p).first().click();
  const tab = (name) =>
    p.getByRole("tab", { name: new RegExp("^" + name) }).click();
  await p.goto(url);
  await exploreSample(p);
  await p.locator(".react-flow__node").first().waitFor();
  await add();
  await shot("new-object");
  assert.equal(await name(), "");
  assert.deepEqual(
    await modal
      .locator("[data-group]")
      .evaluateAll((nodes) => nodes.map((n) => n.dataset.group)),
    ["fields", "actions", "views", "attributes", "roles", "related"],
  );
  for (const section of [
    "Attributes",
    "Actions",
    "Views",
    "Access",
    "Roles",
    "Related objects",
  ]) {
    assert.equal(await button(section).getAttribute("aria-expanded"), "true");
  }
  const items = (title) =>
    modal.getByRole("list", { name: title }).locator("li");
  assert.deepEqual(await items("Actions").allTextContents(), [
    "Create",
    "Read",
    "Update",
    "Delete",
    "Comment",
  ]);
  const positions = () =>
    items("Actions").evaluateAll((rows) =>
      rows.map((row) => {
        const { x, y, width, height } = row.getBoundingClientRect();
        return [x, y, width, height];
      }),
    );
  const undoEdit = button("Undo");
  const redoEdit = button("Redo");
  assert.ok(await undoEdit.isDisabled());
  assert.ok(await redoEdit.isDisabled());
  await field("Name").pressSequentially("Temporary");
  assert.equal((await savedModel()).objects.length, 11);
  await undoEdit.click();
  assert.equal(await name(), "");
  assert.ok(await undoEdit.isDisabled());
  await p.getByText("Saved locally", { exact: true }).waitFor();
  assert.equal((await readActiveModel(p)).objects.length, 10);
  await redoEdit.click();
  assert.equal(await name(), "Temporary");
  await undoEdit.click();
  const beforeEdit = await positions();
  await button("Read").click();
  assert.deepEqual(await positions(), beforeEdit);
  await shot("record-inline");
  await field("Action name").fill("Discard this much longer action name");
  assert.deepEqual(await positions(), beforeEdit);
  await field("Action name").press("Escape");
  await button("Read").waitFor();
  await button("Read").click();
  await field("Action name").fill("Read document details");
  await button("Update").click();
  assert.equal(await field("Action name").inputValue(), "Update");
  await field("Action name").press("Escape");
  await button("Read document details").waitFor();
  assert.ok(await redoEdit.isDisabled());
  await undoEdit.click();
  await button("Read").waitFor();
  await p.keyboard.press("Control+y");
  await button("Read document details").waitFor();
  await button("Add action").click();
  await field("New action").fill("Publish, Share");
  await field("New action").press("Enter");
  await button("Publish").click();
  await field("Action name").fill("Release");
  await field("Action name").press("Enter");
  await button("Remove action Share").click();
  await p.keyboard.press("Control+z");
  await button("Share").waitFor();
  await p.keyboard.press("Control+Shift+z");
  assert.equal(await button("Share").count(), 0);
  await button("Release").waitFor();
  await button("Add view").click();
  await field("New view").fill("Timeline");
  await field("New view").press("Enter");
  await button("Timeline").waitFor();
  assert.ok(await button("Done").isDisabled());
  assert.equal((await readActiveModel(p)).objects.length, 10);
  await field("Name").fill("Discard me");
  const mainPane = modal.locator("[data-scroll] > div").first();
  const wheelThrough = async (target) => {
    await target.hover();
    const before = await mainPane.evaluate((el) => el.scrollTop);
    await p.mouse.wheel(0, 90);
    await p.waitForFunction(
      (top) =>
        document.querySelector("dialog[open] [data-scroll] > div").scrollTop >
        top,
      before,
    );
  };
  await field("Definition").fill("A long definition.\n".repeat(22));
  assert.ok(
    await field("Definition").evaluate(
      (el) => el.scrollHeight <= el.clientHeight + 1,
    ),
  );
  await wheelThrough(field("Definition"));
  await field("Definition").fill("");
  await button("Add attribute").click();
  const newField = field("New attribute");
  for (let i = 0; i < 12; i++) {
    await newField.fill("Field " + i);
    await newField.press("Enter");
  }
  await newField.press("Escape");
  const tree = modal.getByRole("list", { name: "Attributes", exact: true });
  assert.ok(await tree.evaluate((el) => el.clientHeight >= el.scrollHeight));
  await wheelThrough(button("Field 3"));
  await button("Link or create").click();
  await wheelThrough(button("Link Workspace"));
  await field("Find or create object").fill("Temporary reference");
  await button("Add without a card").click();
  await button("Temporary reference").waitFor();
  assert.equal(await button("Open Temporary reference").count(), 0);
  await p.keyboard.press("Alt+ArrowUp");
  assert.equal(await name(), "Discard me");
  await button("Link or create").click();
  await field("Find or create object").fill("Also temporary");
  await button("Create and link “Also temporary”").click();
  assert.equal((await savedModel()).objects.length, 12);
  await done();
  await title("Undo");
  assert.equal(await p.locator(".react-flow__node").count(), 10);
  assert.ok(await p.getByTitle("Undo", { exact: true }).isDisabled());
  await p.waitForTimeout(380);
  await p.reload();
  await open("File");
  await title("Expand details");
  await shot("record");
  await field("Notes").pressSequentially("Local note");
  await field("Notes").press("ControlOrMeta+z");
  assert.ok((await field("Notes").inputValue()).length < "Local note".length);
  await field("Notes").press("ControlOrMeta+Shift+z");
  assert.equal(await field("Notes").inputValue(), "Local note");
  await undoEdit.click();
  assert.equal(await field("Notes").inputValue(), "");
  assert.ok(await undoEdit.isDisabled());
  await mainPane.evaluate((el) => (el.scrollTop = 0));
  await p.setViewportSize({ width: 1200, height: 620 });
  const offsets = () =>
    modal
      .locator("[data-scroll]")
      .evaluate((el) => [el, ...el.children].map((node) => node.scrollTop));
  const scrollPane = async (index) => {
    const pane = modal.locator("[data-scroll] > div").nth(index);
    await pane.hover({ position: { x: 8, y: 38 } });
    await p.mouse.wheel(0, 140);
    await p.waitForFunction(
      (i) =>
        document.querySelector("dialog[open] [data-scroll]").children[i]
          .scrollTop > 0,
      index,
    );
  };
  const top = await button("Close editor").boundingBox();
  const bottom = await button("Done").boundingBox();
  const heading = modal.locator("header strong");
  const identity = modal.locator('header [title="File"]');
  assert.equal(await heading.textContent(), "Edit object");
  await scrollPane(0);
  await identity.waitFor();
  assert.equal(await heading.textContent(), "Edit object");
  assert.equal(await identity.textContent(), "File");
  assert.equal(await identity.locator("svg").count(), 1);
  const label = await heading.boundingBox();
  assert.ok((await identity.boundingBox()).x > label.x + label.width);
  const mainScroll = await offsets();
  assert.equal(mainScroll[0], 0);
  assert.equal(mainScroll[2], 0);
  await scrollPane(1);
  const bothScroll = await offsets();
  assert.deepEqual(bothScroll.slice(0, 2), mainScroll.slice(0, 2));
  assert.deepEqual(await button("Close editor").boundingBox(), top);
  assert.deepEqual(await button("Done").boundingBox(), bottom);
  await shot("independent-scroll");
  await modal
    .locator("[data-scroll] > div")
    .first()
    .evaluate((el) => (el.scrollTop = 0));
  await identity.waitFor({ state: "detached" });
  await scrollPane(0);
  await identity.waitFor();
  await button("Open Workspace").click();
  await button("Back to File").click();
  assert.equal((await offsets())[2], bothScroll[2]);
  await identity.waitFor();
  await p.setViewportSize({ width: 1440, height: 900 });
  await modal
    .locator("[data-scroll] > div")
    .evaluateAll((nodes) => nodes.forEach((el) => (el.scrollTop = 0)));
  await button("Edit permissions for Viewer").click();
  const read = button("Viewer · Read");
  assert.equal(await read.getAttribute("aria-pressed"), "true");
  await read.click();
  assert.equal(await read.getAttribute("aria-pressed"), "false");
  await undoEdit.click();
  assert.equal(await read.getAttribute("aria-pressed"), "true");
  await redoEdit.click();
  assert.equal(await read.getAttribute("aria-pressed"), "false");
  await read.click();
  await shot("record-access");
  await button("Edit permissions for Viewer").click();
  assert.equal(await button("Find a record").count(), 0);
  assert.equal(await button("Isolate path").count(), 0);
  await button("Expand Metadata").click();
  await button("Date created").waitFor();
  await shot("record-attributes");
  await button("Toggle Metadata").click();
  assert.equal(await name(), "File");
  await button("Next object").click();
  assert.equal(await name(), "Team");
  await button("Previous object").click();
  assert.equal(await path.count(), 0);
  await button("Open Version").click();
  await button("Open Comment").click();
  await hoverLink(0, "File has Version");
  await p.screenshot({ path: "/tmp/objectify-ux/relationship-tip.png" });
  await p.keyboard.press("Escape");
  assert.equal(await tooltip.count(), 0);
  assert.equal(await name(), "Comment");
  await button("Back to File").click();
  await button("Open Shared link").click();
  await hoverLink(0, "File → Shared link");
  await button("Back to File").click();
  await button("Open Workspace").click();
  await button("Open Team").click();
  await button("Open Member").click();
  assert.deepEqual(await trail(), ["File", "Workspace", "Team", "Member"]);
  await hoverLink(0, "Workspace stores File");
  await hoverLink(1, "Workspace includes Team");
  await p.mouse.move(5, 5);
  assert.equal(await tooltip.count(), 0);
  await arrows.first().focus();
  assert.equal(await tooltip.textContent(), "Workspace stores File");
  await p.keyboard.press("Tab");
  assert.equal(await tooltip.count(), 0);
  await shot("record-path");
  await button("Open Permission").click();
  await p.setViewportSize({ width: 390, height: 844 });
  await button("Show earlier steps").click();
  await shot("mobile-trail");
  await button("Back to Team").click();
  assert.equal(await name(), "Team");
  await p.keyboard.press("Alt+ArrowLeft");
  assert.equal(await name(), "Workspace");
  await button("Open File").click();
  assert.equal(await path.count(), 0);
  await p.setViewportSize({ width: 1440, height: 900 });
  await field("Definition").fill(
    "A shared document with a history of revisions.",
  );
  await button("Open Workspace").click();
  await field("Notes").fill(
    "Review sharing settings before inviting external contributors.",
  );
  await button("Back to File").click();
  assert.equal(
    await field("Definition").inputValue(),
    "A shared document with a history of revisions.",
  );
  await button("Edit relationship with Workspace").click();
  await shot("expanded-link");
  await field("Relationship").fill("organizes");
  assert.ok((await savedModel()).links.some((l) => l.label === "organizes"));
  await hoverLink(0, "Workspace organizes File");
  assert.deepEqual(await trail(), ["File", "organizes"]);
  await button("Workspace").click();
  assert.deepEqual(await trail(), ["File", "organizes", "Workspace"]);
  await button("Go back").click();
  assert.equal(await field("Relationship").inputValue(), "organizes");
  await button("Back to File").click();
  await button("Link or create").click();
  await field("Relationship label").fill("has");
  await field("Find or create object").fill("Revision");
  await shot("create-linked");
  await button("Create and link “Revision”").click();
  await button("Open Revision").click();
  await field("Definition").fill("A draft revision");
  await button("Back to File").click();
  await undoEdit.click();
  assert.equal(await name(), "Revision");
  assert.equal(await field("Definition").inputValue(), "");
  await undoEdit.click();
  assert.equal(await name(), "File");
  assert.equal(await button("Open Revision").count(), 0);
  assert.ok(!(await savedModel()).objects.some((o) => o.name === "Revision"));
  await redoEdit.click();
  await button("Open Revision").waitFor();
  await redoEdit.click();
  assert.equal(await name(), "Revision");
  assert.equal(await field("Definition").inputValue(), "A draft revision");
  assert.ok(
    (await savedModel()).objects.some(
      (o) => o.name === "Revision" && o.definition === "A draft revision",
    ),
  );
  await button("Back to File").click();
  await done();
  await title("Show sidebar");
  await p.locator("aside").getByText("Revision", { exact: true }).waitFor();
  await title("Expand details");
  assert.equal(
    await field("Definition").inputValue(),
    "A shared document with a history of revisions.",
  );
  await button("Open Workspace").click();
  assert.equal(
    await field("Notes").inputValue(),
    "Review sharing settings before inviting external contributors.",
  );
  await button("Open in side panel").click();
  await p
    .getByRole("region", { name: "Object inspector" })
    .getByText("Workspace", { exact: true })
    .first()
    .waitFor();
  await title("Undo");
  assert.equal(
    await p.locator("aside").getByText("Revision", { exact: true }).count(),
    0,
  );
  await open("File");
  await title("Expand details");
  assert.notEqual(
    await field("Definition").inputValue(),
    "A shared document with a history of revisions.",
  );
  await field("Name").fill("Proposed name");
  await button("Edit relationship with Workspace").click();
  await button("Workspace").click();
  await button("Options for Proposed name").click();
  await button("Remove relationship").click();
  await p
    .getByRole("dialog", { name: "Remove relationship?" })
    .getByRole("button", { name: "Remove", exact: true })
    .click();
  assert.deepEqual(await trail(), ["Proposed name", "Workspace"]);
  assert.equal(await arrows.count(), 0);
  await button("Back to Proposed name").click();
  await button("Link or create").click();
  const secondLabel = "preserves an archived copy of this version";
  await field("Relationship label").fill(secondLabel);
  await button("Link Version").click();
  await button("Open Version").last().click();
  await hoverLink(0, "Proposed name " + secondLabel + " Version");
  await p.setViewportSize({ width: 360, height: 680 });
  await hoverLink(0, "Proposed name " + secondLabel + " Version");
  const tipRect = await tooltip.boundingBox();
  assert.ok(
    tipRect.x >= 0 && tipRect.x + tipRect.width <= 360 && tipRect.y >= 0,
  );
  await p.setViewportSize({ width: 1440, height: 900 });
  await button("Back to Proposed name").click();
  await button("Open Version").first().click();
  await hoverLink(0, "Proposed name has Version");
  await button("Back to Proposed name").click();
  await field("Name").press("Escape");
  await title("Close details");
  await title("Undo");
  assert.ok(await p.getByTitle("Undo", { exact: true }).isDisabled());
  await title("Show sidebar");
  await add();
  await field("Name").fill("Archive");
  await field("Section").selectOption({ label: "Content" });
  await field("Definition").fill("Where closed files go.");
  await button("Link or create").click();
  await field("Relationship label").fill("holds");
  await button("Link File").click();
  await field("Name").fill("");
  const stored = await savedModel();
  assert.ok(
    stored.objects.some(
      (o) => o.name === "Archive" && o.definition === "Where closed files go.",
    ),
  );
  assert.ok(stored.objects.every((o) => o.name.trim()));
  await p.reload();
  await open("Archive");
  await title("Expand details");
  assert.equal(
    await field("Definition").inputValue(),
    "Where closed files go.",
  );
  await button("Open File").click();
  await p.setViewportSize({ width: 390, height: 844 });
  await shot("mobile-record");
  await modal.locator("[data-scroll]").evaluate((el) => (el.scrollTop = 160));
  await identity.waitFor();
  assert.equal(await heading.textContent(), "Edit object");
  await shot("mobile-identity");
  assert.ok(
    await modal.evaluate((el) => {
      const [body, properties] = el.querySelector("[data-scroll]").children;
      return (
        properties.getBoundingClientRect().top >=
        body.querySelector('[aria-label="Notes"]').getBoundingClientRect()
          .bottom
      );
    }),
    "Properties must appear below the mobile form",
  );
  assert.ok(
    await modal.evaluate(
      (el) =>
        el.scrollWidth <= el.clientWidth &&
        el.querySelector("[data-scroll]").scrollWidth <=
          el.querySelector("[data-scroll]").clientWidth,
    ),
  );
  await button("Close editor").click();
  await title("Close details");
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.getByText("Table", { exact: true }).first().click();
  await tab("Objects");
  const query = p.getByLabel("Filter rows");
  await query.fill("File");
  const rows = p.locator("tr[data-row]");
  await rows.first().waitFor();
  const names = await rows
    .locator('input[aria-label="Name"]')
    .evaluateAll((els) => els.map((e) => e.value));
  assert.ok(names.length >= 2);
  await rows.first().hover();
  await rows
    .first()
    .getByTitle("Expand " + names[0], { exact: true })
    .click();
  await button("Next object").click();
  assert.equal(await name(), names[1]);
  await field("Notes").fill("Saved in the table");
  assert.ok(
    (await savedModel()).objects.some((o) => o.notes === "Saved in the table"),
  );
  await button("Close editor").click();
  assert.equal(await query.inputValue(), "File");
  await tab("Relationships");
  await p.getByTitle("Open relationship", { exact: true }).first().click();
  await title("Expand details");
  await field("Relationship").fill("includes");
  await done();
  assert.equal(
    await p.getByLabel("Relationship", { exact: true }).inputValue(),
    "includes",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Object autosave, navigation, linked records, relationship edits, mobile layout, undo and persistence passed",
  );
} finally {
  await b.close();
}
