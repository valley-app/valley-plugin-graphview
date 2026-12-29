import { React, api } from './runtime'
import type { DeclaredSurfaceProps, NoteDocumentSource } from '@valley/plugin-sdk'
import { readPaletteColor } from '@valley/plugin-sdk/palette'
import { findMatches, graphPluginColors, graphPluginSources } from './graphModel'
import { GraphCanvas } from './GraphCanvas'
import { GraphControls } from './GraphControls'
import { GraphList } from './GraphList'
import { useGraphPresets } from './presets'
import { useGraphProjection, useIndexEntries, useNoteDocuments } from './useGraph'
import { GLOBAL_KEYS, readPins, writePins, type GraphPins, type PresetKeys } from './settings'
import type { GraphConfig, GraphData } from './types'
import { uiText } from './localization'
import { patchGraphSurface, useGraphSurface } from './surfaceState'
import { usePublishedInfo, usePublishedView } from './surfaces'

/** Pinned-position state persisted beside the graph config. */
export function usePins(keys: PresetKeys): {
  pins: GraphPins
  togglePin: (id: string, pos: { x: number; y: number } | null) => void
  unpinAll: () => void
} {
  const [pins, setPins] = React.useState<GraphPins>(() => readPins(keys))
  React.useEffect(() => api.settings.subscribe(() => {
    const next = readPins(keys)
    setPins((previous) => JSON.stringify(previous) === JSON.stringify(next) ? previous : next)
  }), [keys])
  const togglePin = React.useCallback(
    (id: string, pos: { x: number; y: number } | null): void => {
      setPins((prev) => {
        const next = { ...prev }
        if (pos) next[id] = pos
        else delete next[id]
        writePins(keys, next)
        return next
      })
    },
    [keys]
  )
  const unpinAll = React.useCallback((): void => {
    setPins(() => {
      writePins(keys, {})
      return {}
    })
  }, [keys])
  return { pins, togglePin, unpinAll }
}

/**
 * Left-sidebar panel: settings only — the panel header and the Graphs /
 * Filters / Color groups / Display controls. The
 * graph itself renders in the workspace tab; both share one store, so changes
 * here update an open tab live.
 *
 * The header is the shared `panel-header`/`panel-title` every left-sidebar
 * panel wears; saved graphs live in the Graphs section, never in the header.
 */
export const GlobalGraph = ({ surfaceId }: Partial<DeclaredSurfaceProps>): ReturnType<typeof React.createElement> => {
  usePublishedView('left_sidebar', surfaceId)
  const presets = useGraphPresets(GLOBAL_KEYS)
  const { section } = useGraphSurface('left_sidebar')

  return (
    <div className="graphview-panel">
      <div className="panel-header">
        <span className="panel-header-label">
          <span className="panel-title">{uiText('auto.9a7405ebcedd')}</span>
        </span>
        <div className="graphview-panel-actions">
          <button
            className="plugin-open-page"
            onClick={() => api.workspace.openMainTab()}
            aria-label={uiText('auto.25646cefb686')}
            title={uiText('auto.25646cefb686')}
          />
        </div>
      </div>
      <div className="graphview-settings">
        <GraphControls
          section={section}
          onSection={(next) => patchGraphSurface('left_sidebar', { section: next ?? section })}
          config={presets.config}
          onChange={presets.apply}
          graphs={<GraphList presets={presets} />}
          graphName={presets.active || uiText('graph.default')}
          legend
        />
      </div>
    </div>
  )
}

interface LegendItem { key: string; label: string; color: string }

/** What each color in the graph means: color groups first, then source kinds actually on screen. */
function legendItems(config: GraphConfig, data: GraphData, sources: readonly NoteDocumentSource[]): LegendItem[] {
  if (!data.nodes.length) return []
  const items: LegendItem[] = config.colorGroups
    .filter((group) => group.query.trim())
    .map((group) => ({ key: `group:${group.id}`, label: group.query.trim(), color: group.color }))
  const shown = (predicate: (node: GraphData['nodes'][number]) => boolean, color: string): boolean =>
    data.nodes.some((node) => predicate(node) && node.color === color)
  if (shown((node) => node.kind === 'tag', config.sourceColors.tags)) items.push({ key: 'tags', label: uiText('auto.848eed0fbd54'), color: config.sourceColors.tags })
  if (shown((node) => node.kind === 'attachment', config.sourceColors.attachments)) items.push({ key: 'attachments', label: uiText('auto.6771ade6e896'), color: config.sourceColors.attachments })
  if (shown((node) => node.degree === 0, config.sourceColors.orphans)) items.push({ key: 'orphans', label: uiText('auto.cb5dc4a4087a'), color: config.sourceColors.orphans })
  const colors = graphPluginColors(sources, config.sourceColors.plugins)
  for (const source of graphPluginSources(sources)) {
    const color = colors[source.pluginId]
    if (shown((node) => node.documentRef?.pluginId === source.pluginId, color)) items.push({ key: `plugin:${source.pluginId}`, label: source.label, color })
  }
  return items
}

export const GraphLegend = ({ config, data, sources }: { config: GraphConfig; data: GraphData; sources: readonly NoteDocumentSource[] }): ReturnType<typeof React.createElement> | null => {
  const items = React.useMemo(() => (config.display.showLegend ? legendItems(config, data, sources) : []), [config, data, sources])
  if (!items.length) return null
  return (
    <div className="graphview-legend" role="list" aria-label={uiText('graph.legend')}>
      {items.map((item) => (
        <div className="graphview-legend-item" role="listitem" key={item.key} title={item.label}>
          <span className="graphview-legend-dot" style={{ background: readPaletteColor(item.color) }} />
          <span className="graphview-legend-label">{item.label}</span>
        </div>
      ))}
    </div>
  )
}

/**
 * Main-workspace tab: the full graph and its legend. Valley draws the header
 * with the graph's name and the node/link counts in the footer details. Settings
 * live in the left-sidebar panel — one store drives both, so a change there lands
 * here immediately and the canvas stays uncovered.
 */
export const GlobalGraphTab = ({ surfaceId }: Partial<DeclaredSurfaceProps>): ReturnType<typeof React.createElement> => {
  const entries = useIndexEntries()
  const { documents, sources, error } = useNoteDocuments()
  const presets = useGraphPresets(GLOBAL_KEYS)
  const { pins, togglePin, unpinAll } = usePins(GLOBAL_KEYS)
  const { centerId, animationRun, search, focusId, focusRun } = useGraphSurface('main_workspace')
  const { config } = presets

  const data = useGraphProjection(entries, config.filters, documents, config.plugins, config.colorGroups, config.sourceColors, sources)
  usePublishedView('main_workspace', surfaceId)
  usePublishedInfo(data)
  const onOpen = React.useCallback(
    (path: string, newTab?: boolean) => api.workspace.openFile(path, undefined, { newTab }),
    []
  )
  // Centring stays inside the tab — it opens nothing, so it is not a stop on
  // the workspace trail the chevrons walk.
  const onCenter = React.useCallback((id: string) => patchGraphSurface('main_workspace', { centerId: id }), [])

  const query = React.useDeferredValue(search)
  const matches = React.useMemo(() => findMatches(data, query), [data, query])
  const highlightIds = React.useMemo(() => (query.trim() ? new Set(matches) : null), [matches, query])

  return (
    <div className="graphview-panel graphview-panel-tab">
      {error && <p role="alert" className="graphview-hint graphview-alert">{uiText('graph.plugins.failed')} {error}</p>}
      <div className="graphview-stage">
        <GraphCanvas
          data={data}
          config={config}
          graphKey={presets.active}
          centerId={centerId}
          onOpen={onOpen}
          onCenter={onCenter}
          pins={pins}
          onTogglePin={togglePin}
          onUnpinAll={unpinAll}
          animationRun={animationRun}
          highlightIds={highlightIds}
          focusId={focusId && data.nodes.some((node) => node.id === focusId) ? focusId : null}
          focusRun={focusRun}
        />
        <GraphLegend config={config} data={data} sources={sources} />
      </div>
    </div>
  )
}
