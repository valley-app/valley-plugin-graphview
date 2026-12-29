<p align="center">
  <img src="gallery/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">Graph View</h1>

<p align="center">
  See how your notes connect: a graph of the whole realm with saved graphs, filters and color groups, and a local graph that follows the note you are reading.
</p>

<p align="center">
  <a href="https://github.com/valley-app"><img src="https://img.shields.io/badge/Valley-core%20plugin-4163e4" alt="Valley core plugin"></a>
  <a href="manifest.json"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fvalley-app%2Fvalley-plugin-graphview%2Fmain%2Fmanifest.json&query=%24.version&label=version&color=4163e4" alt="Version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/valley-app/valley-plugin-graphview?color=4163e4" alt="License"></a>
</p>

<p align="center">
  <a href="https://github.com/valley-app"><img src="https://github.com/valley-app.png?size=56" width="28" height="28" alt="" align="center"></a>&nbsp;
  A plugin for <a href="https://github.com/valley-app">Valley</a> by <a href="https://github.com/valley-app">valley</a>
</p>

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="gallery/dark/graph.png">
  <img src="gallery/light/graph.png" alt="The graph of a studio's notes: people, clients, topics, meetings, tasks, portfolio and journal in their own colors">
</picture>

## Your realm as a network

Every note is a dot and every link between two notes a line. Click a dot to open its note, or hold ⌘ (Ctrl elsewhere) to open it in a new tab; zoom in and the names appear. Right-click a dot to **Pin in place** or **Center on this node**, and the empty canvas for **Zoom to fit** and **Unpin all**.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="gallery/dark/groups.png">
  <img src="gallery/light/groups.png" alt="Color groups that color notes by query, with the legend on the graph">
</picture>

**Color groups** paint every note that matches a query, such as `path:People/` or `tag:#topic`. When a note matches several groups the higher one wins, and **Legend** in **Display** puts the key on the graph.

## A graph for each question

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="gallery/dark/filters.png">
  <img src="gallery/light/filters.png" alt="Filters of a saved graph: a main row, rows that add or take away files, and switches for orphans, attachments and tags">
</picture>

Keep one graph per question in **Graphs** and switch between them by name; **New graph** starts from the whole realm, and **Open**, **Rename**, **Duplicate** and **Delete** sit in each row's menu. The main row of **Filters** says what a graph starts from. **Add filter** adds rows whose sign switches with a click: `+` adds their matches, `−` takes them away, and the higher row wins when two collide.

Queries take `tag:#name`, `path:folder`, free text, `-` to negate a term and double quotes for spaces. **Orphans**, **Attachments** and **Tags** have their own switches and colors, and the numbers on each row show how many files it adds or removes.

## Around the current note

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="gallery/dark/local.png">
  <img src="gallery/light/local.png" alt="A note with its local graph in the right sidebar: the clients, topics, tasks, posts and meetings it links to">
</picture>

The right sidebar draws the note you are reading in the middle and the notes it links to around it, with the current note in the accent color. **Depth** reaches from one to ten connections, and the first row picks the same saved graphs as the main graph.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="gallery/dark/search.png">
  <img src="gallery/light/search.png" alt="Find in graph: matching notes listed in the sidebar and highlighted in the graph">
</picture>

**Find in graph** in the **Properties** search tab lists the matching notes and fades the rest of the graph. Enter and Shift+Enter step through the matches, and a click on a result focuses its dot in the accent color.

## Your graph

- **Your links, as written.** Every Markdown note in the realm is part of the graph. A link names a file by its path or the end of it, with or without the extension, so `sample.pdf` never lands on `sample.md`.
- **Notes from plugins.** Plugins that keep their entries as Markdown, such as Calendar, SideNotes and To-Do, appear under **Plugins** in **Filters** with their own switch and color.
- **Saved with the realm.** Graphs, colors and pinned dots are saved in `.valley/plugins/data/valley.graph-view/` in your realm. ⌘Z undoes renaming, duplicating, reordering and deleting a graph.
- **Local by design.** The graph is built on your device from the realm's own index; Graph View makes no network requests.

## Settings

Each graph keeps its own look in the **Display** section of the sidebar; a new graph starts with these values.

| Setting | What it does | Default |
| --- | --- | --- |
| **Arrows** | Shows which way each link points. | Off |
| **Legend** | Shows the color groups on the graph. | Off |
| **Text fade** | Sets how far you zoom in before the names appear; lower values show them sooner. | 0.2 |
| **Node size** | Scales the dots. | 1.2 |
| **Link thickness** | Scales the lines. | 0.7 |
| **Center** | Pulls the graph towards the middle. | 0.4 |
| **Repel** | Pushes dots apart. | 1.3 |
| **Link** | Pulls linked dots together. | 0.5 |
| **Link distance** | Sets the resting length of a link. | 135 |

Settings → Graph View lists the plugins that add notes to the graph, with a switch for each.

## Commands

| Command | Shortcut | What it does |
| --- | --- | --- |
| **Graph: open** | — | Opens the graph in the workspace. |
| **Open local graph view** | — | Shows the local graph of the current file in the right sidebar; also in the file menu and as **Open Local Graph** in the View menu. |

## Graph block

````markdown
```graph
of: [[Harbor Works]]
depth: 2
height: 360
```
````

A `graph` block draws the local graph of the note it names, or of its own note without `of`; `global: true` draws the whole realm, `query` filters it like the main row, and `depth` goes up to 6.

---

## About this repository

This repository owns the plugin’s interface, behavior, dependencies, schemas, tests, translations, and compiled releases. It uses plugin format 6 and asks for SDK 9.3 or newer, which Valley provides: the package carries no copy of it.

Valley ships this core plugin as a verified release artifact in its application resources and copies that exact package into the realm's `.valley/plugins/packages/core/valley.graph-view/` when the realm opens, replacing the copy whenever the bundled release differs; never edit that copy by hand. Core and external installations run with the same sandbox, permissions, and SDK/IPC contract. Ordinary realm documents keep their existing locations. Up to version 2.3.6 the plugin’s id was `graphView`; Valley moves its data folder to the new id, `.valley/plugins/data/valley.graph-view/`.

## Package

- `manifest.json`: readable English identity, version, and paired `author` / `authorUrl` arrays.
- `config.json`: runtime entry points, permissions, contributions, and storage declarations.
- `src/`: plugin interface.
- `src/wasm/`: the force-layout kernel in Rust (built to `runtime/assets/layout.wasm`, declared in `config.json` under `runtime.wasm`).
- `locales/`: English, German, Spanish, French, and Simplified Chinese catalogs.
- `tests/`: package-owned checks using the portable SDK testkit.
- `runtime/`: compiled installation artifact, including the package’s locale catalogs.
- `vendor/`: pinned SDK, testkit, and build-tool archives for independent development.

The package’s `manifest.name` and `manifest.description` catalog entries translate its identity, including while disabled. Missing translations fall back to this package’s English catalog. A plugin never falls back to Valley’s catalog or another plugin’s catalog.

## Development and releases

Use Node 24.19.0 and npm 11.17.0, and Rust from `rustup` (the toolchain pinned in `rust-toolchain.toml`) with binaryen's `wasm-opt` at the version plugin-tools names. From this repository, run:

```sh
npm ci
npm run check
```

The check validates types and package boundaries, builds the layout kernel twice (the bytes must match each other and the `sha256` in `config.json`), runs the package tests, including the 200-tick layout goldens in `tests/fixtures/layout-goldens.json`, and rebuilds `runtime/`. After a kernel change, commit the digest the build reports. It requires no Valley source checkout. Keep the rebuilt runtime, locale files, dependency lock, and vendored tools with each release. Increment the package and manifest versions together.

Valley release maintainers explicitly import the compiled artifact into the application’s `plugins.lock.json`; building Valley does not build or read this repository. All privileged work uses declared SDK capabilities, authenticated IPC, and explicit grants. Disabling or unloading the plugin releases its subscriptions and resources.

## Registering Markdown sources

Graph uses the SDK's `api.documents.sources()` registry and `api.documents.query()` / `onChanged()` APIs. A plugin declares each structured Markdown inbox or note field in `config.json` under `noteDocuments`, including its dataset, body column, identity and navigation command. Calendar, SideNotes and To-Do already use this contract. Sources are discovered automatically from these declarations, without a Graph-specific plugin-ID list or direct reads of another plugin's files. The settings cards use the registered dataset titles and source-file declarations returned by the plugin backend to describe graph nodes and connections, rather than the plugin’s general manifest description. Only registered sources enter the graph; disabling or unloading a provider removes its sources on the next inventory event. Ordinary realm Markdown files remain part of the realm index.

New global, local and embedded graphs default to arrows and legend off, text fade 0.2, node size 1.2, link thickness 0.7, center 0.4, repel 1.3, link 0.5 and link distance 135. Explicit saved settings are preserved.

## Workflow integration

The backend explicitly registers its supported blocks through `registerWorkflowContribution`. Workflow calls the owning operations with their original authentication, cancellation, grants, revisions, and receipts. The catalogue publishes Draft-07 parameter and port contracts; credential administration and approval bypasses are excluded. Workflow availability is configured separately in Workflow → Plugins. Existing account, connection, and profile settings remain owned by this plugin.

Workflow output collections are explicit: `sources` → `$.value`. Selectors are relative to each execution item’s `json`. The selected value is the explicit registered source list, with no graph-node or link collection inferred.

## Installation

Graph View is a core plugin: it ships with Valley and is on in every realm.

## License

MIT — see [LICENSE](LICENSE).
