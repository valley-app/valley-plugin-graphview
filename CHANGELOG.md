# Changelog

## 3.0.0

- Graph View's id is now `valley.graph-view`. Valley moves the saved graphs, colors, pinned dots, settings, bookmarks and open tabs over, and each plugin's switch and color in a graph follows that plugin to its new id.
- Needs Valley with plugin SDK 9.3.
- **Back and Forward.** Valley's own Back and Forward step through the graphs of the Graph page. One step is a saved graph with the note in its middle. A step saves nothing: Graph still opens with the graph you chose last. A search, a filter and a pinned dot are no step. After a restart the page opens with the graph you chose last, also when you had left it on another one by Back; that one is then a step of Back, and the Forward steps are gone.
- **Header.** The name of the graph, and of the note in its middle, is in Valley's bar above the page.
- **The frame follows the graph.** Another saved graph is framed anew instead of keeping the zoom of the one before, and a graph keeps its frame when its panel or the window changes size, until you move or zoom it yourself.
- **Graph blocks** in a note are drawn without Graph having been opened before.
- A graph or a note that is gone is said to be gone when you step back to it or open its bookmark; the page stays as it is.
- A bookmark or a link shows its graph and changes no setting: Graph still opens with the graph you chose last.
- The note chosen since the start stays when Valley brings the open tabs back.
- Switching Graph off, reloading it or putting it to sleep shows no error.

### Commands, for scripts, workflows and agents

- Command ids now start with `valley.graph-view:`. Valley still finds them under `graphView:`. A lasting permission counts for the id it was given to; Valley's id tool carries it over, and without that tool Valley asks once more.
- `open` and `open-local` only show a page. Valley treats them as reading.
- The Workflow provider `graphView` is now `valley.graph-view`. A saved workflow names the provider in its file, and Valley does not change it by itself: its Graph blocks run again after Valley's id tool has gone over the realm, or after they were chosen anew. Workflow's own switch for Graph has to be set again.
