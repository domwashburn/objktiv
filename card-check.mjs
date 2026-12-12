import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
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
  p.setDefaultTimeout(4000);
  await p.goto(process.env.OBJECTIFY_URL ?? "http://localhost:5173");
  const dialog = p.locator("dialog[open]");
  const card = (id) => p.locator('.react-flow__node[data-id="' + id + '"]');
  const file = card(3);
  const click = (name, scope = file) =>
    scope.getByRole("button", { name, exact: true }).click();
  const fill = (label, value, scope = dialog) =>
    scope.getByLabel(label, { exact: true }).fill(value);
  const shot = async (name) => {
    await p.mouse.move(5, 5);
    await p.waitForTimeout(300);
    await p.screenshot({ path: "/tmp/objectify-ux/" + name + ".png" });
  };
  const height = () => file.evaluate((el) => el.offsetHeight);
  const fold = (name) =>
    file
      .getByRole("button", { name, exact: true })
      .getAttribute("aria-expanded");
  const checkLayout = async () => {
    await p.waitForTimeout(250);
    const boxes = await p
      .locator(".react-flow__node")
      .evaluateAll((nodes) =>
        nodes.map((n) => n.getBoundingClientRect().toJSON()),
      );
    for (let i = 0; i < boxes.length; i++)
      for (let j = 0; j < i; j++) {
        const a = boxes[i],
          b = boxes[j];
        assert.ok(
          a.right <= b.left ||
            b.right <= a.left ||
            a.bottom <= b.top ||
            b.bottom <= a.top,
          "cards overlap",
        );
      }
  };
  await file.waitFor();
  await shot("canvas-groups");
  assert.equal(await height(), 190);
  await click("Actions");
  await click("Views");
  await shot("open-groups");
  assert.ok((await height()) > 190);
  await checkLayout();
  await click("Actions");
  await click("Views");
  assert.equal(await height(), 190);
  assert.ok(await p.getByTitle("Undo", { exact: true }).isDisabled());
  await click("Add action");
  await fill("New action", "Archive", file);
  await p.keyboard.press("Enter");
  await file.getByRole("button", { name: "Archive" }).waitFor();
  await click("Add view");
  await fill("New view", "Activity", file);
  await p.keyboard.press("Escape");
  assert.equal(await file.getByRole("button", { name: "Activity" }).count(), 0);
  await click("Add view");
  await fill("New view", "Timeline", file);
  await p.keyboard.press("Enter");
  await file.getByRole("button", { name: "Timeline" }).waitFor();
  await click("Add field");
  await fill("Field name", " name ");
  await fill("Value", "In review");
  await dialog.getByText(/built-in column/).waitFor();
  assert.ok(
    await dialog.getByRole("button", { name: "Add field" }).isDisabled(),
  );
  await fill("Field name", "Status");
  await click("Add field", dialog);
  await file.getByText("In review", { exact: true }).waitFor();
  await click("Add attribute");
  await fill("Attribute name", "Reviewer");
  await shot("card-new-reader");
  await click("Grant read", dialog);
  await file.getByText("Reviewer", { exact: true }).waitFor();
  await shot("card-groups");
  await checkLayout();
  const expanded = await file.boundingBox();
  const frame = await p.locator('[data-section="Content"]').boundingBox();
  const version = await card(6).boundingBox();
  assert.ok(expanded.y + expanded.height < 920);
  assert.ok(version.y > expanded.y + expanded.height);
  assert.ok(frame.y + frame.height > version.y + version.height);
  await click("Add field", card(2));
  await click("Status", dialog);
  await fill("Value", "Published");
  await click("Add field", dialog);
  await click("Attributes", card(2));
  assert.equal(await card(2).getByText("Reviewer", { exact: true }).count(), 0);
  await click("Add attribute", card(2));
  await click("Reviewer", dialog);
  await click("Grant read", dialog);
  await card(2).getByText("Reviewer", { exact: true }).waitFor();
  await p.getByTitle("Undo", { exact: true }).click();
  assert.equal(await card(2).getByText("Reviewer", { exact: true }).count(), 0);
  await p.getByText("Table", { exact: true }).first().click();
  await p.getByRole("columnheader", { name: /Status/ }).waitFor();
  await p.getByText("Diagram", { exact: true }).first().click();
  await file.waitFor();
  assert.equal(await fold("Views"), "true");
  await file.getByText("In review", { exact: true }).waitFor();
  await file.hover();
  await file.getByTitle("Expand File", { exact: true }).click();
  assert.equal(await dialog.getByLabel("Status").inputValue(), "In review");
  assert.ok(
    (await dialog.getByLabel("Actions", { exact: true }).inputValue()).includes(
      "Archive",
    ),
  );
  assert.ok(
    (await dialog.getByLabel("Views", { exact: true }).inputValue()).includes(
      "Timeline",
    ),
  );
  await click("Close editor", dialog);
  await p.reload();
  await file.waitFor();
  await click("Fields");
  await file.getByText("In review", { exact: true }).waitFor();
  await click("Add role", card(4));
  await dialog.getByLabel("Access by").selectOption("Attributes");
  await dialog.getByRole("alert").waitFor();
  await click("Reviewer", dialog);
  await click("Switch to attributes", dialog);
  await card(4).getByText("Reviewer", { exact: true }).waitFor();
  await p.getByTitle("Undo", { exact: true }).click();
  await click("Add role", card(4));
  await fill("Role name", "Auditor");
  await click("Grant read", dialog);
  await card(4).getByText("Auditor", { exact: true }).waitFor();
  await click("Edit permissions", card(4));
  await p.getByLabel("Auditor Read Team", { exact: true }).waitFor();
  assert.ok(
    await p.getByLabel("Auditor Read Team", { exact: true }).isChecked(),
  );
  assert.ok(
    !(await p.getByLabel("Auditor Read Member", { exact: true }).isChecked()),
  );
  assert.deepEqual(errors, []);
  console.log(
    "Card sections, layout, inline editing, shared fields, readers, undo and persistence passed",
  );
} finally {
  await browser.close();
}
