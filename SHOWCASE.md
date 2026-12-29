# Graph View

## See how your ideas connect

See how your notes connect: a graph of the whole realm with saved graphs, filters and color groups, and a local graph that follows the note you are reading.

![The graph of a studio's notes: people, clients, topics, meetings, tasks, portfolio and journal in their own colors](gallery/dark/graph.png)

## Your realm as a network

Every note is a dot and every link between two notes a line. Click a dot to open its note, or hold ⌘ (Ctrl elsewhere) to open it in a new tab; zoom in and the names appear. Right-click a dot to **Pin in place** or **Center on this node**, and the empty canvas for **Zoom to fit** and **Unpin all**.

![Color groups that color notes by query, with the legend on the graph](gallery/dark/groups.png)

**Color groups** paint every note that matches a query, such as `path:People/` or `tag:#topic`. When a note matches several groups the higher one wins, and **Legend** in **Display** puts the key on the graph.

## A graph for each question

![Filters of a saved graph: a main row, rows that add or take away files, and switches for orphans, attachments and tags](gallery/dark/filters.png)

Keep one graph per question in **Graphs** and switch between them by name; **New graph** starts from the whole realm, and **Open**, **Rename**, **Duplicate** and **Delete** sit in each row's menu. The main row of **Filters** says what a graph starts from. **Add filter** adds rows whose sign switches with a click: `+` adds their matches, `−` takes them away, and the higher row wins when two collide.

Queries take `tag:#name`, `path:folder`, free text, `-` to negate a term and double quotes for spaces. **Orphans**, **Attachments** and **Tags** have their own switches and colors, and the numbers on each row show how many files it adds or removes.

## Around the current note

![A note with its local graph in the right sidebar: the clients, topics, tasks, posts and meetings it links to](gallery/dark/local.png)

The right sidebar draws the note you are reading in the middle and the notes it links to around it, with the current note in the accent color. **Depth** reaches from one to ten connections, and the first row picks the same saved graphs as the main graph.

![Find in graph: matching notes listed in the sidebar and highlighted in the graph](gallery/dark/search.png)

**Find in graph** in the **Properties** search tab lists the matching notes and fades the rest of the graph. Enter and Shift+Enter step through the matches, and a click on a result focuses its dot in the accent color.

## Your graph

- **Your links, as written.** Every Markdown note in the realm is part of the graph. A link names a file by its path or the end of it, with or without the extension, so `sample.pdf` never lands on `sample.md`.
- **Notes from plugins.** Plugins that keep their entries as Markdown, such as Calendar, SideNotes and To-Do, appear under **Plugins** in **Filters** with their own switch and color.
- **Saved with the realm.** Graphs, colors and pinned dots are saved in `.valley/plugins/data/valley.graph-view/` in your realm. ⌘Z undoes renaming, duplicating, reordering and deleting a graph.
- **Local by design.** The graph is built on your device from the realm's own index; Graph View makes no network requests.

[repository]: https://github.com/valley-app/valley-plugin-graphview
