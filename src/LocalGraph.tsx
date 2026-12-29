import { React, api } from './runtime'
import { edgeEnds, localSubgraph } from './topology'
import { GraphCanvas } from './GraphCanvas'
import { GraphControls, SectionChips } from './GraphControls'
import { GraphNameBar } from './PresetBar'
import { storeFor, useGraphPresets } from './presets'
import { useActivePath, useGraphProjection, useIndexEntries, useNoteDocuments } from './useGraph'
import { GLOBAL_KEYS, LOCAL_KEYS } from './settings'
import { GraphLegend, usePins } from './GlobalGraph'
import { uiText } from './localization'
import type { CSSProperties } from 'react'
import type { DeclaredSurfaceProps } from '@valley/plugin-sdk'
import { usePublishedView } from './surfaces'
import { LinkDirection } from './icons'
import { localCenter, patchGraphSurface, useGraphSurface } from './surfaceState'

/**
 * Right-sidebar panel: the neighborhood of the active file, with its own
 * config + saved graphs persisted independently of the global graph.
 */
export const LocalGraph = ({ surfaceId }: Partial<DeclaredSurfaceProps>): ReturnType<typeof React.createElement> => {
  usePublishedView('right_sidebar', surfaceId)
  const entries = useIndexEntries()
  const { documents, sources } = useNoteDocuments()
  const currentPath = useActivePath()
  const { section, centerId, followsPath } = useGraphSurface('right_sidebar')
  // A centre picked on another file is forgotten once a different file is active.
  React.useEffect(() => {
    if (centerId && followsPath !== currentPath) patchGraphSurface('right_sidebar', { centerId: null, followsPath: null })
  }, [centerId, followsPath, currentPath])
  const activePath = localCenter(currentPath)
  const presets = useGraphPresets(LOCAL_KEYS)
  const globalPresets = useGraphPresets(GLOBAL_KEYS)
  // The Graphs list, in its order; graphs only the local graph ever had follow it.
  const choices = {
    active: presets.active,
    graphs: globalPresets.saved.map((graph) => graph.name),
    localOnly: presets.saved.map((graph) => graph.name).filter((name) => !globalPresets.saved.some((graph) => graph.name === name)),
    select: (name: string) => storeFor(LOCAL_KEYS).select(name, globalPresets.saved.find((graph) => graph.name === name))
  }
  const { config } = presets
  const localSection = section === 'graphs' ? null : section
  const { pins, togglePin, unpinAll } = usePins(LOCAL_KEYS)

  // The local graph ignores the filter rules; the neighborhood always builds from
  // existing links and orphan-dropping happens implicitly via the BFS.
  const filters = React.useMemo(() => ({ ...config.filters, base: '', rules: [], showOrphans: true }), [config.filters])
  const full = useGraphProjection(entries, filters, documents, config.plugins, config.colorGroups, config.sourceColors, sources)
  const data = React.useMemo(
    () => (activePath ? localSubgraph(full, activePath, Math.max(1, config.localDepth)) : { nodes: [], edges: [] }),
    [full, activePath, config.localDepth]
  )

  const onOpen = React.useCallback(
    (path: string, newTab?: boolean) => api.workspace.openFile(path, undefined, { newTab }),
    []
  )

  return (
    <div className="graphview-panel">
      <div className="graphview-local-controls">
        <GraphNameBar choices={choices} actions={<SectionChips graphs={false} section={localSection} onSection={(next) => patchGraphSurface('right_sidebar', { section: next })} />} />
        <div className="graphview-depthbar">
          <label htmlFor="graphview-local-depth">{uiText('auto.df0e298e3562')}</label>
          <input id="graphview-local-depth" type="range" className="graphview-slider" min={1} max={10} step={1} value={config.localDepth} style={{ '--slider-fill': `${(config.localDepth - 1) / 9 * 100}%` } as CSSProperties} onChange={(event) => presets.apply({ ...config, localDepth: Number(event.target.value) })} />
          <span className="graphview-value">{config.localDepth}</span>
          <button type="button" className={`graphview-chip${config.display.showArrows ? ' active' : ''}`} aria-label={uiText('auto.0cf604cb001b')} title={uiText('auto.0cf604cb001b')} aria-pressed={config.display.showArrows} onClick={() => presets.apply({ ...config, display: { ...config.display, showArrows: !config.display.showArrows } })}><LinkDirection arrows={config.display.showArrows} /></button>
        </div>
        <GraphControls
          section={localSection}
          onSection={(section) => patchGraphSurface('right_sidebar', { section })}
          config={config}
          onChange={presets.apply}
          hideTabs
          hideRules
          legend
        />
      </div>
      {!activePath ? <div className="graphview-stage"><div className="graphview-empty">{uiText('auto.c9cc088c8d97')}</div></div> : <div className="graphview-stage">
        <GraphCanvas
          data={data}
          config={config}
          graphKey={presets.active}
          centerId={activePath}
          centerFit
          emptyText={edgeEnds(full).index.has(activePath) ? undefined : uiText('graph.local.notInGraph')}
          onOpen={onOpen}
          pins={pins}
          onTogglePin={togglePin}
          onUnpinAll={unpinAll}
        />
        <GraphLegend config={config} data={data} sources={sources} />
      </div>}
    </div>
  )
}
