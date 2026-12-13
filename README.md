# Objectify

Run `npm ci` and `npm run dev` to start the browser app. Use `npm run build` to type-check and bundle. For the interaction checks, run `npx playwright install chromium` and then `npm test` with Vite running on localhost port 5173. Set `OBJECTIFY_URL` to test another port and `CHROMIUM_PATH` to use an existing Chromium executable.

## Working with the map

- Press **⌘ + /** on Mac or **Ctrl + /** elsewhere, or click the magnifying glass in the toolbar. Search for an object, section or relationship. Use **↑** and **↓** to move, **Enter** to open and **Esc** to close. Try typing **Add relationship**, **Actions** or **Keyboard shortcuts**. Inside the expanded editor, the same shortcut searches the draft and follows the chosen record in the breadcrumb trail.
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

**Add object** starts a draft. Give it a name and choose **Create object** to save. **Cancel** discards the draft, including any objects and relationships created within it. For quick entry, double-click empty canvas space and press Enter to accept the name or Escape to discard it.

Click **Expand details** in the inspector, press **E** with a record selected, or use the expand icon on a card or object row. The inspector saves edits immediately. The expanded editor keeps changes together until **Save changes** or **Command/Ctrl+Enter**. One Undo reverses the entire save.

- Use **Link or create** to connect another object. Follow a sentence to open the other object, or click its pencil to edit the relationship. Hover over a breadcrumb arrow or focus it with **Tab** to see the relationship label. Select a breadcrumb to return to that step. **Alt+←** goes back one step and **…** reveals earlier steps on narrow screens.
- **Previous** and **Next** or **Alt+↑ / ↓** browse peers. From a table, they follow the visible row order, including filters and collapsed groups.

## Card sections

Click a section heading to expand or collapse it. The canvas makes room while a card is open. Inline edits save immediately. The permission grid collects edits until you choose **Save permissions**. One Undo reverses the whole save.

- Hover over a row and drag the grip on the left to reorder it, or focus the grip and press **↑** or **↓**. Press **Escape** to cancel a drag. Each card keeps its own attribute and role order.
- Use **+** beside **Actions** or **Views** to add an entry. Click an entry or press **F2** to edit it in place. Press **Enter** to save or **Escape** to cancel. Use **…** to remove it.
- Every object starts with **Create**, **Read**, **Update**, **Delete** and **Comment**. Older models get any missing defaults once, after the existing actions. You can rename, reorder or remove these rows on each card. Renaming a row keeps its permission kind. To restore a removed default, add its original name with **+**.
- Click **Assign** or the names beside an action to choose who can perform it. Search for an existing role or attribute, or type a new name and choose **Create**. Creating one here grants only this action. **Action matrix** opens the same settings for the whole object.
- **Attributes** describe a person’s relationship to a particular record. **Roles** describe the person’s standing in the application. Use **+** beside either heading to open the permission grid. Click a permission summary on a row to open the grid at that entry.
- Check a name for its preset permissions or select individual cells. Use the bottom row to add a custom attribute or role with Read on this object. Edit its grants before saving. Unchecking a name removes it from this object and keeps its definition in the model.
- Click a name on the card to quickly grant or revoke Read. Rename shared roles and attributes in the table. Custom object columns and their values are available in **Objects** and in the expanded editor.

## Moving between the diagram and table

Use the Diagram and Table tabs to resume work where you left off. To follow a specific object or relationship, open its inspector and use **Show in table** or **Show on diagram**. That jump reveals the record even if you had collapsed its group or filtered it out.

- Open **Columns** to choose visible columns. Drag a column edge to resize, double-click it to reset, or click the header to sort. Each table remembers its settings and scroll position during this session.
- Filter rows by the contents of visible columns. In Objects, Actions and Views, use the grouping control to switch between a flat list and collapsible groups.
- In **Related objects**, search and select a name to add or remove a link. In **Relationships**, use **Grid** to edit endpoints, labels and line styles. Switch to **List** to read each relationship as a sentence. Click one to edit it in the inspector. Both layouts share search, sorting and selection.
- Use Tab or the arrow keys to move through cells. For long text, click away or press Command/Ctrl+Enter to save. Escape cancels the edit.

## Modeling access

Open **Attributes → +** on a card to choose the role scope above the action grid. File, Folder and Workspace start with attributes in the example. Older role-based models retain their permissions.

| Scope               | What grants access                                                                                                     |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Attributes only     | A person’s attributes on the record determine their permissions.                                                       |
| All roles           | The person must have a role. Their attributes grant the actions.                                                       |
| Selected roles      | The person must have one of the selected roles. Their attributes grant the actions. An empty selection grants nothing. |
| Roles or attributes | Either source can grant an action independently.                                                                       |
| Roles               | Role grants alone apply. Select this mode in the inspector or **Access → Matrix**.                                     |

For example, choose **Selected roles**, select **Admin** and **User**, and check **Share** for **Reviewer**. A User who reviews this folder can share it. A Guest who reviews it cannot. The same person can be an Owner on a different folder.

- The permission grid follows the actions on the card. An action such as Upload can inherit Create. Removing a default action keeps the underlying permission for other actions and views that use it. Changing a single inherited action makes an exception for that cell. Custom actions such as Share use their own grants. **Access → Action matrix** lets you compare named actions and reset exceptions.
- **Attributes** includes Owner, Creator, Contributor, Viewer and Commenter. Add Editor, Reviewer or a custom name from the card. Use **Edit attribute defaults** in the table to change shared defaults. A tinted cell marks an exception. Views require Read and can be turned off individually.
- **Roles** offers Admin, User and Guest as starting points alongside your own roles. Adding a second source on a card starts with only the selected entries from that source. Existing grants stay in place.
- **Access → Preview** tests a role and one or more attributes together. Each result lists the entries that grant access. **View as** filters table rows by role or attribute. Choose an attribute and pair it with a role for models with combined rules. Select **All records** to clear the filter.

## Data

IndexedDB saves one active model in the current browser profile and origin. DuckDB-Wasm maintains in-memory objects, sections and relationships tables for queries. Access fields describe your design and do not enforce permissions.

Use the model-name menu to export a CSV before starting another model, loading the example or importing a replacement. The export includes a model row with roles, attributes, permissions and custom columns, object rows with coordinates and embedded images, and link rows. Treat it as private data. You can also import a flat object CSV with a name column and optional definition, actions, views, access and section columns. The bundled example.csv uses a separate parent shorthand for initial setup.

## Canvas sections

Use **+** beside Sections to create a frame. Drag its title bar to move its members together. Double-click the title to rename the section or choose **Remove** to ungroup it. Use the plus beside a specific section to add a card there.

Frames adjust as you open or close card sections and drag cards. A card can hang over an edge and stay in the group. Move its center into another section to transfer it, or pull it into empty space until less than a quarter of the card overlaps its original frame. A label previews the destination before you drop. Drag any frame edge or corner to reserve more space or change membership by moving the boundary across a card’s center.

Below 55% zoom the map simplifies cards to titles and hides link labels. Section headings scale independently of the cards. Zoom changes presentation only. Frame geometry persists in browser storage and CSV. Arrange top down rebuilds the frames around their members.

## Editing and routing

Double-click empty canvas space to create a numbered object. Double-click the title, definition, actions, views or access on a card to edit that field. Double-click a connector or its label to name the relationship. Enter saves, Escape cancels, and Shift+Enter adds a line in a multiline field.

Drag near another card's center line to snap into alignment. Links switch sides as their endpoints move. Shared sides distribute connections across a row of ports ordered by the opposite cards. The router checks for obstacles after a drop and prefers simple orthogonal paths. Hover over a line to trace it through a crowded area.

Transit view is on by default. The route icon in the bottom-left toolbar toggles it for this browser. Automatic colors follow the source section, or the target section for a reversed arrow. Explicit colors always win. Hover over a line or its label to trace the connected cards. Click to keep the relationship selected, then use Automatic in the inspector to clear a custom color.
