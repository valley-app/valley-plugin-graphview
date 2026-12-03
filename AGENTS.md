# Graph View

Graph View draws the realm's knowledge graph with filters, colour groups, saved graphs and a per-file local graph.

## Decisions

- Graph search lives in the right Properties Search segment: a standard search row with results below, never in the main canvas.
- The local graph sidebar has exactly two header rows: the saved-graph selector plus Filters/Display controls, then depth (1–10) plus one arrows toggle. No local Color groups editor or new-graph button; local settings stay independent. Verify that contributed icon names exist in the host glyph map.
- Sidebar filters are ordered Existing files only, Orphans, Attachments, Tags, then Plugins.
- Settings use the shared Search registration cards (plugin details, settings gear, toggle).
- Menus never offer an external-app open action; keep Valley links and ordinary file actions.
- The Filters, Color groups and Display buttons (also in the local graph) look exactly like Map's sidebar tabs: same shell size, radius and gap, accent tint behind the active one, title colour for its icon (3 Dec).
- Small add/remove controls use an inset hover background and keep their click targets.
- When several Graph previews are seeded, each gets at least one non-empty live filter rule; empty filter rows do not count.
- When a reference graph is named, inspect that verified test-realm UI before changing Graph View; carry over its surfaced behavior with a simpler presentation instead of inferring controls from a screenshot.
- A request to relaunch and test Graph means finishing deployment and testing Graph only, without expanding into unrelated folders or further code investigation.
