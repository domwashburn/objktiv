import { chromium, expect } from "@playwright/test";
import { readActiveModel } from "./sample.mjs";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const p = await browser.newPage();
  p.setDefaultTimeout(4000);
  const dialog = p.getByRole("dialog");
  const nodes = p.locator(".react-flow__node");
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const next = () => click("Continue");
  const field = (name) => dialog.getByRole("textbox", { name, exact: true });
  const replay = async () => {
    await click("Search and commands");
    await dialog.locator("input").fill("Getting started");
    await p.keyboard.press("Enter");
  };
  await p.goto(process.env.OBJECTIFY_URL ?? "http://localhost:5173");
  await dialog.screenshot({ path: "/tmp/objectify-guide.png" });
  await dialog.getByText("Brain dump").click();
  await field("Model name").fill("Music");
  await field("Object names").fill(
    "People: Artist, artist\nLibrary: Track\npeople: Composer\nAlbum",
  );
  await dialog.getByText(/4 unique objects/).waitFor();
  await next();
  await field("Artist").fill("A person who performs music");
  await click("Back");
  await next();
  await expect(field("Artist")).toHaveValue("A person who performs music");
  await next();
  await field("Verb 1").fill("records");
  await dialog.getByText("Add relationship").click();
  await dialog.getByLabel("From 2").selectOption({ label: "Album" });
  await field("Verb 2").fill("includes");
  await next();
  await expect(dialog.locator('[aria-current="step"]')).toHaveText("Actors");
  await dialog
    .getByPlaceholder("Manager, Support agent")
    .fill("Producer, producer");
  await dialog.getByPlaceholder("Assignee, Approver").fill("Soloist");
  await dialog.getByRole("button", { name: "Admin", exact: true }).click();
  await expect(field("System roles")).toHaveValue("Producer, Admin");
  await click("Create model");
  await expect(nodes).toHaveCount(4);
  await p.reload();
  await expect(
    nodes.filter({ hasText: "A person who performs music" }),
  ).toHaveCount(1);
  const model = await readActiveModel(p);
  expect(model.tables.roles.map((r) => r.name)).toEqual(["Producer", "Admin"]);
  expect(model.sections).toEqual(["People", "Library"]);
  expect(model.frames).toHaveLength(2);
  const sectionOf = (id) => model.objects.find((o) => o.id === id).section;
  expect(
    model.links.map((l) => [sectionOf(l.source), sectionOf(l.target)]),
  ).toEqual([
    ["People", "Library"],
    ["", "Library"],
  ]);
  expect(model.tables.roles[1].grants).toEqual({});
  expect(model.tables.roles[0].grants).toEqual({});
  expect(
    model.tables.attributes.find((a) => a.name === "Soloist").defaults,
  ).toEqual([]);
  expect(model.links.map((l) => l.label)).toEqual(["records", "includes"]);
  await click("Music");
  await click("New model");
  await click("Close guide");
  await expect(nodes).toHaveCount(4);
  await click("Music");
  await click("New model");
  await dialog.getByText("Ecommerce", { exact: false }).click();
  await field("Object 1").fill("Buyer");
  await next();
  await next();
  await expect(dialog.getByLabel("From 1")).toHaveValue(
    await dialog.getByLabel("To 6").inputValue(),
  );
  await next();
  await click("Create model");
  await expect(nodes).toHaveCount(6);
  await expect(p.locator("[data-section]")).toHaveCount(0);
  await click("Ecommerce");
  await click("New model");
  await dialog.getByRole("checkbox").check();
  await click("Skip and start blank");
  await expect(nodes).toHaveCount(0);
  await click("Untitled model");
  await click("New model");
  await expect(dialog).toHaveCount(0);
  await replay();
  await dialog.getByText("Publishing").click();
  await next();
  await next();
  await next();
  await dialog.getByText("Add section").click();
  await expect(nodes).toHaveCount(2);
  await replay();
  await dialog.getByText("Brain dump").click();
  await field("Object names").fill("Editing: Review");
  await next();
  await next();
  await dialog.getByLabel("To 1").selectOption({ label: "Article" });
  await field("Verb 1").fill("checks");
  await next();
  await dialog.getByText("Add section").click();
  await expect(nodes).toHaveCount(3);
  await p.getByText("checks", { exact: true }).first().waitFor();
  await p.evaluate(() => localStorage.setItem("objectify.guide.seen", "0"));
  await p.reload();
  await expect(nodes).toHaveCount(3);
  await expect(dialog).toHaveCount(0);
  await click("Search and commands");
  await dialog.locator("input").fill("Getting started");
  await dialog.getByText("Updated").waitFor();
  await p.keyboard.press("Escape");
  await p.evaluate(() => localStorage.removeItem("objectify.guide.hidden"));
  await p.setViewportSize({ width: 375, height: 667 });
  await p.reload();
  await dialog.getByText("Map a new section").waitFor();
  await dialog.getByText("Ecommerce").click();
  for (let i = 0; i < 4; i++) {
    await expect(
      dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).resolves.toBe(true);
    if (i < 3) await next();
  }
  await p.keyboard.press("Escape");
  await expect(nodes).toHaveCount(3);
  console.log("Guide checks passed");
} finally {
  await browser.close();
}
