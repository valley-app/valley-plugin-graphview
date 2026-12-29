/**
 * Graph View — a knowledge graph rendered entirely from the scoped realm index.
 * `config.json` declares what Valley shows of it; this module holds the views and the command handlers it names:
 *   - `PanelView` (left sidebar): the saved graphs, then the Filters / Color groups / Display controls, one section
 *     at a time behind an icon-chip strip. Graphs save themselves via `api.settings`.
 *   - `PageView` (main workspace): the graph itself with its legend. Valley draws its header from the reported
 *     surface; its settings live in the sidebar panel, which shares one store.
 *   - `LocalView` (right sidebar): the neighborhood of the active file, with its own saved settings.
 *   - `FenceView`: the ```graph``` code block of a note.
 *   - `InfoView`, `PropertiesView`: the two segments of the page in Properties. `SettingsView`: the plugin sources.
 */
import type { ValleyPluginApi, ValleyPluginModule } from '@valley/plugin-sdk'
import { initRuntime } from './runtime'
import { injectStyles } from './styles'
import { initLocalization } from './localization'
import { registerGraphSurfaces } from './surfaces'
import { getGraphIndex } from './indexOwner'

export { GlobalGraph as PanelView, GlobalGraphTab as PageView } from './GlobalGraph'
export { LocalGraph as LocalView } from './LocalGraph'
export { GraphSourceSettings as SettingsView } from './GraphSourceSettings'
export { FenceView } from './fence'
export { InfoView } from './surfaces'
export { GraphSearch as PropertiesView } from './GraphSearch'
export * from './commands'

export function register(api: ValleyPluginApi): () => Promise<void> {
  initLocalization(api)
  initRuntime(api)
  const index = getGraphIndex(api)
  let disposal: Promise<void> | undefined
  const disposeStyles = injectStyles()
  const offSurfaces = registerGraphSurfaces(api)

  return () => {
    if (disposal) return disposal
    offSurfaces()
    disposeStyles()
    return disposal = index.dispose()
  }
}

const plugin: ValleyPluginModule = { register }
export default plugin
