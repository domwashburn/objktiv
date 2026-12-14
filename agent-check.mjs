import { chromium, expect } from "@playwright/test";
import { exploreSample, readActiveModel } from "./sample.mjs";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  p.setDefaultTimeout(5000);
  const dialog = p.getByRole("dialog");
  const button = (name, scope = p) =>
    scope.getByRole("button", { name, exact: true });
  const field = (name, scope = p) => scope.getByLabel(name, { exact: true });
  const go = (name) => p.getByRole("link", { name, exact: true }).click();
  const directory = field("Agent directory");
  const entry = (name) => directory.getByRole("link", { name, exact: true });
  const jump = (name) =>
    p.locator("aside").getByRole("link", { name, exact: true }).click();
  const action = async (name, label) => {
    await button("Actions for " + name).click();
    await button(label, field("Agent actions")).click();
  };
  const sheet = (name) =>
    p.getByRole("tab", { name: new RegExp("^" + name) }).click();
  const summary = (name) =>
    field("Object permissions")
      .locator("button[aria-expanded]")
      .filter({ has: p.getByText(name, { exact: true }) });
  const policy = (name, choice, object = "File") =>
    button(
      choice,
      p.getByRole("group", { name: object + " · " + name, exact: true }),
    );
  const shot = async (name) => {
    await p.mouse.move(4, 4);
    await p.waitForTimeout(160);
    await p.screenshot({ path: "/tmp/objectify-ux/agents-" + name + ".png" });
  };
  const model = async () => {
    await p.getByText("Saved locally", { exact: true }).waitFor();
    return readActiveModel(p);
  };
  const undo = () => p.getByTitle("Undo", { exact: true }).click();
  await p.goto(process.env.OBJECTIFY_URL ?? "http://localhost:5173");
  await exploreSample(p);
  await expect(p.locator(".react-flow__node")).toHaveCount(10);
  const original = await model();
  await p
    .locator('.react-flow__node[data-id="3"]')
    .getByTitle("Object details")
    .click();
  await go("Agents");
  await expect(
    p.getByRole("heading", { name: "Define your first agent" }),
  ).toBeVisible();
  await expect(field("Object inspector")).toHaveCount(0);
  await shot("start");
  await button("Add agent").click();
  await field("Agent name").fill("Draft idea");
  await button("Research", dialog).click();
  await expect(field("Agent name")).toHaveValue("Draft idea");
  await expect(field("Purpose")).toHaveValue(/Answer questions/);
  await field("Agent name").fill("  ");
  await expect(button("Create agent", dialog)).toBeDisabled();
  await button("Cancel").click();
  expect((await model()).tables.agents).toEqual([]);
  await p.getByText("Review assistant", { exact: true }).click();
  await field("Agent name").fill("File reviewer");
  await shot("create");
  await button("Create agent", dialog).click();
  await expect(field("Purpose")).toHaveValue(/submitted work/);
  await field("Instructions").fill(
    "Review the file.\nSummarize it, then ask for approval.",
  );
  await field("Agent status").selectOption("Ready");
  const trigger = async (kind) => {
    await button("Add trigger").click();
    await field("Trigger type", dialog).selectOption(kind);
  };
  const saveTrigger = () => button("Add trigger", dialog).click();
  await trigger("chat");
  await field("Chat entry point").fill("@reviewer in the workspace");
  await saveTrigger();
  await trigger("schedule");
  await field("Repeat").selectOption("Weekly");
  await field("Day of week").selectOption("Friday");
  await field("Time").fill("14:00");
  await field("Time zone").selectOption("America/Chicago");
  await saveTrigger();
  await trigger("observe");
  await expect(button("Add trigger", dialog)).toBeDisabled();
  await field("Observed object").selectOption("3");
  await field("Change").selectOption("Updated");
  await field("Filter (optional)").fill("When submitted");
  await saveTrigger();
  await p.getByText("Chat", { exact: true }).click();
  await field("Chat entry point").fill("@reviewer in chat");
  await button("Save trigger").click();
  await expect(
    p.getByText("Every Friday at 14:00 · America/Chicago"),
  ).toBeVisible();
  await shot("definition");
  await button("Choose users in Permissions").click();
  await expect(summary("File")).toContainText("No access");
  await expect(field("Users")).toHaveValue("none");
  await expect(field("Agents")).toHaveValue("none");
  await field("Users").selectOption("roles");
  await field("Members").check();
  await summary("File").click();
  await expect(field("Preview")).toBeDisabled();
  await policy("Read", "Allow").click();
  await field("Preview").check();
  await policy("Share", "Ask first").click();
  await expect(p.getByText(/Choose who can approve/)).toBeVisible();
  await field("Approval role").selectOption({ label: "Admins" });
  await field("Record scope").fill("Submitted files only");
  await shot("permissions");
  await policy("Read", "Block").click();
  await expect(field("Preview")).not.toBeChecked();
  await undo();
  await expect(field("Preview")).toBeChecked();
  await field("Limit to model permissions").check();
  await expect(policy("Read", "Allow")).toBeDisabled();
  await field("Viewer").check();
  await expect(policy("Read", "Allow")).toBeEnabled();
  await expect(policy("Share", "Ask first")).toBeDisabled();
  await expect(policy("Update", "Allow")).toBeDisabled();
  await field("Run as role").selectOption({ label: "Admins" });
  await shot("limited");
  await summary("Team").click();
  await policy("Read", "Allow", "Team").click();
  await field("Run as role").selectOption({ label: "Members" });
  await expect(policy("Read", "Allow", "Team")).toBeDisabled();
  await expect(summary("Team")).toContainText("No access");
  await undo();
  await expect(summary("Team")).toContainText("1 allowed");
  await sheet("Delegation");
  await expect(field("Members")).toBeChecked();
  await field("Act for").selectOption("caller");
  await sheet("Permissions");
  await expect(summary("Team")).toContainText("No access");
  await field("Admins").check();
  await field("Preview caller").selectOption({ label: "Admins" });
  await expect(summary("Team")).toContainText("1 allowed");
  await field("Users").selectOption("any");
  await field("Preview caller").selectOption({ label: "No role" });
  await expect(summary("Team")).toContainText("No access");
  await field("Users").selectOption("roles");
  await field("Members").check();
  await sheet("Delegation");
  await field("Act for").selectOption("person");
  await field("Person").fill("Taylor");
  await field("Person’s role").selectOption({ label: "Members" });
  await sheet("Permissions");
  await expect(summary("Team")).toContainText("No access");
  await sheet("Delegation");
  await field("Person’s role").selectOption({ label: "Admins" });
  await sheet("Permissions");
  await expect(summary("Team")).toContainText("1 allowed");
  await sheet("Delegation");
  await button("Create subagent").click();
  await expect(dialog).toContainText("File reviewer");
  await field("Agent name").fill("Fact checker");
  await field("Purpose").fill(
    "Check the sources in a file before it is reviewed.",
  );
  await button("Create agent", dialog).click();
  await sheet("Delegation");
  await expect(field("Parent agent").locator("option:checked")).toHaveText(
    "File reviewer",
  );
  await field("Agents").selectOption("parent");
  await expect(p.getByText("Allowed agent · File reviewer")).toBeVisible();
  await field("File reviewer").check();
  await jump("File reviewer");
  await sheet("Delegation");
  await expect(field("Parent agent").locator("option")).toHaveCount(1);
  await expect(field("Fact checker")).not.toBeChecked();
  await expect(button("Fact checker", p.getByRole("tabpanel"))).toHaveCount(3);
  await field("Agents").selectOption("any");
  await expect(p.getByText(/Includes every other agent/)).toBeVisible();
  await field("Agents").selectOption("selected");
  await field("Fact checker", field("Allowed agents")).check();
  await expect(field("Fact checker", field("Can contact"))).not.toBeChecked();
  await shot("delegation");
  await action("File reviewer", "Delete agent");
  await button("Delete agent", dialog).click();
  await expect(entry("File reviewer")).toHaveCount(0);
  await entry("Fact checker").click();
  await sheet("Delegation");
  await expect(field("Parent agent")).toHaveValue("");
  await expect(p.getByText(/No parent assigned/)).toBeVisible();
  expect((await model()).tables.agents[0].contacts).toEqual([]);
  await undo();
  await jump("File reviewer");
  await sheet("Definition");
  await expect(field("Purpose")).toHaveValue(/submitted work/);
  await expect(field("Scope")).toHaveValue("system");
  await field("Scope").selectOption("section");
  await field("Section").selectOption({ label: "People" });
  await expect(p.getByText(/Outside scope/)).toBeVisible();
  await trigger("observe");
  await expect(field("Observed object").locator("option")).toHaveCount(3);
  await button("Cancel", dialog).click();
  await sheet("Permissions");
  await expect(summary("File")).toHaveCount(0);
  await expect(summary("Team")).toContainText("1 allowed");
  await sheet("Definition");
  await field("Scope").selectOption("object");
  await field("Object type").selectOption("3");
  await sheet("Permissions");
  await expect(summary("Team")).toHaveCount(0);
  await expect(summary("File")).toContainText("1 allowed");
  await expect(p.getByText(/permissions outside this scope/)).toBeVisible();
  await sheet("Definition");
  await field("Scope").selectOption("instance");
  await expect(field("Object type")).toHaveValue("3");
  await field("Record source").selectOption("fixed");
  await expect(p.getByText(/Outside scope/)).toBeVisible();
  await field("Record ID").fill("FILE-342");
  await field("Version").check();
  await expect(field("Team")).toHaveCount(0);
  await shot("instance");
  await sheet("Permissions");
  await expect(summary("Version")).toHaveCount(1);
  await expect(summary("Workspace")).toHaveCount(0);
  await expect(summary("File")).toContainText("1 allowed");
  const { tables, ...map } = await model();
  const { tables: originalTables, ...originalMap } = original;
  expect(map).toEqual(originalMap);
  expect({ ...tables, agents: [] }).toEqual(originalTables);
  expect(tables.agents[0].access).toHaveLength(2);
  expect(tables.agents[0].triggers.map((t) => t.kind)).toEqual([
    "workflow",
    "chat",
    "schedule",
    "observe",
  ]);
  expect(tables.agents[1].parent).toBe(tables.agents[0].id);
  expect(tables.agents[1].contacts).toEqual([tables.agents[0].id]);
  expect(tables.agents[0].invokers).toEqual([tables.agents[1].id]);
  expect(tables.agents[1].agentCallers).toBe("parent");
  await p.reload();
  await expect(field("Agent status")).toHaveValue("Ready");
  await expect(p.getByRole("tab", { name: "Permissions" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await button("Done").click();
  await p.reload();
  const overview = field("Agent overview");
  await expect(overview).toContainText("FILE-342");
  await expect(overview).toContainText("Blocked by model · Share");
  await expect(overview).toContainText("Fact checker");
  await expect(overview).toContainText("Every Friday at 14:00");
  await expect(overview).toContainText("Preview");
  await shot("overview");
  await overview
    .getByRole("link", { name: "Fact checker", exact: true })
    .first()
    .click();
  await expect(p.getByRole("heading", { name: "Fact checker" })).toBeVisible();
  await p.goBack();
  await button("Edit scope").click();
  await expect(field("Scope")).toBeFocused();
  await button("Done").click();
  await button("Edit agent").click();
  await expect(
    p.getByRole("tab", { name: "Definition & triggers", selected: true }),
  ).toBeFocused();
  await p.keyboard.press("End");
  await expect(field("Act for")).toBeVisible();
  await p.keyboard.press("ArrowRight");
  await expect(overview).toBeVisible();
  await button("Edit agent").click();
  await expect(field("Agent status")).toHaveValue("Ready");
  await button("Done").click();
  await go("All agents");
  await expect(directory).toBeVisible();
  await expect(entry("Fact checker")).toContainText(
    "Subagent of File reviewer",
  );
  await expect(entry("File reviewer")).toContainText("FILE-342");
  await shot("directory");
  await field("Sort agents").selectOption("desc");
  await expect(directory.getByRole("link").first()).toHaveAccessibleName(
    "File reviewer",
  );
  await field("Sort agents").selectOption("asc");
  await expect(directory.getByRole("link").first()).toHaveAccessibleName(
    "Fact checker",
  );
  await p.keyboard.press("/");
  await expect(field("Search agents")).toBeFocused();
  await field("Search agents").fill("FILE-342");
  await expect(entry("Fact checker")).toHaveCount(0);
  await directory.getByRole("button", { name: /^Draft/ }).click();
  await expect(directory).toContainText("No matching agents");
  await button("Clear filters").click();
  await field("Filter by trigger").selectOption("schedule");
  await expect(entry("Fact checker")).toHaveCount(0);
  await expect(entry("File reviewer")).toContainText("Schedule");
  await entry("File reviewer").click();
  await expect(overview).toBeVisible();
  await p.goBack();
  await expect(field("Filter by trigger")).toHaveValue("schedule");
  await p.goForward();
  await expect(overview).toBeVisible();
  await go("All agents");
  await field("Filter by trigger").selectOption("");
  await action("Fact checker", "Archive agent");
  await expect(entry("Fact checker")).toContainText("Archived");
  await action("Fact checker", "Restore to draft");
  await expect(entry("Fact checker")).toContainText("Draft");
  await entry("File reviewer").click();
  await button("Edit definition").click();
  await expect(field("Record ID")).toHaveValue("FILE-342");
  await expect(field("Version")).toBeChecked();
  await expect(p.getByText("@reviewer in chat")).toBeVisible();
  await sheet("Permissions");
  await summary("File").click();
  await expect(field("Viewer")).toBeChecked();
  await expect(field("Preview")).toBeChecked();
  await expect(field("Record scope")).toHaveValue("Submitted files only");
  await expect(policy("Share", "Ask first")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await button("File management").click();
  const download = p.waitForEvent("download");
  await button("Export CSV").click();
  const csv = await (await download).path();
  await button("File management").click();
  await button("New model").click();
  await button("Add agent").click();
  await field("Agent name").fill("Agent without a map");
  await button("Create agent", dialog).click();
  await sheet("Permissions");
  await expect(button("Add object")).toBeVisible();
  await button("Untitled model").click();
  await p.locator("input[type=file]").setInputFiles(csv);
  await button("File management").waitFor();
  expect((await model()).tables.agents).toEqual(tables.agents);
  await go("Diagram");
  await expect(p.locator(".react-flow__node")).toHaveCount(10);
  await expect(p.locator("aside")).not.toContainText("File reviewer");
  await go("Table");
  await sheet("Actions");
  const share = p
    .locator("tr[data-row]")
    .filter({
      has: button("Object").filter({ hasText: "File" }),
    })
    .filter({ has: p.locator('input[value="Share"]') });
  await field("Action", share).fill("Publish");
  await field("Action", share).press("Enter");
  await p.keyboard.press("Control+Slash");
  await dialog.getByRole("combobox").fill("File reviewer");
  await p.keyboard.press("Enter");
  await sheet("Permissions");
  await summary("File").click();
  await expect(policy("Publish", "Ask first")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await action("File reviewer", "Duplicate agent");
  await field("Agent name").fill("file REVIEWER ");
  await expect(button("Create agent", dialog)).toBeDisabled();
  await field("Agent name").fill("Backup");
  await button("Create agent", dialog).click();
  await expect(field("Agent status")).toHaveValue("Draft");
  await button("Rename agent").click();
  await field("Agent name").fill("Alternate");
  await button("Save", dialog).click();
  await expect(p.getByRole("heading", { name: "Alternate" })).toBeVisible();
  await action("Alternate", "Delete agent");
  await button("Delete agent", dialog).click();
  await expect(entry("Alternate")).toHaveCount(0);
  await undo();
  await expect(entry("Alternate")).toBeVisible();
  await entry("File reviewer").click();
  await go("Table");
  await sheet("Objects");
  const file = p.locator('tr[data-row="3"]');
  await file.hover();
  await file.getByTitle("Delete object").click();
  expect(
    (await model()).tables.agents.every((a) =>
      a.access.every((r) => r.object !== "3"),
    ),
  ).toBe(true);
  await go("Agents");
  await entry("File reviewer").click();
  await expect(p.getByText(/Object removed/)).toBeVisible();
  await sheet("Definition");
  await expect(field("Object type")).toHaveValue("");
  await sheet("Permissions");
  await expect(summary("Team")).toHaveCount(0);
  await sheet("Definition");
  await undo();
  await expect(p.getByText("File · Updated · When submitted")).toBeVisible();
  await sheet("Permissions");
  await summary("File").click();
  await expect(field("Preview")).toBeChecked();
  for (const width of [1024, 800, 390, 320]) {
    await p.setViewportSize({ width, height: 844 });
    await policy("Read", "Allow").scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        p
          .locator("main > div")
          .filter({ has: p.getByRole("tabpanel") })
          .evaluate((el) => el.scrollWidth - el.clientWidth),
      )
      .toBe(0);
    if (width === 390) await shot("phone");
  }
  await sheet("Definition");
  await expect(field("Record ID")).toHaveValue("FILE-342");
  await expect(
    field("Operating scope").evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).resolves.toBe(true);
  await p.getByText("Schedule", { exact: true }).click();
  await expect(
    dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).resolves.toBe(true);
  await shot("schedule-phone");
  await button("Remove", dialog).click();
  await expect(p.getByText(/Every Friday at/)).toHaveCount(0);
  await sheet("Delegation");
  await expect(
    field("Invokable by").evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).resolves.toBe(true);
  await sheet("Overview");
  await expect(
    overview.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).resolves.toBe(true);
  await p.setViewportSize({ width: 390, height: 844 });
  await shot("overview-phone");
  await button("Edit triggers").click();
  await expect(button("Add trigger")).toBeInViewport();
  await expect(button("Add trigger")).toBeFocused();
  await sheet("Overview");
  await button("Edit permissions").click();
  await expect(field("Object permissions")).toBeInViewport();
  await expect(field("Invokable by")).toBeVisible();
  await go("Agents");
  for (const width of [1024, 800, 390, 320]) {
    await p.setViewportSize({ width, height: 844 });
    await expect(
      directory.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).resolves.toBe(true);
    if (width === 390) await shot("directory-phone");
    if (width === 1024) await shot("directory-tablet");
  }
  await button("Add agent").click();
  await button("Research", dialog).click();
  await shot("create-phone");
  await expect(
    dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).resolves.toBe(true);
  await button("Cancel", dialog).click();
  await button("Show sidebar").click();
  await jump("Fact checker");
  await expect(p.locator("aside")).toHaveCount(0);
  await go("All agents");
  await action("Fact checker", "Edit agent");
  await expect(field("Purpose")).toHaveValue(/Check the sources/);
  await button("Done").click();
  await expect(overview).toContainText("File reviewer");
  await shot("detail-small");
  await go("Agents");
  await button("Add agent").click();
  await button("Research", dialog).click();
  const longName = "Research assistant for customer and workspace records";
  await field("Agent name").fill(longName);
  await button("Create agent", dialog).click();
  await expect(field("Instructions")).toHaveValue(/cite each source/);
  await field("Purpose").fill("Find records in the workspace.");
  await button("Done").click();
  await expect(overview).toContainText("Find records in the workspace.");
  await go("All agents");
  await expect(entry(longName)).toContainText("Find records in the workspace.");
  await action(longName, "Delete agent");
  await button("Cancel", dialog).click();
  await expect(entry(longName)).toBeVisible();
  await field("Filter by trigger").selectOption("observe");
  await shot("filter-small");
  await field("Filter by trigger").selectOption("");
  await p.setViewportSize({ width: 1280, height: 820 });
  await button("Show sidebar").click();
  await shot("all");
  await button("Actions for File reviewer").click();
  await shot("actions");
  await p.keyboard.press("Escape");
  await expect(p.getByRole("dialog", { name: "Agent actions" })).toHaveCount(0);
  await expect(button("Actions for File reviewer")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  expect(errors).toEqual([]);
  console.log(
    "Agent triggers, delegation, model limits, map isolation, history, CSV and mobile passed",
  );
} finally {
  await browser.close();
}
