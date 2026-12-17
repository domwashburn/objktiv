# Objectify

Run `npm ci` and `npm run dev` to start the browser app. Use `npm run build` to type-check and bundle. For the interaction checks, run `npx playwright install chromium` and then `npm test` with Vite running on localhost port 5173. Set `OBJECTIFY_URL` to test another port and `CHROMIUM_PATH` to use an existing Chromium executable.

## Test multiplayer locally

Use Node.js 24 or newer. Run `npm ci` once, then `npm run multiplayer`. This builds the multiplayer client in `dist-live/` and starts one Node process at [127.0.0.1:5273](http://127.0.0.1:5273/). The regular dev and static builds keep the private workflow. There is no separate database setup.

1. Open a sample or private model. Choose **Share**, enter `owner@example.test` and choose **Send code**. Open the [local test inbox](http://127.0.0.1:5273/local-inbox) and use the newest code for that address. Choose **Start sharing**.
2. Enter `editor@example.test` and choose **Editor** or leave the default **Viewer** for read-only access. Choose **Invite**. Copy the project link and paste it into a private window or another browser profile on the same computer. Two normal tabs share one sign-in.
3. Verify the invited address through the same local inbox. Put the windows side by side, rename an object in **Table** as the owner and watch the other window update. In **Share → People with access**, select the role beside a person to switch between **Viewer** and **Editor**, resend a pending invitation or remove access. To transfer ownership, first give the editor beta access using the steps below.
4. Wait for **Synced**, close both windows and reopen the link. Restarting the server with the same data directory also keeps the model and membership.

**Local testing only.** By default, this server listens on the loopback interface. Anyone with access to the test inbox can read its codes. Use sample data and test addresses. Messages expire after ten minutes and no real mail is sent. Keep the local inbox off public tunnels. The deployed site and this local address have separate libraries.

### Accounts and beta invites

Private editing needs no account. Start a model straight from the welcome screen. To collaborate, choose **Sign in** on that screen, the editor toolbar or in **Projects**. Enter your email, press **Enter**, then type or paste the six-digit code and press **Enter** again. Local testing uses the test inbox. The beta sends the code by email.

Signing in on the welcome screen opens **Projects**. Signing in from the editor keeps your model open and private. The first sign-in creates an account for that email address. Only **Share → Start sharing** moves a private model to the collaboration server. Select your initial in the toolbar to return to Projects or sign out.

| You want to | How it works |
| --- | --- |
| View or edit a teammate’s model | The owner invites your email from **Share** and sets your role. Sign in with that address. The invitation only covers that model and needs no beta code. |
| Create shared models or take ownership | Sign in, choose **Projects → Beta access**, enter a beta invite code and choose **Activate beta access**. You can also enter the code from **Share**. |
| Give a coworker beta access | Choose **Projects → Admin → Invitations → Generate invite code**. Copy it immediately and send it privately. Anyone signed in can redeem it once within seven days. For an existing account, you can also grant beta access under **Users**. |

The default local test administrator is `owner@example.test`. For SMTP, set `OBJECTIFY_BETA_ADMIN` to the administrator’s email address. Without it, no one can issue codes in SMTP mode. Administration gives no access to other people's models. Owners from the previous multiplayer build keep creator access. Codes are stored as hashes with a four-character hint. The six-digit email code signs you in and expires in ten minutes. A beta code starts with `OOUX-` and unlocks sharing for one account.

### Administration

Open [Admin](http://127.0.0.1:5273/admin) and sign in as `owner@example.test` using the [local test inbox](http://127.0.0.1:5273/local-inbox). You can also choose **Admin** in Projects while signed in with the configured administrator address. The server checks this address on every administrative request.

- **Overview** shows verified accounts, accounts with unexpired sessions, open shared model connections, shared models, the local model estimate, app opens by location, database size and recent access and beta code changes. Refresh to get current numbers. The database size includes allocated pages for data and indexes and excludes the write-ahead log.
- **Users** lets you search by email, grant beta access, revoke all sessions, suspend an account or restore it. Revocation disconnects live tabs and allows a fresh sign-in. Suspension also blocks new sign-ins until restored. The person's ownership and model permissions stay intact. Administrators cannot change their own account here.
- **Invitations** lists unused beta codes and their expiry dates. Revoke unused codes here and see who redeemed a code. The full code appears only when generated. Earlier builds deleted redeemed and revoked codes, so their history cannot be recovered. Model owners still manage viewer and editor invitations inside each model.

**Local model estimate.** Reporting starts off. In **Projects**, select your email and enable **Share an approximate local model count**. The setting applies to this browser profile across sign-ins. When a signed-in user opens or refreshes Projects, the browser can report the size range of its private library (0, 1–3, 4–9, 10–24, 25–49 or 50+). This excludes shared entries and versions. The request carries a random browser key and a range index. No private project IDs, names or contents are sent. The server verifies the session, stores a hash of the key with the range and update time, and keeps no account link in the count table.

The overview adds the latest ranges from reporting browsers over 30 days and shows the number of contributors. A dash means there are no reports. A zero means reporting browsers had no private models. Separate profiles count independently, even if they contain copies of the same model. Turning reporting off removes the report when connected. If storage is cleared or removal cannot reach the server, the previous report ages out. Signed-out use and the standalone private build never submit local model counts.

### App opens by location

**Admin → Overview** shows country totals and a U.S. state breakdown for today and the preceding 29 UTC days. The unit is an online app load. A reload adds another open, switching views adds none, and the same person can contribute many opens. The network location can reflect a VPN or corporate gateway. A country or state needs five opens before its name is shown. The remaining opens, including unavailable locations, appear under **Other or unknown**. The state breakdown appears once the U.S. reaches five opens.

This feature is off by default. Once enabled, signed-in and signed-out browsers make a separate same-origin request with an empty JSON object and no credentials or project path. The admin page, OAuth returns and offline launches skip it. The app honors Global Privacy Control and Do Not Track. It never asks for device location. Only the UTC day, country code, U.S. state code and counter go in the analytics table. There is no link to an account, browser key, IP, model or exact access time. This is independent of the opt-in local model count.

On Vercel, set `OBJECTIFY_LOCATION_STATS=1` in the preview environment and rebuild. Only the platform’s country and region headers are used there.

For a self-hosted Node server, set `OBJECTIFY_GEO_KEY` to a random secret shared only with the reverse proxy. On `POST /api/open`, have the proxy **replace** these headers using its own trusted data, stripping any values supplied by clients. Keep the secret out of client builds, responses and access logs. Disable request logging on this path if you want to avoid a separate record of visits at the proxy.

| Header | Value supplied by the proxy |
| --- | --- |
| `X-Objectify-Geo-Key` | Same secret as `OBJECTIFY_GEO_KEY` |
| `X-Objectify-Country` | Two-letter country code, such as `US` or `CA` |
| `X-Objectify-Region` | Optional two-letter U.S. state code or `DC` |

For example, a trusted Cloudflare deployment can map [Cloudflare’s location headers](https://developers.cloudflare.com/rules/transform/managed-transforms/reference/#add-visitor-location-headers) `CF-IPCountry` and `CF-Region-Code` to those two codes. Only use headers from a verified upstream. Objectify does no external IP lookup. Restart the service after changing the key. The private static build has no reporting code. Run `npm run test:multiplayer` to check the breakdown with simulated traffic locally.

### Optional Google and ChatGPT sign-in

Email codes work on their own. Add the desired provider variables to the server environment or the ignored `.env.local` file and restart `npm run multiplayer`. Keep secrets out of `VITE_` variables. Register the exact callback at the provider. For a hosted server, replace the local origin with `OBJECTIFY_ORIGIN` and use a separate registered client. Use a provider-approved origin for real sign-in testing.

| Provider | Server variables | Local callback |
| --- | --- | --- |
| [Google OAuth web application](https://developers.google.com/identity/protocols/oauth2/web-server) | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | `http://127.0.0.1:5273/auth/google/callback` |
| [Sign in with ChatGPT for websites](https://developers.openai.com/siwc/website) | `OPENAI_CLIENT_ID`, `OPENAI_CLIENT_SECRET` | `http://127.0.0.1:5273/auth/chatgpt/callback` |

[OpenAI requires partner approval](https://developers.openai.com/siwc/request-client-id) for website sign-in. Use a registered OAuth client. An API key cannot enable this button. Only for a registered public client, omit the secret and set `OPENAI_CLIENT_AUTH=none`.

Buttons appear only for configured providers. The server requests identity scopes, checks the signed ID token, and links the provider’s issuer, client and subject to the verified email account. It discards provider tokens and issues its own seven-day session. A missing or unverified address, a conflicting identity or a [Google address outside Gmail and Workspace](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token) requires email verification through Objectify. Model contents stay out of the sign-in requests.

The [Google sign-in asset](https://developers.google.com/identity/branding-guidelines) and [ChatGPT sign-in asset](https://developers.openai.com/siwc/website) are bundled locally. The browser contacts the provider only when the user chooses it.

### Shared projects

- Starting a share moves the current model to one server project with the same ID. The local library keeps a reference. Previously saved private versions stay in the original browser and are labeled **Private** there. Sharing access is independent of the roles and permissions described inside a model.
- In **Projects**, use **•••** on a shared card to copy the private link. Owners and editors can download the latest saved revision as an **.ooux** file or export a CSV. These actions work without opening the live editor.
- Owners can use **Manage collaborators** to invite people, change roles, and remove access. To transfer ownership, open the role menu of an editor who has joined and has beta access. The previous owner becomes an editor.
- Choose **Unshare and make local** in Projects or **Make local** in the Share dialog to move the latest synced model and its shared versions into this browser. Earlier private versions in this browser stay with the model. The browser commits the local data before the server ends sharing. If the model or its history changes during the move, review the change and retry. The old link stops working, connected collaborators lose access, and sharing again creates a fresh link with no invitations.
- **Delete → Delete everywhere** removes the selected shared model, all its versions, pending invitations and active access. It also clears this browser’s associated records. An owner's other browsers reconcile prior local history when they next open Projects online. Deletion leaves independently downloaded files and unrelated private models alone. Both deletion and unsharing retire the link ID on the server. Only unsharing keeps a hashed receipt so the browser can recover a move if the response went missing.
- If the WebSocket stalls or fails to open, the editor switches to authenticated HTTP requests that wait for change notifications. Both paths check current permissions under the model lock. Going back to a private project leaves the session intact. A tab remembers the last verified email for offline display. Shared data and account controls require the server.
- Open **People** beside **Share** for online collaborators. Owners and editors also see offline members and pending invitations. The same color identifies each person on the canvas and in the header. Other participants see your pointer, drags, new object drafts and supported fields as you type. These previews are temporary. Card expansion settings are saved for everyone.
- Open **Follow** in the shared canvas header, then choose **Follow** beside a collaborator to track their canvas center and zoom. A screen border matches the person you follow. Pan or press **Esc** to leave. Choose **Spotlight** beside your own name to invite everyone to follow you. Each person can accept or dismiss the invitation. **End spotlight** releases the people who accepted.
- Owners and editors can choose **Follow → Gather** to bring other active participants to their view after five seconds. Press **Esc** during the countdown to stay where you are, or choose **Join now**. **End gather** releases the group. Hidden tabs and people in the middle of editing are skipped.
- Press **L** outside a text field or select **Laser pointer** in the canvas toolbar. Move to point without dragging objects. Press **L** again or **Esc** to stop. Viewers can also point, follow and spotlight.
- Select an object or relationship and click the link icon beside the zoom controls to copy a direct link. With nothing selected it copies the center and zoom of the current view. You can also use **⌘L** or **Ctrl+L** where the browser permits. Links never grant access.
- **Viewer** is the default for new invitations. Viewers use the same diagram, search, pan, zoom, inspect objects and relationships, and isolate paths. They see active participants and share their cursor. Only editors and owners can change the diagram or browse the table and agents. The server blocks writes, version history and access management, and withholds the list of invitees. Only invite people you trust with the full current model, including notes and agent instructions.
- Role changes apply immediately to open connections. People who were already editors keep that role on upgrade. If someone loses editing access while offline, their pending changes are discarded when they reconnect. They’ll see a notice about unsent edits.
- Editors can change the model, save versions and preview shared history. The owner controls invitations, removals, ownership transfers, shared version management and restores. A restore also saves **Before restore**. Transferring ownership makes the former owner an editor. Removing someone closes their active connections. It cannot recall previously downloaded files.
- The editor shows **Syncing…** until the server commits a batch. A teammate’s change clears the main Undo stack to prevent undoing their edits. The record editor keeps the open draft stable and merges other fields on close. If two changes to one text field conflict, compare the values and choose which to keep. For structural conflicts, save the unsynced work before reopening the shared version.
- Editing pauses while disconnected. Reconnecting rechecks access and applies pending changes over the latest state. The tab attempts to preserve unacknowledged fields in session storage across reloads, subject to browser limits. Opening a shared link needs the server. Private projects still work offline.

### Running the collaboration service

The local server uses SQLite in `.objectify-live/` with a write-ahead log. The database stores shared projects, changes, versions, membership and hashed sessions. Set `OBJECTIFY_DATA` to use another persistent directory and `PORT` to change the listening port. Run a single instance for each database. A room lives in memory while people are connected. WebSockets carry field changes addressed by record ID, batched at 55 ms with one outstanding write per tab. The service journals changes before broadcasting them and periodically compacts the journal. Each model is limited to 16 MiB.

For a self-hosted deployment, put this Node service behind HTTPS with WebSocket upgrades, preserve the original Host header and set `OBJECTIFY_ORIGIN` to the exact HTTPS origin without a trailing slash. Configure `SMTP_URL`, `MAIL_FROM` and `OBJECTIFY_BETA_ADMIN` on the server. Disable query string logging for OAuth callback paths. Public mode refuses to start without mail configuration and disables the test inbox. Use a separate data directory for real email identities. Configure database backups and test mail delivery before inviting coworkers. The static here.now build does not run this service.

Run `npm run test:multiplayer` for isolated browser tests with temporary SQLite data, local mail and simulated OAuth providers that issue signed test tokens. Live provider verification requires registered clients. The test uses the same `CHROMIUM_PATH` option as the editor checks.

### Multiplayer pilot

Open [test.ooux.design](https://test.ooux.design/) for multiplayer. The [administrator](https://test.ooux.design/admin) signs in with their configured email. For a model, choose **Share**, sign in with the six-digit code from Neon, and choose **Start sharing**. Enter a coworker’s email, select **Viewer** or **Editor**, then choose **Add** and **Copy link**. Send the link yourself. Each person enters their own code. The link contains the project ID and conveys no permissions. Remove someone under **People with access** to disconnect them.

Keep the [beta project](https://vercel.com/dw-design/objectify-beta) separate from the local-only editor. Keep the server settings below in **Preview**. Choose [Vercel Authentication with Standard Protection](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/vercel-authentication#how-to-manage-vercel-authentication-with-the-api) (`all_except_custom_domains`). This lets coworkers open `test.ooux.design` while generated deployment URLs require Vercel sign-in. Keep this project's custom domains limited to the test site. Shared models require an account verified with the invited email address. Never copy the local test database or inbox to the cloud.

1. Create an isolated Neon Postgres database near the Vercel function region. Apply [postgres.sql](collaboration/postgres.sql) as the owner. Create a dedicated login named `objectify_runtime` without ownership or elevated role memberships. Generate its password privately and apply [grants.sql](collaboration/grants.sql) as the owner. Keep the database owner credentials outside the app.
2. Put the runtime login’s pooled URL in `DATABASE_URL` and its direct URL in `DATABASE_URL_UNPOOLED` in [Vercel settings](https://vercel.com/dw-design/objectify-beta/settings/environment-variables). Both must point at the same Neon branch and database. Verify the credentials and branch after connecting any Marketplace integration. Never use a `VITE_` prefix for secrets.
3. Set `OBJECTIFY_ORIGIN` to `https://test.ooux.design` without a trailing slash, plus `OBJECTIFY_BETA_ADMIN` to the administrator’s address. For the preview, enable [Neon email OTP](https://neon.com/docs/auth/guides/plugins/email-otp) on the isolated branch, require verified email, disable localhost redirects and register the exact test origin. Store its server endpoint as `NEON_AUTH_BASE_URL`. The server accepts a verified email that matches the original challenge and issues its own session. Neon credentials stay on the server. Objectify owns model permissions and revocation.
4. Deploy as a preview. `npm run build:preview` checks the database role, live notifications and Neon Auth endpoints during configured preview builds. It uses no application rows and sends no emails. Assign the verified build to the `test.ooux.design` domain in the beta project. Verify that the custom domain opens in a fresh browser without Vercel sign-in, the generated deployment URL remains protected, and the model link prompts for an email code. Test real delivery and session expiry with test accounts, then invite a viewer, change their role and revoke access from another browser. Check backup recovery before relying on shared data. In Namecheap, point only the `test` CNAME at the value Vercel shows for this project. Leave `app` on here.now.

[WebSockets on Vercel](https://vercel.com/docs/functions/websockets) carry edits to a Node server. The server commits each accepted revision in Postgres. A direct connection listens for [Postgres notifications](https://www.postgresql.org/docs/current/sql-notify.html) while tabs are connected. Model notifications contain a worker identifier and a model ID or refresh signal. A separate encrypted notification channel carries temporary interactions between workers. If a WebSocket upgrade fails, the browser sends the latest interaction over HTTPS and receives previews through an authenticated streaming response. A separate long poll carries saved edits and presence. Each server checks the live session and membership before sending data. A dropped connection reconnects through a fresh permission check. The hosted limit is 4 MiB for a shared model and the initial upload including its JSON envelope. The local service retains its 16 MiB limit.

This setup uses [Neon’s shared sender for testing](https://neon.com/docs/auth/production-checklist). For automatic invitation emails or production, configure `SMTP_URL` and `MAIL_FROM` with an authorized TLS mail provider. SMTP takes precedence and handles both codes and invitations. Add OAuth credentials only for registered callback URLs.

The API returns 503 if its required settings are missing. The test inbox and SQLite server are excluded from the deployment. Private browser projects remain usable. The offline cache only holds the editor shell. Access revocation cannot recall content already seen or saved by a collaborator.

### Security checks

- Keep both sites off public directories, including the here.now profile. Check that `/robots.txt` serves plain text with `User-agent: *` and `Disallow: /` on each hostname, including the here.now address. Without that file, here.now served `Allow: /`. Verify the HTML contains `noindex` and the beta also returns the `X-Robots-Tag` header.
- These are requests to crawlers. A crawler blocked by `robots.txt` may never see `noindex`, so [a link can still appear in search](https://developers.google.com/search/docs/crawling-indexing/robots/intro#limitations). Model confidentiality depends on server-side access checks.
- Run `npm run test:multiplayer` to build, check the upload boundaries and exercise access controls with disposable users, including a simulated Neon code exchange and copied-link access. After a build, `npm run test:security` runs the focused checks alone.
- For the same tests against Postgres, set `OBJECTIFY_TEST_SOCKET` to a private local Unix socket directory and set `PGUSER` and `PGPORT` for a disposable test cluster. The test administrator needs permission to create a database and a role. The runner creates randomly named test resources, runs two workers under restricted grants and removes its own resources on exit. It does not use hosted credentials.
- Builds reject links, unexpected public files, source maps and secret files. Deploy only the intended build. Crawler requests or a single-page app returning its index page do not establish that a file was exposed. Verify the active release manifest and response content before drawing conclusions. If a secret is ever published, revoke it at the provider, rotate it, and replace affected builds.

## Production address

See the [Objectify roadmap](ROADMAP.md) for release milestones, `.ooux` project files, invitation-only collaboration and VS Code integration.

Use `https://app.ooux.design` for the installed app and everyday work. Objectify is hosted on here.now. Namecheap manages DNS for `ooux.design`. The DNS entry for the local-only editor is a CNAME with host `app` and value `fallback.here.now`. After [here.now verifies the hostname](https://here.now/docs#custom-domains), the Objectify site belongs at the root of that subdomain. Keep the apex and `www` separate.

Each browser profile keeps a separate project library for each site address. Projects saved on localhost or a preview site won't appear automatically at `app.ooux.design`. To move a project between builds that support project files, choose **Export .ooux** at the original address, then **Open .ooux** at the destination. Check the preview and open the project there. For older builds, use CSV. Continue editing in one library. Separate libraries do not sync.

## Install Objectify and work offline

Open the production build online once. From **Projects** or the model-name menu, choose **Install Objectify** for installation options. You can also search for it in the command palette. Installation is optional. Wait for **Ready offline** before disconnecting, even if you already have an app icon.

- **Chrome and Edge** offer an install prompt on supported devices. Use the same browser profile and site address to keep the same local library.
- **Safari on Mac** uses **File → Add to Dock**. On iPhone or iPad, use **Share → Add to Home Screen**. [The installed app has separate storage](https://webkit.org/blog/14445/). Choose **Export .ooux** before moving a project, launch the app online and choose **Open .ooux** on the welcome screen. Wait for **Ready offline** in the new app.
- **Offline setup failed** means the editor download was incomplete. Check your connection and available storage, then choose **Retry offline setup**. The app cache contains static resources. Project data stays in IndexedDB.
- **Update ready** means the next version has downloaded. Finish any open drafts and wait for **Saved locally**. Close all Objectify tabs and windows, then reopen the app. It never forces a reload during an edit.

### Test and deploy

Run `npm run build` then `npm run preview` to test the production app on a loopback address. The development server skips the service worker and install controls. Keep development and preview on different ports. Run `npm run test:pwa` for an isolated production test with a temporary server and browser profile. Set `CHROMIUM_PATH` to a Chrome or Edge executable, or use `PWA_BROWSER=webkit` with Playwright WebKit installed. The test simulates accepting an install prompt without installing an app on the computer.

Publish only the contents of `dist/` to the existing here.now site `sacred-ravine-5vcj` with SPA routing enabled. Use the authenticated here.now publisher with `dist --slug sacred-ravine-5vcj --spa` from the repository root. Check the live version before updating. Keep credentials and local publish state out of Git. Reusing the site preserves the custom domain across releases.

The Vite build generates `sw.js` from the editor, lazy views, fonts, icons and DuckDB worker and WebAssembly assets. If the logo changes, run `node pwa/icons.mjs` with Playwright Chromium installed before rebuilding. Check that `.wasm` is served as `application/wasm` and `.webmanifest` as `application/manifest+json`. Verify a direct visit to `/table`, wait for **Ready offline**, then disconnect and reload `/agents` and the diagram. The optional `vercel.json` only applies to Vercel deployments.

## Getting started

On your first visit or after choosing **New model**, pick a starting point.

- **Brain dump** accepts one section per line, such as `Sales: Customer, Order` and `Catalog: Product, Category`. Objects on unprefixed lines stay unassigned and appear outside section frames. Repeated section names ignore case. The first occurrence of an object determines its section.
- **Ecommerce**, **Project planning** and **Publishing** include editable objects, definitions and relationships. Renaming a template object keeps its connections.
- **Skip and start blank** opens an empty model immediately. Closing the guide leaves your current model intact.

Name the model, define objects and connect them with phrases like “Customer places Order”. Use either endpoint menu to connect objects across sections, including existing sections when replaying. Leave definitions or verbs blank to finish later. In **Actors**, choose Admin, User or Guest, enter custom system roles, or add access levels for people or agents. New names have no grants. Existing permissions and built-in access level defaults stay in effect.

Choose **Create model** to open the diagram. A new model gets its own place in Projects. Closing the guide before you finish keeps your current model open.

**Don’t show again** turns off automatic launches in this browser, including guide updates. Search for **Getting started** with **⌘ + /** or **Ctrl + /** to reopen the guide or clear the checkbox. Replaying the guide adds a section to the current map only when you finish. Undo removes the addition.

When publishing a revised guide, increment `version` in `components/Guide.tsx`. People who saw an earlier version will see the update once unless they opted out. The command palette marks unseen revisions as **Updated**.

## Working with the map

- Press **⌘ + /** on Mac or **Ctrl + /** elsewhere, or click the magnifying glass in the toolbar. Search for an object, section or relationship. Use **↑** and **↓** to move, **Enter** to open and **Esc** to close. Try typing **Add relationship**, **Actions** or **Keyboard shortcuts**. Inside the expanded editor, the same shortcut searches the current model and follows the chosen record in the breadcrumb trail.
- Double-click a section heading on the canvas or in the sidebar to rename it. Sidebar objects support the same gesture. With a sidebar row focused, press **F2** or **Enter** to edit. Press **Enter** to save, **Esc** to cancel or **Space** to activate the row.
- Drag a sidebar section heading or use **Alt + ↑ / ↓** to reorder sections in the sidebar and Sections table. Existing canvas positions stay put. Drag a row onto another section to move its object, or between rows for manual ordering.
- Hold **⌘** or **Ctrl** and drag from one object to another to create a relationship. Use any combination of sidebar rows and canvas cards. Press **Esc** during a drag to cancel.
- Click a card to edit it. Enter comma-separated actions, one view per line, and an access description. Add a reference image and prototype URL in the same panel.
- Hover over a card and drag the bottom connector onto another handle or into empty space. Dropping into space opens a menu. Drag from the top for an incoming connection.
- Click a line or its label to edit direction, style and color. Each relationship has two endpoints. An object can participate in any number of relationships.
- Press **⌘ + Shift + I** on Mac or **Ctrl + Shift + I** elsewhere to **Isolate path**. You can also use the focus icon in the inspector or expanded editor, or search for the command in the palette. With nothing selected, choose an object or relationship from the search results.
- Scroll to pan, hold Space to drag, or use the hand tool. The lower left toolbar arranges the graph and collapses cards. Press Shift+1 to fit the diagram, / to search, and ? to see shortcuts.
- Click a section name to collapse its list, its count to filter the map and table, or its plus button to add an object there. Search reveals matches in collapsed sections. In Table, edit cells directly. Click a row icon to open the inspector.
- Names that match after trimming and ignoring case stack together. Review both objects before merging. Consolidation keeps the selected object's details and redirects the other's links. Undo is available within the current session.

## Isolate path

The path view follows incoming links back to their sources and outgoing links to their destinations. Selecting a relationship traces the paths through that specific link. Both and None allow travel in either direction. The view includes records outside the current filters and can preview unsaved edits in the expanded editor.

Click a card or line to trace its path. Use **Alt + ←** to go back or **Shift + 1** to fit the path. Press **Esc** or repeat the shortcut to return to your previous view. Exploring paths leaves your map layout, filters, and draft intact.

## Creating and expanding records

**Add object** starts saving locally once you give the object a name. Choose **Done** to finish. For quick entry, double-click empty canvas space and press Enter to accept the name or Escape to discard it.

Click **Expand details** in the inspector, press **E** with a record selected, or use the expand icon on a card or object row. The inspector saves edits immediately. The expanded editor also saves as you work. Choose **Done**, press **Command/Ctrl+Enter**, or close the editor to return to the model. While the editor is open, **Undo** and **Redo** step through individual edits, including changes to linked records. Use **⌘/Ctrl+Z** and **⌘/Ctrl+Shift+Z** outside text entry. After you close the editor, one Undo reverses the entire session.

- Use **Link or create** to connect another object. Follow a sentence to open the other object, or click its pencil to edit the relationship. Hover over a breadcrumb arrow or focus it with **Tab** to see the full relationship in source-to-target order, such as **Workspace stores File**. Select a breadcrumb to return to that step. **Alt+←** goes back one step and **…** reveals earlier steps on narrow screens.
- **Previous** and **Next** or **Alt+↑ / ↓** browse peers. From a table, they follow the visible row order, including filters and collapsed groups.

## Card sections

The card order is **Attributes**, **Actions**, **Views**, **Access**, **Roles**, **Related Objects**. Access levels such as Owner and Viewer appear under **Access** on the card and **Access levels** in Table.

- New objects start with two editable groups under **Attributes**. **Metadata** contains Date created, Created by, Last edited and Last edited by. **State** starts with Status. Choose **… → Fill with defaults** on State to add Draft, Published and Archived as allowed values for Status. Existing choices are preserved. These describe the model and have no effect on permissions. Older objects can use **Add missing starter groups**.
- Use **+** to add an attribute and **… → Add sub-attribute** to nest fields up to three levels. For example, **Address → Street** can contain **Street name**, **Street number** and **Unit number**. Press **Enter** for another entry at the same level. Drag a parent to move its whole group, or drag a field to reorder it among siblings. When you open an older model, entries below the third level move up to that level in reading order.
- Choose **… → Allowed values** on a field to define its choices, one per line. For example, **Address use** might allow **Shipping** and **Mailing**. Click the value count to edit the list. Clear the list to return to a field without preset choices.
- Use **Related Objects → +** to search by name. Choose an existing card, or use **Add without a card** for a new name. **No card** results show which objects already use that name. Select a result or press **Enter** on an exact match to reuse it. Renames and definition edits apply everywhere it's used. Removing it from one card keeps the other uses.
- Choose **… → Create card** to give a shared entry one card and connect every use. **Link existing card** connects the uses to a card you already have. In **New object**, choose **Link to this card** on a suggestion to bring its relationships into the model.
- Use **Group with others** to connect different names to the same card. For example, Shipping address and Mailing address can both link to Address and keep their local names.
- Select a row and press **Delete** or **Backspace**, or use its **…** menu. Confirm removal or press **Escape** to cancel. Removing a link keeps both objects. Removing a role or access level here affects only the current object. Undo restores the change.

Click a section heading to expand or collapse it. The canvas makes room while a card is open. Inline edits save immediately. The permission grid collects edits until you choose **Save permissions**. One Undo reverses the whole save.

- For Attributes, Actions, Views, Access and Roles, hover over a row and drag the grip on the left to reorder it, or focus the grip and press **↑** or **↓**. Press **Escape** to cancel a drag. Each card keeps its own access level and role order.
- Use **+** beside **Actions** or **Views** to add an entry. Double-click an entry or press **F2** to edit it in place. Press **Enter** to save or **Escape** to cancel. Use **…** to remove it.
- Every object starts with **Create**, **Read**, **Update**, **Delete** and **Comment**. Older models get any missing defaults once, after the existing actions. You can rename, reorder or remove these rows on each card. Renaming a row keeps its permission kind. To restore a removed default, add its original name with **+**.
- Click **Assign** or the names beside an action to choose who can perform it. Search for an existing role or access level, or type a new name and choose **Create**. Creating one here grants only this action. **Action matrix** opens the same settings for the whole object.
- **Access** lists levels such as Owner and Viewer that describe a person’s relationship to a particular record. **Roles** describe the person’s standing in the application. Use **+** beside either heading to open the permission grid. Click a permission summary on a row to open the grid at that entry.
- Check a name for its preset permissions or select individual cells. Use the bottom row to add a custom access level or role with Read on this object. Edit its grants before saving. Unchecking a name removes it from this object and keeps its definition in the model.
- Double-click a name under Access or Roles to quickly grant or revoke Read. Rename shared roles and access levels in the table. Custom object columns and their values are available in **Objects** and in the expanded editor.

## Moving between the diagram and table

Use the Diagram and Table tabs to resume work where you left off. To follow a specific object or relationship, open its inspector and use **Show in table** or **Show on diagram**. That jump reveals the record even if you had collapsed its group or filtered it out.

- Open **Columns** to choose visible columns. Drag a column edge to resize, double-click it to reset, or click the header to sort. Each table remembers its settings and scroll position during this session.
- Filter rows by the contents of visible columns. In Objects, Actions and Views, use the grouping control to switch between a flat list and collapsible groups.
- In **Related objects**, search and select a name to add or remove a link. In **Relationships**, use **Grid** to edit endpoints, labels and line styles. Switch to **List** to read each relationship as a sentence. Click one to edit it in the inspector. Both layouts share search, sorting and selection.
- Use Tab or the arrow keys to move through cells. For long text, click away or press Command/Ctrl+Enter to save. Escape cancels the edit.

## Modeling access

Open **Access → +** on a card to choose the role scope above the action grid. File, Folder and Workspace start with access levels in the example. Older role-based models retain their permissions.

| Scope               | What grants access                                                                                                     |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Access levels only     | A person’s access levels on the record determine their permissions.                                                       |
| All roles           | The person must have a role. Their access levels grant the actions.                                                       |
| Selected roles      | The person must have one of the selected roles. Their access levels grant the actions. An empty selection grants nothing. |
| Roles or access levels | Either source can grant an action independently.                                                                       |
| Roles               | Role grants alone apply. Select this mode in the inspector or **Access → Matrix**.                                     |

For example, choose **Selected roles**, select **Admin** and **User**, and check **Share** for **Reviewer**. A User who reviews this folder can share it. A Guest who reviews it cannot. The same person can be an Owner on a different folder.

- The permission grid follows the actions on the card. An action such as Upload can inherit Create. Removing a default action keeps the underlying permission for other actions and views that use it. Changing a single inherited action makes an exception for that cell. Custom actions such as Share use their own grants. **Access → Action matrix** lets you compare named actions and reset exceptions.
- **Access levels** includes Owner, Creator, Contributor, Viewer and Commenter. Add Editor, Reviewer or a custom name from the card. Use **Edit access level defaults** in the table to change shared defaults. A tinted cell marks an exception. Views require Read and can be turned off individually.
- **Roles** offers Admin, User and Guest as starting points alongside your own roles. Adding a second source on a card starts with only the selected entries from that source. Existing grants stay in place.
- **Access → Preview** tests a role and one or more access levels together. Each result lists the entries that grant access. **View as** filters table rows by role or access level. Choose an access level and pair it with a role for models with combined rules. Select **All records** to clear the filter.

## Defining agents

Open **Agents** beside Diagram and Table. Agents belong to the model and stay off the OOUX/TOM diagram.

- **All agents** shows each agent’s purpose, scope, triggers and status. Press **/** to search by name, purpose, scope or trigger. Filter by status or trigger and sort by name or creation order. The sidebar groups subagents under their parents. From any workspace, press **⌘ + /** or **Ctrl + /** and search for an agent.
- **Add agent** opens a draft form. Start blank or choose Research for a chat assistant or Review for a workflow step. Name the agent, describe its purpose and select **Create agent** to open the editor. Cancel leaves the model unchanged. The templates remain available after you create your first agent.
- **Overview** opens when you select a saved agent. Review its instructions, triggers, callers and permissions. The summary distinguishes actions that need approval from choices the model blocks. Select the name of a related agent to open its overview.
- **Edit agent** opens the definition. The edit links in Overview go straight to individual settings. Changes save automatically. Use **Done** to review them or **All agents** to return to your filtered list. Reloading an agent URL reopens the same section in the current local model.
- Use the **…** menu on a row or an agent’s page to rename, duplicate, create a subagent, archive or delete. Restoring an archived agent returns it to Draft.

### Scope

In **Definition & triggers**, choose the records the agent can work with. The scope limits the object list for permissions and change observers. It grants no actions. Narrowing it keeps excluded settings inactive until the scope includes those objects again.

| Scope | Which records are in scope |
| --- | --- |
| System | All object types in the model. |
| Section | The objects currently in one named section. |
| Object type | Records of one type, such as File. |
| Object instance | One record per run, optionally including directly related records of selected types. |

For an instance, choose the current record, a record supplied by a trigger, a user selection or a fixed ID in the source system. For example, an agent working on one File can include its linked Versions. Set permissions separately for File and Version. Objectify stores the selection rule and does not look up individual records.

### Triggers and authority

1. In **Definition & triggers**, describe the job, expected output, limits and when to hand work to a person. Add as many triggers as needed. Chat accepts an entry point, a deterministic workflow names a workflow and step, and a schedule records its time zone and recurrence. **Observe changes** watches one object type and can include a filter. **Other** covers custom events.
2. In **Permissions** or **Delegation**, set **Invokable by**. Users and agents have separate controls. Choose no users, any user or selected roles. For agents, choose none, any other agent, the parent only or selected agents. **Any agent** includes future agents. **Parent agent only** follows the current parent and allows no agent when there is no parent. Automatic triggers are defined separately.
3. In **Permissions**, open a model object and set each action to **Block**, **Ask first** or **Allow**. Choose an approval role for actions that require review. Views require the object's Read action and follow its approval setting. Record scope describes which records the agent may use. A new agent starts with no direct callers or object grants. Observing an event grants no access to the record.
4. In **Delegation**, choose whether the agent acts for itself, the person who invoked it or a named person. When acting for someone, the action must also be available to that person under the model’s role and access level rules. Use **Preview caller** in Permissions to test eligible roles. An agent acting for itself can opt into the same restrictions with **Limit to model permissions**. A dimmed choice stays saved while the model blocks it.
5. Assign a parent or create a subagent. Each agent keeps its permissions. **Can contact** allows a message in one direction. **Can invoke** lists the agents that accept a direct invocation from this agent. Changing the hierarchy or messaging permissions never copies object grants.

For example, set a fact checker’s parent to a research assistant, choose **No users** and **Parent agent only**, then allow Read on Article. The research assistant can invoke the fact checker. To require review before the fact checker posts feedback, set Comment to **Ask first** and select an approval role.

The editor saves changes locally and supports Undo and Redo. Duplicating an agent copies its settings into a new draft. Removing an object clears its grants and flags any observer that needs a replacement target. Removing a parent leaves its subagents in the model. Status, instructions and trigger settings document the design. Objectify does not execute agents, send messages, schedule jobs or enforce access.

## Projects and local storage

Click the **Objectify** logo, choose **Project library** in the model-name menu, or search for **Projects** with **⌘ + /** or **Ctrl + /**. Search by title, sort by name or last edit, and click a preview to open a project. Use **…** on a card to rename, duplicate, export or delete it. Deleting a project requires confirmation and cannot be undone.

Objectify brings your previously saved model into the library automatically. Each new model, sample or CSV import gets its own project. Edits save to the open project. Reloading a tab returns to its project and a new tab opens the last project you chose. Objectify remembers each diagram's pan and zoom on this device. Switching projects resets filters, selection and Undo history.

Wait for **Saved locally** before closing the tab. If saving fails, keep the tab open, use **Export .ooux** to save your edits, check your browser storage and retry. If another tab has changed or deleted the project, Objectify stops the older tab from overwriting it. Export unsaved edits before choosing **Reload** to discard them.

Private projects and their version history live in IndexedDB for this site and browser profile. Clearing site data, losing the profile or leaving private browsing can remove both. Private models require no account and have no cloud backup. Keep an **.ooux** file outside the browser for important work.

### Save and restore versions

- Open the model-name menu and choose **Save version** (⌘ + Option + S or Ctrl + Alt + S). Give it a name and an optional description. It stays in the same project.
- Choose **Version history** and select a version to preview its map. Click an object to inspect its details. You can download that version as `.ooux` or CSV without restoring it.
- Choose **Restore…** and confirm to make the selected model current. Objectify first saves your current work as **Before restore**. To undo the restore, return to that entry. **Save as new project** starts an independent project instead.
- As you edit, Objectify keeps up to ten automatic versions per project, at least 30 minutes apart. Each captures the previous saved state. Name an automatic version to keep it. Named versions and **Before restore** entries stay until you delete them or the project. If storage runs low, saving your edits takes priority over automatic versions.

### Transfer and back up a project

**Export .ooux** saves one complete model, including its project ID, layout, images, tables, agents and model permissions. The file leaves version history in the original library. Choose **Open .ooux** or drop a file into the editor to validate it and see a preview. Canceling leaves the library unchanged.

If the ID is new to this library, choose **Open project**. If it already exists, you can open the local project, confirm a restore with a **Before restore** entry, or explicitly save a new project. Opening the same file twice never adds a copy automatically.

### Exchange CSV data

Use **Export CSV** for spreadsheet exchange. Importing a CSV creates an independent project. Both CSV and `.ooux` can contain private data, including images and agent instructions.

The CSV includes a model row with agent definitions, triggers, delegation, roles, access levels, permissions and custom columns, object rows with coordinates and embedded images, and link rows. You can also import a flat object CSV with a name column and optional definition, actions, views, access and section columns. The bundled example.csv uses a separate parent shorthand for initial setup.

DuckDB-Wasm maintains in-memory objects, sections and relationships tables for queries. Access fields describe your design and do not enforce permissions.

## Canvas sections

Use **+** beside Sections to create a frame. Drag its title bar to move its members together. Double-click the title to rename the section or choose **Remove** to ungroup it. Use the plus beside a specific section to add a card there.

Frames adjust as you open or close card sections and drag cards. A card can hang over an edge and stay in the group. Move its center into another section to transfer it, or pull it into empty space until less than a quarter of the card overlaps its original frame. A label previews the destination before you drop. Drag any frame edge or corner to reserve more space or change membership by moving the boundary across a card’s center.

Below 55% zoom the map simplifies cards to titles and hides link labels. Section headings scale independently of the cards. Zoom changes presentation only. Frame geometry persists in browser storage, `.ooux` and CSV. Arrange top down rebuilds the frames around their members.

## Editing and routing

Double-click empty canvas space to create a numbered object. Double-click the title, definition, actions, views or access on a card to edit that field. Double-click a connector or its label to name the relationship. Enter saves, Escape cancels, and Shift+Enter adds a line in a multiline field.

Drag near another card's center line to snap into alignment. Links switch sides as their endpoints move. Shared sides distribute connections across a row of ports ordered by the opposite cards. The router checks for obstacles after a drop and prefers simple orthogonal paths. Hover over a line to trace it through a crowded area.

Transit view is on by default. The route icon in the bottom-left toolbar toggles it for this browser. Automatic colors follow the source section, or the target section for a reversed arrow. Explicit colors always win. Hover over a line or its label to trace the connected cards. Click to keep the relationship selected, then use Automatic in the inspector to clear a custom color.
