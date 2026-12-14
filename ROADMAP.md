# Objectify roadmap

A designer can start a model in the browser without signing in, install the same editor for desktop use, and invite coworkers when the model is ready. Everyone on the team should know where to make the next edit.

## Which version do I edit?

| What you have                                                     | Where edits go                                                                                 |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| A private project in **Projects**                                 | The local library in this browser profile. No account required.                                |
| A shared project such as `https://app.ooux.design/p/<project-id>` | One live model. The browser, installed app and VS Code all open the same project ID.           |
| A file such as `Checkout.ooux`                                    | A portable snapshot. Preview it before choosing to restore it or start an independent project. |

**Available today** — The browser library saves private projects in IndexedDB. It supports previews, search, automatic saves, recovery, checks for conflicting edits across tabs, and CSV import and export. The production build adds optional installation and offline access. Portable files and collaboration are planned.

## 1. Launch the web app and make installation optional

**Status** — Live at [app.ooux.design](https://app.ooux.design/) on here.now. Verified DNS and HTTPS on December 13, 2026. Chrome passed checks for the welcome screen, direct links, installability, offline editing, search and reloads on the production domain. A full desktop installation and relaunch still need a manual check. See [installation and release instructions](README.md#install-objectify-and-work-offline).

- Serve Objectify at `https://app.ooux.design`. Reserve `ooux.design` for the public site. Keep the editor and installation on the same production address across releases. Support direct navigation and reloads on editor routes.
- Make the existing React and TypeScript editor a progressive web app (PWA). Add a web app manifest, icons, a standalone window and an **Install Objectify** action where supported. Browser use stays available without installation.
- Cache the editor, fonts, diagram, tables, agent views and DuckDB search assets for offline use. Show **Ready offline** after the cache succeeds. Apply updates after pending edits are safe.
- Test Chrome and Edge with the same browser profile first. [Safari gives Dock apps separate storage](https://webkit.org/blog/14445/). Explain that before installation and offer an explicit project transfer. Localhost and preview deployments also have separate libraries.

**Release check** — Create a private project, install Objectify, close all windows, disconnect, reopen and edit it. Reconnect and update the app. Verify the edit survives and the library contains one project. Test Safari's separate-library flow independently.

## 2. Add portable `.ooux` files

Use **OOUX project** as the file type and `.ooux` as its extension. Keep CSV for spreadsheet exchange and migration from earlier versions.

- **Export .ooux** downloads a versioned JSON snapshot containing the export date, full model, stable record IDs, relationships, sections, canvas layout, tables, agent definitions, model permissions and embedded images. A shared project can include its live URL. Exclude sign-in details and sharing access.
- **Open .ooux** accepts a file picker or drag and drop. Validate the format and version before writing anything. Preview the title, contents and export date. Opening a file alone leaves the library untouched.
- **Restore** asks for confirmation before replacing a private project. **Save as new project** assigns a fresh project ID. For a shared model, offer **Open live project** when its link is available. A snapshot can never silently replace the live model.

**Release check** — Export `Checkout.ooux`, restore it in a clean browser profile and compare the records, layout and images. Reopening the same file should create no duplicate. Damaged or unsupported files leave saved work intact.

## 3. Share one live model by invitation

- On **Share**, explain that the service will store the model so coworkers can reopen it after everyone closes the app. Verify the owner's email with a one-time code. Private projects stay on-device until the owner chooses to share.
- After the service confirms the initial save, switch the existing library entry to the live project. If sharing fails, keep the private project intact. Retrying must reuse the same project ID.
- Invite specific email addresses. Verify each invitee with a one-time code and check membership on the server. A link alone grants no access. Keep collaboration access separate from the roles being designed inside a model.
- Use WebSockets for live edits and presence. Persist accepted changes on the server. Keep a local cache for recovery. Start with read-only access while disconnected and preserve any unacknowledged edits for reconciliation on reconnect.

**Release check** — Two invited designers edit the same model, close both windows and reopen the link. Both changes survive. An uninvited or revoked user cannot access the live model.

## 4. Connect Git and VS Code

Check the live project URL into the repository README. Export a dated `.ooux` snapshot only when a frozen reference is useful. The VS Code extension should resolve that same live link through the invitation flow and preview local `.ooux` files with the same reader as the browser.

**Release check** — Open the repository link in VS Code and the browser. Verify that both show the same live edits and that opening a snapshot leaves the live project unchanged.

Keep native packaging optional. Revisit Electron or Tauri if designers need continuous folder watching or a background process that must run after the editor closes.
