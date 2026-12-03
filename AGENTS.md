# Graph View

Graph View draws the realm's knowledge graph with filters, colour groups, saved graphs and a per-file local graph.

## Decisions

- Graph search lives in the right Properties Search segment: a standard search row with results below, never in the main canvas.
- The local graph sidebar has exactly two header rows: the saved-graph selector plus Filters/Color groups/Display controls, then depth (1–10) plus one arrows toggle. Its dropdown is the Graphs list of the left sidebar in the same order, with graphs only the local graph has below a separator; renaming or deleting a graph carries over to its local settings (3 Dec). No new-graph button; local settings stay independent. Verify that contributed icon names exist in the host glyph map.
- The left sidebar has no graph dropdown: its first section, Graphs, lists every graph as a row with its file count; a click opens the graph in the workspace; Open, Rename, Duplicate and Delete sit in the row's ⋯ menu and its right-click menu, never as separate hover icons; rows reorder by dragging the whole row, Default stays first; double-click or F2 renames in place, a copy is named in place, and the other sections show the graph's name as the way back. Color groups are also edited in the local graph, on its own settings; its Display section has the Arrows and Legend switches and it draws its own legend (3 Dec).
- The main row (`filters.base`) is always on top of the filters, never moved or removed: the whole realm by default, any query when typed. Rows below carry a + (adds) or − (takes away) sign that a click switches; one neutral Add filter button, never Add exclusion or Add inclusion (3 Dec).
- Filter rows are ordered and the higher one wins on a collision; they reorder by a grip like color groups. Settings without `filters.base` are from before 2.3: the first inclusion becomes the base and exclusions go to the top, so old graphs keep their picture. Every drop marker is the app's line with the knob on the left (`--drop-indicator-fill`) (3 Dec).
- A tab resume (`background`) never changes the active graph, so a row click always opens the graph that was clicked (3 Dec).
- The whole realm is drawn with the Valley icon, the filled rounded triangle of Settings → General (3 Dec).
- Sidebar filters are ordered Existing files only, Orphans, Attachments, Tags, then Plugins.
- Settings use the shared Search registration cards (plugin details, settings gear, toggle).
- Menus never offer an external-app open action; keep Valley links and ordinary file actions.
- The Filters, Color groups and Display buttons (also in the local graph) look exactly like Map's sidebar tabs: same shell size, radius and gap, accent tint behind the active one, title colour for its icon (3 Dec).
- Small add/remove controls use an inset hover background and keep their click targets.
- When several Graph previews are seeded, each gets at least one non-empty live filter rule; empty filter rows do not count.
- When a reference graph is named, inspect that verified test-realm UI before changing Graph View; carry over its surfaced behavior with a simpler presentation instead of inferring controls from a screenshot.
- A request to relaunch and test Graph means finishing deployment and testing Graph only, without expanding into unrelated folders or further code investigation.
