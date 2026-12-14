import { chromium, expect } from "@playwright/test";
import { exploreSample, readActiveModel } from "./sample.mjs";
import assert from "node:assert/strict";
import Papa from "papaparse";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1500, height: 1150 },
  });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(process.env.OBJECTIFY_URL ?? "http://localhost:5173");
  await exploreSample(page);
  const card = (id) => page.locator('.react-flow__node[data-id="' + id + '"]');
  const file = card(3);
  const button = (name, root = file) =>
    root.getByRole("button", { name, exact: true });
  const menu = page.locator("[popover]:popover-open");
  const modal = page.locator("dialog[open]").last();
  const command = async (name, cmd, root = file) => {
    await button("Options for " + name, root).click();
    await button(cmd, menu).click();
  };
  const save = async () => {
    await page.getByText("Saved locally", { exact: true }).waitFor();
    return readActiveModel(page);
  };
  const undo = () => page.getByTitle("Undo", { exact: true }).click();
  await expect(file.locator("button[aria-expanded][aria-label]")).toHaveText([
    /Attributes/,
    /Actions/,
    /Views/,
    /Access/,
    /Roles/,
    /Related Objects/,
  ]);
  await button("Attributes").click();
  await button("Toggle Metadata").click();
  await expect(button("Date created")).toBeVisible();
  await button("Date created").dblclick();
  const rename = file.getByLabel("Attribute name", { exact: true });
  await rename.press("Backspace");
  await expect(modal).toHaveCount(0);
  await rename.press("Escape");
  await expect(button("Date created")).toBeVisible();
  await button("Toggle Metadata").click();
  await command("State", "Fill with defaults");
  const status = button("Allowed values for Status");
  await expect(status).toHaveText("3 values");
  await expect(file.locator('[data-entry="Draft"]')).toHaveCount(0);
  await command("State", "Fill with defaults");
  await expect(status).toHaveText("3 values");
  await undo();
  await expect(status).toHaveCount(0);
  await command("Status", "Allowed values");
  await modal.getByLabel("One value per line").fill("Pending\nDraft\n draft ");
  await button("Save", modal).click();
  await expect(status).toHaveText("2 values");
  await command("State", "Fill with defaults");
  await expect(status).toHaveText("4 values");
  await status.click();
  await expect(modal.getByLabel("One value per line")).toHaveValue(
    "Pending\nDraft\nPublished\nArchived",
  );
  await button("Cancel", modal).click();
  await button("Toggle State").click();
  await button("Add attribute").click();
  const input = file.getByLabel("New attribute", { exact: true });
  await input.fill("Address");
  await input.press("Enter");
  await input.press("Escape");
  await button("Options for Address").click();
  await expect(menu.getByRole("button")).toHaveText([
    "Rename",
    "Add sub-attribute",
    "Allowed values",
    "Delete attribute",
  ]);
  await button("Add sub-attribute", menu).click();
  await input.fill("Street");
  await input.press("Enter");
  await input.fill("City");
  await input.press("Enter");
  await input.press("Escape");
  const drag = async (from, to) => {
    const handle = button("Reorder " + from);
    await handle.hover();
    const target = await button("Reorder " + to).boundingBox();
    await page.mouse.down();
    await page.mouse.move(
      target.x + target.width / 2,
      target.y + target.height / 2,
      { steps: 8 },
    );
    await page.mouse.up();
  };
  await drag("City", "Street");
  const subrows = file.getByRole("list", { name: "Address sub-attributes" });
  await expect(subrows.locator("[data-entry]")).toHaveText(["City", "Street"]);
  await drag("Address", "State");
  let model = await save();
  const attributes = (m) => m.objects.find((x) => x.id === "3").fields;
  assert.deepEqual(
    attributes(model).map((x) => x.name),
    ["Metadata", "Address", "State"],
  );
  assert.deepEqual(
    attributes(model)[1].children.map((x) => x.name),
    ["City", "Street"],
  );
  await button("Reorder Street").press("ArrowUp");
  await expect(subrows.locator("[data-entry]")).toHaveText(["Street", "City"]);
  await undo();
  await expect(subrows.locator("[data-entry]")).toHaveText(["City", "Street"]);
  await command("Street", "Add sub-attribute");
  for (const field of ["Street number", "Street name", "Unit number"]) {
    await input.fill(field);
    await input.press("Enter");
  }
  await input.press("Escape");
  await button("Options for Street name").click();
  await expect(menu.getByRole("button")).toHaveText([
    "Rename",
    "Allowed values",
    "Delete attribute",
  ]);
  await page.keyboard.press("Escape");
  await drag("Street name", "Street number");
  const street = file.getByRole("list", { name: "Street sub-attributes" });
  await expect(street.locator("[data-entry]")).toHaveText([
    "Street name",
    "Street number",
    "Unit number",
  ]);
  await button("Reorder Street").press("ArrowUp");
  await expect(subrows.locator("[data-entry]")).toHaveText([
    "Street",
    "Street name",
    "Street number",
    "Unit number",
    "City",
  ]);
  await button("Toggle Street").click();
  await expect(button("Street name")).toHaveCount(0);
  await button("Toggle Street").click();
  await button("Address").click();
  await page.keyboard.press("Delete");
  await expect(modal).toContainText("5 sub-attributes");
  await expect(button("Cancel", modal)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await expect(file.locator('[data-entry="Address"]')).toBeFocused();
  await expect(button("City")).toBeVisible();
  await command("Address", "Delete attribute");
  await button("Delete", modal).click();
  await expect(button("Address")).toHaveCount(0);
  await undo();
  await expect(button("Address")).toBeVisible();
  await button("Attributes").click();
  const folder = card(2);
  const picker = modal.getByLabel("Object name or search");
  async function local(name, root = file) {
    await button("Add related object", root).click();
    await picker.fill(name);
    await button("Add without a card", modal).click();
  }
  await local("Location");
  await button("Add related object", folder).click();
  await picker.fill("loca");
  const suggestion = modal.getByRole("button", {
    name: /Location.*Used by File.*No card/,
  });
  await expect(suggestion).toBeVisible();
  await suggestion.click();
  await expect(button("Location", folder)).toBeVisible();
  await command("Location", "Rename", folder);
  await folder.getByLabel("Related object name").fill("Address");
  await page.keyboard.press("Enter");
  await expect(button("Address")).toBeVisible();
  await expect(button("Address", folder)).toBeVisible();
  await command("Address", "Edit definition");
  await modal.getByLabel("Definition").fill("Postal destination");
  await button("Save", modal).click();
  await command("Address", "Edit definition", folder);
  await expect(modal.getByLabel("Definition")).toHaveValue(
    "Postal destination",
  );
  await button("Cancel", modal).click();
  model = await save();
  assert.equal(model.objects.length, 10);
  const uses = (m, name) =>
    m.objects
      .flatMap((x) => x.localObjects ?? [])
      .filter((x) => x.name === name);
  assert.equal(uses(model, "Address").length, 2);
  assert.equal(new Set(uses(model, "Address").map((x) => x.id)).size, 1);
  await button("Add related object").click();
  await picker.fill("Address");
  await expect(modal.getByText("Already added")).toBeVisible();
  await expect(button("Add without a card", modal)).toHaveCount(0);
  await button("Cancel", modal).click();
  await button("Add related object", card(4)).click();
  await picker.fill("address");
  await button("Create card", modal).click();
  const created = await save();
  const sharedCard = created.objects.find((x) => x.name === "Address");
  assert.deepEqual(
    created.links
      .filter((x) => x.target === sharedCard.id)
      .map((x) => x.source)
      .sort(),
    ["2", "3", "4"],
  );
  assert.equal(uses(created, "Address").length, 0);
  await undo();
  await expect(button("Open Address")).toHaveCount(0);
  await command("Address", "Create card");
  await expect(modal).toContainText("Folder, File");
  await button("Create card", modal).click();
  model = await save();
  const address = model.objects.find((x) => x.name === "Address");
  assert.equal(address.definition, "Postal destination");
  assert.equal(uses(model, "Address").length, 0);
  assert.deepEqual(
    address.fields.map((x) => x.name),
    ["Metadata", "State"],
  );
  assert.deepEqual(
    model.links
      .filter((x) => x.target === address.id)
      .map((x) => x.source)
      .sort(),
    ["2", "3"],
  );
  await expect(button("Open Address")).toBeVisible();
  await expect(button("Open Address", folder)).toBeVisible();
  await undo();
  await expect(button("Open Address")).toHaveCount(0);
  await expect(button("Address", folder)).toBeVisible();
  await page.getByTitle("Redo", { exact: true }).click();
  await expect(button("Open Address", folder)).toBeVisible();
  await button("Add related object", card(4)).click();
  await picker.fill("  AdDreSs ");
  await picker.press("Enter");
  await expect(button("Open Address", card(4))).toBeVisible();
  await undo();
  await button("Related Objects", card(4)).click();
  await local("Billing address");
  await local("Shipping address");
  await local("Mailing address", card(2));
  await command("Shipping address", "Edit definition");
  await modal.getByLabel("Definition").fill("Destination");
  await button("Save", modal).click();
  await command("Shipping address", "Group with others");
  await modal.getByText("File / Billing address").click();
  await modal.getByText("Folder / Mailing address").click();
  await modal.getByLabel("Object name or search").fill("Address");
  await modal.getByRole("button", { name: /^Address/ }).click();
  model = await save();
  assert.equal(model.objects.length, 11);
  assert.equal(model.links.filter((x) => x.target === address.id).length, 5);
  assert.equal(
    model.links.find((x) => x.localName === "Shipping address")
      .relationshipNotes,
    "Destination",
  );
  await button("Billing address").click();
  await page.keyboard.press("Backspace");
  await expect(modal).toContainText("other relationships");
  await button("Remove", modal).click();
  await expect(button("Billing address")).toHaveCount(0);
  await expect(button("Shipping address")).toBeVisible();
  await undo();
  await expect(button("Billing address")).toBeVisible();
  await button("Related Objects").click();
  await button("Access").click();
  await button("Owner").click();
  await page.keyboard.press("Delete");
  await button("Remove", modal).click();
  await expect(button("Owner")).toHaveCount(0);
  await undo();
  await expect(button("Owner")).toBeVisible();
  await button("Access").click();
  await button("Views").click();
  await button("Preview").click();
  await page.keyboard.press("Delete");
  await button("Remove", modal).click();
  await expect(button("Preview")).toHaveCount(0);
  await undo();
  await expect(button("Preview")).toBeVisible();
  await button("Views").click();
  await local("Unresolved");
  await button("Add related object", folder).click();
  await picker.fill("  uNrESolved ");
  await expect(button("Reuse", modal)).toBeVisible();
  await picker.press("Enter");
  await expect(button("Unresolved", folder)).toBeVisible();
  await command("Unresolved", "Remove related object");
  await button("Remove", modal).click();
  await expect(button("Unresolved")).toHaveCount(0);
  await expect(button("Unresolved", folder)).toBeVisible();
  await undo();
  await expect(button("Unresolved")).toBeVisible();
  await save();
  await page.reload();
  await button("Related Objects").click();
  await expect(button("Unresolved")).toBeVisible();
  await expect(button("Shipping address")).toBeVisible();
  await page
    .getByRole("button", { name: "File management", exact: true })
    .click();
  const dl = page.waitForEvent("download");
  await page.getByText("Export CSV", { exact: true }).click();
  const path = await (await dl).path();
  await page
    .getByRole("button", { name: "File management", exact: true })
    .click();
  await page.getByText("New model", { exact: true }).click();
  await page
    .getByRole("button", { name: "Untitled model", exact: true })
    .click();
  await page.locator("input[type=file]").setInputFiles(path);
  await button("Related Objects").waitFor();
  await expect
    .poll(
      async () =>
        (await readActiveModel(page)).links.find(
          (x) => x.localName === "Shipping address",
        )?.relationshipNotes,
    )
    .toBe("Destination");
  const restored = await save();
  assert.deepEqual(
    restored.objects.find((x) => x.id === address.id).fields,
    address.fields,
  );
  assert.equal(
    restored.objects.find((x) => x.id === "3").localObjects[0].name,
    "Unresolved",
  );
  assert.deepEqual(attributes(restored), attributes(model));
  assert.equal(uses(restored, "Unresolved").length, 2);
  await button("Related Objects").click();
  await command("Unresolved", "Rename");
  await file.getByLabel("Related object name").fill("Shared after import");
  await page.keyboard.press("Enter");
  await button("Related Objects", folder).click();
  await expect(button("Shared after import", folder)).toBeVisible();
  await file.hover();
  await file.getByTitle("Expand File", { exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Edit object" });
  await button("Add attribute", editor).click();
  await editor
    .getByLabel("New attribute", { exact: true })
    .fill("Discard test");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await button("Link or create", editor).click();
  await editor.getByLabel("Find or create object").fill("Shared after import");
  await expect(
    editor.getByText("Used by Folder, File · No card"),
  ).toBeVisible();
  await button("Create card and link “Shared after import”", editor).click();
  await expect(button("Open Shared after import", editor)).toBeVisible();
  await button("Close editor", editor).click();
  await button("Discard", editor).click();
  await button("Attributes").click();
  await expect(button("Discard test")).toHaveCount(0);
  await expect(button("Shared after import")).toBeVisible();
  await button("Add object", page).first().click();
  const create = page.getByRole("dialog", { name: "New object" });
  await create.getByLabel("Name", { exact: true }).fill("shared af");
  const existing = create.getByRole("button", {
    name: /Shared after import.*Used by Folder, File.*Link to this card/,
  });
  await expect(existing).toBeVisible();
  await existing.click();
  await expect(create.getByLabel("Name", { exact: true })).toHaveValue(
    "Shared after import",
  );
  await button("Create object", create).click();
  model = await save();
  const newId = model.objects.find((x) => x.name === "Shared after import").id;
  assert.equal(model.links.filter((x) => x.target === newId).length, 2);
  assert.equal(uses(model, "Shared after import").length, 0);
  await undo();
  assert.equal(uses(await save(), "Shared after import").length, 2);

  // Existing projects can have deeper attributes and entries that match a separate card.
  await page
    .getByRole("button", { name: "File management", exact: true })
    .click();
  const legacy = Papa.unparse([
    {
      id: "a",
      name: "Order",
      x: 0,
      y: 0,
      fields: JSON.stringify([
        {
          id: "1",
          name: "Address",
          children: [
            {
              id: "2",
              name: "Street",
              children: [
                {
                  id: "3",
                  name: "Number",
                  children: [{ id: "5", name: "Unit" }],
                },
              ],
            },
          ],
        },
        {
          id: "6",
          preset: "state",
          name: "State",
          children: [
            {
              id: "7",
              name: "Status",
              children: [
                { id: "8", name: "Draft" },
                { id: "9", name: "Published" },
                { id: "10", name: "Archived" },
              ],
            },
          ],
        },
      ]),
      localObjects: JSON.stringify([{ id: "4", name: "Test" }]),
    },
    { id: "b", name: "Test", x: 410, y: 0 },
  ]);
  await page.locator("input[type=file]").setInputFiles({
    name: "older.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(legacy),
  });
  const order = card("a");
  await button("Attributes", order).click();
  await expect(
    order
      .getByRole("list", { name: "Street sub-attributes" })
      .locator("[data-entry]"),
  ).toHaveText(["Number", "Unit"]);
  await button("Toggle State", order).click();
  await expect(button("Allowed values for Status", order)).toHaveText(
    "3 values",
  );
  await expect(button("Draft", order)).toHaveCount(0);
  await button("Related Objects", order).click();
  await button("Link card", order).click();
  await modal.getByRole("button", { name: /^Test/ }).click();
  await expect(button("Open Test", order)).toBeVisible();
  const linked = await save();
  assert.equal(linked.objects.length, 2);
  assert.equal(linked.links.length, 1);
  assert.equal(uses(linked, "Test").length, 0);
  assert.deepEqual(errors, []);
  console.log(
    "Three-level attribute drag, allowed values, shared related objects, grouping, removal, undo, reload and CSV passed",
  );
} finally {
  await browser.close();
}
