import { chromium, expect } from "@playwright/test";
import { readActiveModel } from "./sample.mjs";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
const url = process.env.OBJECTIFY_URL ?? "http://localhost:5173";
const context = await browser.newContext();
context.setDefaultTimeout(5000);
const errors = [];
context.on("page", (page) =>
  page.on("pageerror", (error) => errors.push(error.message)),
);
const p = await context.newPage();
const button = (name, page = p) =>
  page.getByRole("button", { name, exact: true });
const click = (name, page) => button(name, page).click();
const saved = (page = p) =>
  page.getByText("Saved locally", { exact: true }).waitFor();
const library = p.getByRole("dialog", { name: "Projects", exact: true });
const rename = async (from, to, page = p) => {
  await click(from, page);
  await click("Rename model", page);
  await page.getByLabel("Model name", { exact: true }).fill(to);
  await click("Save", page);
};
try {
  // Start with the v1 database. This context has no access to real user data.
  const legacyTab = await context.newPage();
  await legacyTab.route(new URL(url).href, (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>Old tab</title>" }),
  );
  await legacyTab.goto(url);
  const legacy = {
    title: "Sketchbook",
    sections: [],
    frames: [],
    links: [],
    sequence: 17,
    objects: [
      {
        id: "photo",
        name: "Photo",
        x: 15,
        y: 35,
        section: "",
        definition: "Original",
        actions: "",
        views: "",
        access: "",
        icon: "Box",
        image:
          "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
      },
    ],
  };
  await legacyTab.evaluate(
    (model) =>
      new Promise((resolve, reject) => {
        localStorage.setItem("objectify.guide.hidden", "true");
        const request = indexedDB.open("objectify", 1);
        request.onupgradeneeded = () =>
          request.result.createObjectStore("models").put(model, "active");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          window.oldDatabase = request.result;
          resolve();
        };
      }),
    legacy,
  );
  await p.goto(url);
  await expect(p.getByRole("alert")).toContainText(
    "Close other Objectify tabs",
  );
  await legacyTab.close();
  await click("Try again");
  await button("Sketchbook").waitFor();
  expect(await readActiveModel(p)).toEqual(legacy);
  await click("Projects");
  await expect(library.getByRole("article")).toHaveCount(1);
  await click("Close projects");
  await rename("Sketchbook", "Design system");
  await saved();
  await p.getByTitle("Zoom out", { exact: true }).click();
  await p.waitForFunction(() =>
    localStorage.getItem(
      "objectify.viewport." + sessionStorage.getItem("objectify.project"),
    ),
  );
  const zoom = await p.getByTitle("Reset to 100%").textContent();
  await click("Design system");
  await click("New model");
  await button("Untitled model").waitFor();
  await saved();
  await expect(p.locator(".react-flow__node")).toHaveCount(0);
  await expect(p.getByTitle("Undo", { exact: true })).toBeDisabled();
  await rename("Untitled model", "Wireframes");
  await saved();
  await p.reload();
  await click("Wireframes");
  await click("Project library");
  await expect(library.getByRole("article")).toHaveCount(2);
  const search = library.getByLabel("Search projects");
  await search.fill("missing");
  await expect(library).toContainText("No matching projects");
  await click("Clear search");
  await search.fill("DESIGN");
  await expect(library.getByRole("article")).toHaveCount(1);
  await search.press("Enter");
  await button("Design system").waitFor();
  await expect(p.getByTitle("Reset to 100%")).toHaveText(zoom);
  await expect(p.getByTitle("Undo", { exact: true })).toBeDisabled();
  expect((await readActiveModel(p)).objects[0].image).toBe(
    legacy.objects[0].image,
  );
  await click("Projects");
  await click("Actions for Design system");
  await click("Rename");
  await p.getByLabel("Project name").fill("Components");
  await click("Save");
  await button("Components").waitFor();
  await saved();
  await p.getByTitle("Undo", { exact: true }).click();
  await button("Design system").waitFor();
  await saved();
  await click("Projects");
  await click("Actions for Design system");
  await click("Duplicate");
  await click("Duplicate");
  await click("Actions for Design system copy");
  await click("Rename");
  await p.getByLabel("Project name").fill("Draft");
  await click("Save");
  await click("Actions for Draft");
  await click("Delete");
  await click("Cancel");
  await click("Open Draft");
  await rename("Draft", "Experiment");
  await saved();
  await click("Projects");
  await click("Actions for Experiment");
  await click("Delete");
  await click("Delete project");
  await button("Design system").waitFor();
  await click("Projects");
  await expect(library.getByRole("article")).toHaveCount(2);
  await click("Actions for Wireframes");
  const backupEvent = p.waitForEvent("download");
  await click("Export CSV");
  expect((await backupEvent).suggestedFilename()).toBe("Wireframes.csv");
  expect((await readActiveModel(p)).title).toBe("Design system");
  await library.locator("input[type=file]").setInputFiles({
    name: "invalid.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("unknown,columns\nInvalid,Input"),
  });
  await expect(library.getByRole("alert")).toContainText("Check your CSV");
  await expect(library.getByRole("article")).toHaveCount(2);
  await library.locator("input[type=file]").setInputFiles({
    name: "cards.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("name,definition\nCard,Example"),
  });
  await button("Imported model").waitFor();
  await saved();
  await click("Projects");
  await expect(library.getByRole("article")).toHaveCount(3);
  await library.getByLabel("Sort projects").selectOption("name");
  await expect(library.getByRole("article").first()).toContainText(
    "Design system",
  );
  await p.setViewportSize({ width: 375, height: 667 });
  await click("Actions for Wireframes");
  await click("Rename");
  const longTitle = "Prototype".repeat(20);
  await p.getByLabel("Project name").fill(longTitle);
  await click("Save");
  await button("Open " + longTitle).waitFor();
  const grid = library.getByRole("article").first().locator("..");
  expect(await grid.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await click("Actions for " + longTitle);
  await click("Rename");
  await p.getByLabel("Project name").fill("Wireframes");
  await click("Save");
  await button("Open Wireframes").waitFor();
  expect(await library.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await click("Open Design system");
  await p.setViewportSize({ width: 1280, height: 800 });
  await button("Design system").waitFor();
  expect((await readActiveModel(p)).objects[0].definition).toBe("Original");

  // A second tab can never silently overwrite another tab's newer revision.
  const other = await context.newPage();
  await other.goto(url);
  await button("Design system", other).waitFor();
  await rename("Design system", "First tab");
  await saved();
  await rename("Design system", "Second tab", other);
  await expect(other.getByRole("alert")).toContainText("another tab");
  expect((await readActiveModel(p)).title).toBe("First tab");
  const exportEvent = other.waitForEvent("download");
  await click("Export CSV", other);
  expect((await exportEvent).suggestedFilename()).toBe("Second tab.csv");
  await click("Reload", other);
  await click("Cancel", other);
  await expect(other.getByRole("alert")).toContainText("another tab");
  await click("Reload", other);
  await click("Discard and reload", other);
  await button("First tab", other).waitFor();
  await click("Projects");
  await click("Open Wireframes");
  await other.reload();
  await button("First tab", other).waitFor();
  await click("Projects");
  await click("Actions for First tab");
  await click("Delete");
  await click("Delete project");
  await expect(library.getByRole("article")).toHaveCount(2);
  await rename("First tab", "Stale tab", other);
  await expect(other.getByRole("alert")).toContainText("another tab");
  await other.close();
  await click("Close projects");

  // A failed transaction must leave the saved model in place and the editor recoverable.
  await p.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === "models") {
        IDBObjectStore.prototype.put = original;
        throw new DOMException("Full", "QuotaExceededError");
      }
      return original.apply(this, args);
    };
  });
  await rename("Wireframes", "Recovered");
  await button("Retry save").waitFor();
  expect((await readActiveModel(p)).title).toBe("Wireframes");
  await click("Projects");
  await expect(library).not.toBeVisible();
  await click("Retry save");
  await saved();
  expect((await readActiveModel(p)).title).toBe("Recovered");
  await p.reload();
  await button("Recovered").waitFor();
  await click("Projects");
  await expect(library.getByRole("article")).toHaveCount(2);
  await click("Actions for Imported model");
  await click("Delete");
  await click("Delete project");
  await click("Actions for Recovered");
  await click("Delete");
  await click("Delete project");
  await expect(library).toContainText("No saved projects yet");
  await p.reload();
  await expect(library).toContainText("No saved projects yet");
  await click("New model");
  await button("Untitled model").waitFor();
  await saved();
  const restricted = await context.newPage();
  await restricted.addInitScript(() => {
    Object.defineProperty(window, "indexedDB", {
      get() {
        throw new DOMException("Unavailable", "SecurityError");
      },
    });
  });
  await restricted.goto(url);
  await expect(restricted.getByRole("alert")).toContainText(
    "Couldn’t open your projects",
  );
  await expect(restricted.getByRole("dialog")).toHaveCount(0);
  await restricted.close();
  expect((await readActiveModel(p)).title).toBe("Untitled model");
  expect(errors).toEqual([]);
  console.log(
    "Project migration, switching, previews, recovery and two-tab checks passed",
  );
} finally {
  await browser.close();
}
