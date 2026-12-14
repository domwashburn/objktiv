import { exploreSample } from "./sample.mjs";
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
  await exploreSample(p);
  const dialog = p.locator("dialog[open]");
  const card = (id) => p.locator('.react-flow__node[data-id="' + id + '"]');
  const file = card(3);
  const defaults = ["Create", "Read", "Update", "Delete", "Comment"];
  const original = ["Upload", "Edit", "Share", ...defaults];
  const click = (name, scope = file) =>
    scope.getByRole("button", { name, exact: true }).click();
  const fill = (label, value, scope = dialog) =>
    scope.getByLabel(label, { exact: true }).fill(value);
  const row = (name, scope = file) =>
    scope.getByRole("button", { name, exact: true });
  const undo = () => p.getByTitle("Undo", { exact: true }).click();
  const picker = p.locator("[popover]:popover-open");
  const names = (group, scope = file) =>
    scope
      .getByRole("list", { name: group, exact: true })
      .locator(
        group === "Actions" ? 'li > button[title="Edit action name"]' : "li",
      )
      .allTextContents();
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
  assert.equal(await height(), 242);
  await click("Actions");
  assert.deepEqual(await names("Actions"), original);
  await click("Views");
  await shot("open-groups");
  assert.ok((await height()) > 242);
  await checkLayout();
  const alignment = await file
    .locator('[data-group="actions"]')
    .evaluate((group) => {
      const list = group.querySelector("ul");
      const { x, width } = list.getBoundingClientRect();
      const icon = group.querySelector("button svg + svg");
      const rule = getComputedStyle(list.querySelector("li + li"), "::before");
      return {
        icon: ((icon.getBoundingClientRect().x - x) * list.offsetWidth) / width,
        left: parseFloat(rule.left),
        right: parseFloat(rule.right),
      };
    });
  assert.ok(Math.abs(alignment.icon - alignment.left) < 0.5);
  assert.equal(alignment.right, 0);
  const handle = row("Reorder Upload");
  assert.equal(
    await handle.evaluate((el) => getComputedStyle(el).opacity),
    "0",
  );
  await handle.hover();
  await p.waitForTimeout(150);
  assert.equal(
    await handle.evaluate((el) => getComputedStyle(el).opacity),
    "1",
  );
  const dest = await row("Reorder Share").boundingBox();
  await p.mouse.down();
  await p.mouse.move(dest.x + dest.width / 2, dest.y + dest.height / 2, {
    steps: 8,
  });
  await p.mouse.up();
  assert.deepEqual(await names("Actions"), [
    "Edit",
    "Share",
    "Upload",
    ...defaults,
  ]);
  await undo();
  assert.deepEqual(await names("Actions"), original);
  await handle.hover();
  await p.mouse.down();
  await p.mouse.move(dest.x + dest.width / 2, dest.y + dest.height / 2, {
    steps: 5,
  });
  await p.keyboard.press("Escape");
  await p.mouse.up();
  assert.deepEqual(await names("Actions"), original);
  await row("Reorder Preview").press("ArrowDown");
  assert.deepEqual(await names("Views"), ["Grid", "Preview", "List", "Detail"]);
  await undo();
  await row("Upload").dblclick();
  await fill("Action name", "Send", file);
  await p.keyboard.press("Enter");
  await row("Send").press("F2");
  await fill("Action name", "Discard", file);
  await p.keyboard.press("Escape");
  await row("Send").waitFor();
  await undo();
  await click("Options for Upload");
  await click("Remove action", picker);
  await click("Cancel", dialog);
  await row("Preview").dblclick();
  await fill("View name", "Quick look", file);
  await p.keyboard.press("Tab");
  await row("Quick look").waitFor();
  await undo();
  await row("Preview").waitFor();
  await click("Add action");
  await fill(
    "New action",
    "Open, Link, Export, Archive, " + "Long".repeat(18),
    file,
  );
  await p.keyboard.press("Enter");
  const actions = file.getByRole("list", { name: "Actions" });
  await row("Long".repeat(18)).waitFor();
  assert.ok(
    await actions.evaluate(
      (el) => el.scrollTop > 0 && el.scrollWidth <= el.clientWidth,
    ),
  );
  await undo();
  await click("Actions");
  await click("Views");
  assert.equal(await height(), 242);
  assert.ok(await p.getByTitle("Undo", { exact: true }).isDisabled());
  await click("Add action");
  await fill("New action", "Archive", file);
  await p.keyboard.press("Enter");
  await row("Archive").waitFor();
  await click("Add view");
  await fill("New view", "Activity", file);
  await p.keyboard.press("Escape");
  assert.equal(await file.getByRole("button", { name: "Activity" }).count(), 0);
  await click("Add view");
  await fill("New view", "Timeline", file);
  await p.keyboard.press("Enter");
  await row("Timeline").waitFor();
  const checkbox = (name) =>
    dialog.getByRole("checkbox", { name, exact: true });
  const save = () => click("Save permissions", dialog);
  assert.equal(await row("Fields").count(), 0);
  await click("Add access level");
  await checkbox("Include Reviewer").check();
  assert.ok(await checkbox("Reviewer Comment").isChecked());
  await checkbox("Reviewer action Share").check();
  await shot("card-new-reader");
  await save();
  await row("Reviewer").waitFor();
  await row("Upload").hover();
  await p.waitForTimeout(150);
  await p.screenshot({ path: "/tmp/objectify-ux/card-groups.png" });
  await file.screenshot({ path: "/tmp/objectify-ux/card-rows.png" });
  await checkLayout();
  const expanded = await file.boundingBox();
  const frame = await p.locator('[data-section="Content"]').boundingBox();
  const version = await card(6).boundingBox();
  assert.ok(expanded.y + expanded.height < 920);
  assert.ok(version.y > expanded.y + expanded.height);
  assert.ok(frame.y + frame.height > version.y + version.height);
  await click("Access", card(2));
  await row("Reorder Owner").press("ArrowDown");
  assert.ok((await names("Access"))[0].startsWith("Creator"));
  assert.ok((await names("Access", card(2)))[0].startsWith("Owner"));
  await undo();
  await row("Reviewer").dblclick();
  await fill("Search access levels", "owner", picker);
  assert.equal(await row("Owner", picker).getAttribute("aria-pressed"), "true");
  assert.equal(await picker.getByRole("button").count(), 1);
  await p.keyboard.press("Enter");
  await p.keyboard.press("Escape");
  await row("Owner", card(2)).waitFor();
  await click("Edit access level permissions");
  assert.ok(
    !(await p.getByLabel("Owner Read File", { exact: true }).isChecked()),
  );
  assert.ok(
    await p.getByLabel("Owner Update File", { exact: true }).isChecked(),
  );
  await p.getByText("Diagram", { exact: true }).first().click();
  await file.waitFor();
  await undo();
  await row("Reviewer").dblclick();
  await fill("Search access levels", "Copy editor", picker);
  await click("Create access level “Copy editor”", picker);
  await row("Copy editor").waitFor();
  assert.equal(await row("Copy editor", card(2)).count(), 0);
  await undo();
  assert.equal(await row("Reviewer", card(2)).count(), 0);
  await click("Add access level", card(2));
  await checkbox("Include Reviewer").check();
  await save();
  await row("Reviewer", card(2)).waitFor();
  await undo();
  assert.equal(await row("Reviewer", card(2)).count(), 0);
  await p.getByText("Table", { exact: true }).first().click();
  await p.getByRole("tab", { name: /^Objects/ }).click();
  await click("Column", p);
  await fill("Column name", "Status");
  await p.keyboard.press("Enter");
  await p.locator('tr[data-row="3"]').getByLabel("Status").fill("In review");
  await p.keyboard.press("Enter");
  await p.getByText("Diagram", { exact: true }).first().click();
  await file.waitFor();
  assert.equal(await fold("Views"), "true");
  await file.hover();
  await file.getByTitle("Expand File", { exact: true }).click();
  assert.equal(await dialog.getByLabel("Status").inputValue(), "In review");
  await dialog
    .getByRole("list", { name: "Actions" })
    .getByRole("button", { name: "Archive", exact: true })
    .waitFor();
  await dialog
    .getByRole("list", { name: "Views" })
    .getByRole("button", { name: "Timeline", exact: true })
    .waitFor();
  await click("Close editor", dialog);
  await row("Reorder Upload").press("ArrowDown");
  await row("Reorder Owner").press("ArrowDown");
  await p.getByText("Saved locally", { exact: true }).waitFor();
  await p.reload();
  await file.waitFor();
  await click("Actions");
  assert.deepEqual(await names("Actions"), [
    "Edit",
    "Upload",
    "Share",
    ...defaults,
    "Archive",
  ]);
  await click("Access");
  assert.ok((await names("Access"))[0].startsWith("Creator"));
  await click("Add role", card(4));
  await fill("Role name", "Auditor");
  await click("Add role", dialog);
  await save();
  await row("Auditor", card(4)).waitFor();
  await row("Auditor", card(4)).dblclick();
  await shot("card-picker");
  await fill("Search roles", "Members", picker);
  await click("Members", picker);
  await p.keyboard.press("Escape");
  await row("Members", card(4)).waitFor();
  await row("Auditor", card(4)).dblclick();
  await fill("Search roles", "Audit team", picker);
  await p.keyboard.press("Enter");
  await row("Audit team", card(4)).waitFor();
  await click("Edit role permissions", card(4));
  assert.ok(
    await p.getByLabel("Audit team Read Team", { exact: true }).isChecked(),
  );
  assert.ok(
    !(await p
      .getByLabel("Audit team Read Member", { exact: true })
      .isChecked()),
  );
  await p.getByLabel("Auditor Read Team", { exact: true }).waitFor();
  assert.ok(
    await p.getByLabel("Auditor Read Team", { exact: true }).isChecked(),
  );
  assert.ok(
    !(await p.getByLabel("Auditor Read Member", { exact: true }).isChecked()),
  );
  assert.deepEqual(errors, []);
  console.log(
    "Card layout, row reordering, inline edits, reader pickers, permissions, undo and persistence passed",
  );
} finally {
  await browser.close();
}
