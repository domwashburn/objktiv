# Objectify roadmap

A designer can start a model in the browser without signing in, install the same editor for desktop use, and invite coworkers when the model is ready. Everyone on the team should know where to make the next edit.

## Which version do I edit?

| What you have                                                     | Where edits go                                                                                 |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| A private project in **Projects**                                 | The local library in this browser profile. No account required.                                |
| A shared project such as `https://app.ooux.design/p/<project-id>` | One live model. The browser, installed app and VS Code all open the same project ID.           |
| A file such as `Checkout.ooux`                                    | A portable snapshot. Preview it before choosing to restore it or start an independent project. |

**Live** — The browser library saves private projects in IndexedDB. It supports previews, search, automatic saves, version history, recovery, checks for conflicting edits across tabs, portable `.ooux` files and CSV import and export. The production build adds optional installation and offline access.

**In local testing** — Phase 3 brings invite-only editing to one shared model. [Try it in two browser profiles](README.md#test-multiplayer-locally). Additional export formats are deferred.

## 1. Launch the web app and make installation optional

**Status** — Live at [app.ooux.design](https://app.ooux.design/) on here.now. Verified DNS and HTTPS on December 13, 2026. Chrome passed checks for the welcome screen, direct links, installability, offline editing, search and reloads on the production domain. A full desktop installation and relaunch still need a manual check. See [installation and release instructions](README.md#install-objectify-and-work-offline).

- Serve Objectify at `https://app.ooux.design`. Reserve `ooux.design` for the public site. Keep the editor and installation on the same production address across releases. Support direct navigation and reloads on editor routes.
- Make the existing React and TypeScript editor a progressive web app (PWA). Add a web app manifest, icons, a standalone window and an **Install Objectify** action where supported. Browser use stays available without installation.
- Cache the editor, fonts, diagram, tables, agent views and DuckDB search assets for offline use. Show **Ready offline** after the cache succeeds. Apply updates after pending edits are safe.
- Test Chrome and Edge with the same browser profile first. [Safari gives Dock apps separate storage](https://webkit.org/blog/14445/). Explain that before installation and offer an explicit project transfer. Localhost and preview deployments also have separate libraries.

**Release check** — Create a private project, install Objectify, close all windows, disconnect, reopen and edit it. Reconnect and update the app. Verify the edit survives and the library contains one project. Test Safari's separate-library flow independently.

## 2. Portable `.ooux` files and version history

**Status** — Live at [app.ooux.design](https://app.ooux.design/) since December 14, 2026. Verified the upgrade in Chromium with a project created on the previous release. A separate offline check covered saving a named version, reloading, exporting, restoring and reopening an `.ooux` file without a duplicate. See [Save and restore versions](README.md#save-and-restore-versions) for the workflow.

- Keep one current project in the library. Save a named version with a description, inspect an earlier map and its objects, or export that version without changing the current project. Keep the ten most recent automatic versions, at least 30 minutes apart during edits. Naming a version keeps it out of automatic cleanup.
- Restore into the same project after confirmation. Save the prior model as **Before restore** in the same transaction. The project and its history stay local to the browser profile and site.
- **Export .ooux** writes a single versioned JSON snapshot with its export date, project and record IDs, relationships, sections, layout, tables, agents, model permissions and embedded images. It excludes local history and account access.
- **Open .ooux** or drop a file to validate and preview it before writing. Match by project ID. Offer to open the existing project, restore the snapshot or **Save as new project** with a new ID. On a new device, opening the file preserves its ID.

**Release check** — Upgrade a populated library, save a version offline, reload, restore and recover via **Before restore**. Open the same export twice in a clean profile and verify one library entry with matching layout, images and data. A damaged file, stale tab or failed restore must leave the saved model intact.

## Deferred. Explore additional exports

Start every export from the current model or a selected version. Freeze that state for preview and download. Keep processing on the device and leave the project and history untouched. Use the same sample model to compare these options.

| Format             | Who uses it and why                                   | What to include                                                                                                       | Status        |
| ------------------ | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------- |
| `.ooux`            | Designer moving or backing up a project               | One complete, reopenable model with stable IDs                                                                        | Live          |
| CSV                | Analyst importing records into another tool           | Existing model, object and relationship rows                                                                          | Live          |
| SVG / PNG          | Designer placing a diagram into a deck or design file | Whole map, section or selected path. Vector labels for zooming and a high-resolution PNG for pasting                  | Explore first |
| PDF                | Stakeholder reviewing without Objectify               | Overview followed by readable section maps and an object reference with definitions, attributes, actions and links    | Explore first |
| Excel `.xlsx`      | Team checking requirements and gaps                   | Filterable sheets for objects, attributes, relationships, actions and permissions joined by stable IDs                | Explore next  |
| PowerPoint `.pptx` | Designer facilitating an editable walkthrough         | An overview, a path such as Workspace → Folder → File and one object detail per slide, with editable titles and notes | Explore next  |

**Proposed first build** — Use the same diagram drawing for SVG, PNG and PDF. Start with a diagram export, then add page layout for PDF. Preview the scope, version, export date and page count. Let the designer exclude images, private notes and agent instructions from review material. Keep full project backups intact.

**Decision check** — Ask a designer to paste a selected path into a deck and a reviewer to follow the same path in the PDF. Try a large model and long labels. Check that connectors, labels and section boundaries remain legible, nothing gets clipped at a page break, and excluded details stay out of the file. Prioritize slides if teams need to edit the story, or Excel if they need to filter and reconcile records.

## 3. Share one live model by invitation

**Status** — Built on `codex/multiplayer` for local testing. The hosted app remains on Phase 2. A local Node service keeps the model and version history in SQLite. The owner can invite viewers or editors, change access, revoke access and transfer ownership. Verified viewers can follow the live model without accessing history or changing it. Verified editors can join through a stable link, co-edit, see presence and save named versions. The local test inbox simulates email.

- On **Share**, explain that the service will store the model so coworkers can reopen it after everyone closes the app. Private projects stay on-device until the owner chooses to share. The first sign-in creates an account through an email code or a configured Google or ChatGPT provider.
- Require beta access to create or take ownership of shared models. The administrator can grant access directly or use [single-use beta codes](README.md#accounts-and-beta-invites). A project invitation grants the assigned role for that project without requiring a beta code.
- The [admin console](README.md#administration) manages accounts, sessions and beta invitations. Its overview shows shared service usage and a range for private models from browsers that opt in. The estimate covers the latest report per browser in the last 30 days. Administration confers no access to model contents.
- Optional [location analytics](README.md#app-opens-by-location) count online app opens by country and U.S. state over 30 days. A trusted proxy supplies coarse codes. The console groups locations with fewer than five opens and keeps analytics separate from account and model data.
- After the service confirms the initial save, switch the existing library entry to the live project. If sharing fails, keep the private project intact. Retrying must reuse the same project ID.
- The original browser recognizes project IDs in existing snapshots and offers to open the shared project. Never put sharing credentials into files.
- Invite specific email addresses. Default to **Viewer**. Apply permission changes to open sessions and recheck the role before accepting any edits. Match the verified email to project membership on the server. A link alone grants no access. Keep collaboration access separate from the roles being designed inside a model.
- Use WebSockets for live edits and presence. Persist accepted changes on the server. Pause shared editing while disconnected and preserve unacknowledged edits for reconciliation on reconnect.

**Remote pilot** — Keep production on here.now. For this beta, Neon sends sign-in codes. Owners grant each person access by email and copy the private link to share themselves. Use the separate [multiplayer pilot](README.md#multiplayer-pilot) at [test.ooux.design](https://test.ooux.design/) and a dedicated Neon Postgres database. Both sites show a Beta chip. The browser still owns private models. Shared models have one authoritative history in Postgres. The server checks live roles before sending or accepting changes across instances. Use a restricted database login, trusted HTTPS origin and beta administrator. Verify backups and set up SMTP before production. Test registered OAuth clients before enabling their buttons. ChatGPT website sign-in requires [OpenAI approval](https://developers.openai.com/siwc/request-client-id). Test two separate devices with real delivery and a restore from backup before switching the public domain.

**Later** — Add feature toggles and an administrator control to enable or revoke a user’s beta entitlement. Keep entitlement separate from individual viewer and editor permissions.

**Release check** — Two invited designers edit the same model, close both windows and reopen the link. Both changes survive. A viewer follows changes live, can edit after promotion and immediately loses editing rights on demotion. An uninvited or revoked user cannot access the live model.

## 4. Connect Git and VS Code

Check the live project URL into the repository README. Export a dated `.ooux` snapshot only when a frozen reference is useful. The VS Code extension should resolve that same live link through the invitation flow and preview local `.ooux` files with the same reader as the browser.

**Release check** — Open the repository link in VS Code and the browser. Verify that both show the same live edits and that opening a snapshot leaves the live project unchanged.

Keep native packaging optional. Revisit Electron or Tauri if designers need continuous folder watching or a background process that must run after the editor closes.
