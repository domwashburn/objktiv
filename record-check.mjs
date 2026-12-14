import { exploreSample } from "./sample.mjs";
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
  const save = () => button("Save changes").click();
  const create = () => button("Create object").click();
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
  assert.equal(
    await field("Actions").inputValue(),
    "Create, Read, Update, Delete, Comment",
  );
  assert.ok(await button("Create object").isDisabled());
  await field("Name").fill("Discard me");
  await p.keyboard.press("Alt+ArrowUp");
  assert.equal(await name(), "Discard me");
  await button("Link or create").click();
  await field("Find or create object").fill("Also temporary");
  await button("Create and link “Also temporary”").click();
  await button("Cancel").click();
  assert.equal(await p.locator(".react-flow__node").count(), 10);
  assert.ok(await p.getByTitle("Undo", { exact: true }).isDisabled());
  await p.waitForTimeout(380);
  await p.reload();
  await open("File");
  await title("Expand details");
  await shot("record");
  assert.equal(await name(), "File");
  await button("Next object").click();
  assert.equal(await name(), "Team");
  await button("Previous object").click();
  assert.equal(await path.count(), 0);
  await button("Open Version").click();
  await button("Open Comment").click();
  await hoverLink(0, "has");
  await p.screenshot({ path: "/tmp/objectify-ux/relationship-tip.png" });
  await p.keyboard.press("Escape");
  assert.equal(await tooltip.count(), 0);
  assert.equal(await name(), "Comment");
  await button("Back to File").click();
  await button("Open Shared link").click();
  await hoverLink(0, "Unlabeled relationship");
  await button("Back to File").click();
  await button("Open Workspace").click();
  await button("Open Team").click();
  await button("Open Member").click();
  assert.deepEqual(await trail(), ["File", "Workspace", "Team", "Member"]);
  await hoverLink(0, "stores");
  await hoverLink(1, "includes");
  await p.mouse.move(5, 5);
  assert.equal(await tooltip.count(), 0);
  await arrows.first().focus();
  assert.equal(await tooltip.textContent(), "stores");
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
  await hoverLink(0, "organizes");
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
  await save();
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
  await hoverLink(0, secondLabel);
  await p.setViewportSize({ width: 360, height: 680 });
  await hoverLink(0, secondLabel);
  const tipRect = await tooltip.boundingBox();
  assert.ok(
    tipRect.x >= 0 && tipRect.x + tipRect.width <= 360 && tipRect.y >= 0,
  );
  await p.setViewportSize({ width: 1440, height: 900 });
  await button("Back to Proposed name").click();
  await button("Open Version").first().click();
  await hoverLink(0, "has");
  await button("Back to Proposed name").click();
  await button("Cancel").click();
  assert.ok(await p.getByTitle("Undo", { exact: true }).isDisabled());
  await title("Close details");
  await title("Show sidebar");
  await add();
  await field("Name").fill("Archive");
  await field("Section").selectOption({ label: "Content" });
  await field("Definition").fill("Where closed files go.");
  await button("Link or create").click();
  await field("Relationship label").fill("holds");
  await button("Link File").click();
  await create();
  await p.locator("aside").getByText("Archive", { exact: true }).waitFor();
  await title("Close details");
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
  await field("Notes").fill("Discarded");
  await button("Close editor").click();
  await button("Discard").click();
  assert.equal(await query.inputValue(), "File");
  await tab("Relationships");
  await p.getByTitle("Open relationship", { exact: true }).first().click();
  await title("Expand details");
  await field("Relationship").fill("includes");
  await save();
  assert.equal(
    await p.getByLabel("Relationship", { exact: true }).inputValue(),
    "includes",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Object drafts, navigation, linked records, relationship edits, mobile layout, undo and persistence passed",
  );
} finally {
  await b.close();
}
