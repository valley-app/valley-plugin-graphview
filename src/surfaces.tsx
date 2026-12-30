import { subscribeRuntimePalette } from '@valley/plugin-sdk/palette'
import { PLUGIN_SURFACE_V1, placeGone, type PluginPlace, type PluginProperty, type PluginSurfaceSnapshot, type UiMenuItem, type ValleyPluginApi } from '@valley/plugin-sdk'
import { absoluteRealmPath, buildAppOpenUrl, type PluginLinkState } from '@valley/plugin-sdk/paths'
import type { SlotId, WorkspaceViewStateValue } from '@valley/plugin-sdk/types'
import { React, api } from './runtime'
import { storeFor, useGraphPresets } from './presets'
import { GLOBAL_KEYS, LOCAL_KEYS, readPins, writePins } from './settings'
import { GRAPH_SECTIONS, type GraphSection } from './GraphControls'
import { Copy, ExternalLink, FolderOpen, History, PinOff } from './icons'
import { formatCount, uiText } from './localization'
import { getGraphIndex } from './indexOwner'
import { centerTitle, keysFor, validateCenter } from './center'
import { footerItems, graphInfo, infoFacts } from './graphInfo'
import { publisher } from './published'
import { animateGraph, localCenter, notify, patchGraphSurface, placeGraphSurface, subscribe, view } from './surfaceState'
import { useGraphProjection, useIndexEntries, useNoteDocuments } from './useGraph'
import type { GraphData } from './types'

const title = (surface: SlotId): string => uiText(surface === 'right_sidebar' ? 'auto.b2a4eaa0dd79' : 'auto.9a7405ebcedd')

export function graphSurfaceActions(focusPath: string | null, local = false): UiMenuItem[] {
  const keys = local ? LOCAL_KEYS : GLOBAL_KEYS
  const realm = api.getState().realm
  const path = focusPath ?? ''
  const copy = (text: string): void => { void navigator.clipboard.writeText(text) }
  return [
    ...(local ? [] : [{ id: 'animate', label: uiText('graph.animate'), icon: <History />, onSelect: () => animateGraph('main_workspace') }]),
    { id: 'unpin-all', label: uiText('auto.f4289396ca57'), icon: <PinOff />, enabled: Object.keys(readPins(keys)).length > 0, onSelect: () => writePins(keys, {}) },
    ...(path ? [
      { type: 'separator' as const },
      { id: 'reveal', label: api.files.revealLabel(), icon: <FolderOpen />, onSelect: () => api.files.revealInFinder(path) },
      { id: 'open-external', label: uiText('auto.713657474390'), icon: <ExternalLink />, onSelect: () => api.files.openWithDefaultApp(path) }
    ] : []),
    ...(path ? [
      { type: 'separator' as const },
      { id: 'copy-relative', label: uiText('auto.75586047078a'), icon: <Copy />, onSelect: () => copy(path) },
      { id: 'copy-absolute', label: uiText('auto.b96d429c4495'), icon: <Copy />, onSelect: () => copy(absoluteRealmPath(realm?.path, path)) },
      { id: 'copy-link', label: uiText('auto.fb3a16f382f8'), icon: <Copy />, onSelect: () => copy(buildAppOpenUrl(path)) }
    ] : [])
  ]
}

/** One step of Valley's Back and Forward is a graph with its centred node. A filter, a search or a found node is none. */
function pagePlace(preset: string, centerId: string | null, center: string | undefined): PluginPlace {
  const name = preset || uiText('graph.default')
  return {
    key: `graph:${encodeURIComponent(preset)}${centerId ? `:${centerId}` : ''}`,
    state: { preset, ...(centerId ? { centerId } : {}) },
    title: center ? `${name} · ${center}` : name
  }
}

function snapshot(surface: SlotId): PluginSurfaceSnapshot {
  const index = getGraphIndex(api)
  const current = view(surface)
  const { active } = storeFor(keysFor(surface)).get()
  const centerId = surface === 'right_sidebar' ? localCenter(api.getState().activePath) : current.centerId
  const center = centerId ? centerTitle(centerId, index) : undefined
  // Saved graphs own their settings, so the view names the graph and the
  // open section — restoring never rolls a graph back to an old snapshot.
  const state = { preset: active, section: current.section } as unknown as PluginLinkState
  return {
    title: title(surface), view: state,
    ...(centerId ? { item: { id: centerId, title: center!, state: { ...state, centerId } } } : {}),
    actions: graphSurfaceActions((centerId && index.entry(centerId)?.relPath) || null, surface === 'right_sidebar'),
    ...(surface === 'main_workspace' ? { header: { title: active || uiText('graph.default'), ...(center ? { note: center } : {}) }, place: pagePlace(active, current.centerId, center) } : {})
  }
}

/**
 * Shows what a bookmark, a link or a restart kept; what the state does not name stays. In the background Valley brings a
 * surface back, maybe long after the others: the graph chosen last is shown, whichever one the surface was closed with,
 * the centre a person chose since then stays, and a centre that is gone or belongs to another graph is left out.
 */
async function restore(surface: SlotId, raw: PluginLinkState, background: boolean): Promise<void> {
  const index = getGraphIndex(api), store = storeFor(keysFor(surface))
  index.assertCurrent()
  const before = view(surface).centerId
  // A resumed right sidebar follows the active file; only an explicit restore picks its centre.
  const wanted = surface === 'right_sidebar' && background ? null : raw.centerId
  const centerId = background ? await validateCenter(wanted, index).catch(() => null) : await validateCenter(wanted, index)
  index.assertCurrent()
  const patch: Parameters<typeof patchGraphSurface>[1] = {}
  if ('section' in raw) patch.section = GRAPH_SECTIONS.includes(raw.section as GraphSection) ? raw.section as GraphSection : null
  if (('centerId' in raw || 'preset' in raw) && !(background && view(surface).centerId !== before)) patch.centerId = centerId
  if (raw.preset === undefined) return patchGraphSurface(surface, patch)
  const preset = String(raw.preset)
  if (!background) {
    if (!store.has(preset)) throw new Error(uiText('surface.unavailable'))
    return placeGraphSurface(surface, patch, () => { store.show(preset) })
  }
  if (preset !== store.get().active) delete patch.centerId
  patchGraphSurface(surface, patch)
}

/** Back or Forward to a graph and its centre. Both are only shown: which graph Graph opens with is not saved again. */
async function showPlace(raw: PluginLinkState): Promise<void> {
  const store = storeFor(GLOBAL_KEYS)
  if (typeof raw.preset !== 'string' || !store.has(raw.preset)) throw placeGone()
  const { preset } = raw
  const centerId = await validateCenter(raw.centerId, getGraphIndex(api)).catch((error: { code?: unknown }) => { throw error.code === 'GRAPH_NODE_UNAVAILABLE' ? placeGone() : error })
  if (!store.has(preset)) throw placeGone()
  placeGraphSurface('main_workspace', { centerId }, () => { store.show(preset) })
}

export function registerGraphSurfaces(pluginApi: ValleyPluginApi): () => void {
  const index = getGraphIndex(pluginApi)
  const surfaces = ['main_workspace', 'left_sidebar', 'right_sidebar'] as const
  const offs = [subscribeRuntimePalette(notify), storeFor(GLOBAL_KEYS).subscribe(notify), storeFor(LOCAL_KEYS).subscribe(notify), index.subscribe(notify), index.subscribeDocuments(notify), pluginApi.ui.onLanguageChanged(notify), pluginApi.subscribeState(['activePath', 'realm'], notify), pluginApi.settings.subscribe(notify)]
  offs.push(...surfaces.map((surface) => pluginApi.interop.extensions.provide(PLUGIN_SURFACE_V1, {
    id: `graphView.${surface}`, surface, subscribe,
    getSnapshot: () => snapshot(surface),
    restore: (raw, _instanceId, options) => restore(surface, raw, options?.background === true),
    ...(surface === 'main_workspace' ? { showPlace } : {})
  })))
  return () => offs.forEach((off) => off())
}

/** What a bookmark of a mounted surface keeps (`ui.bookmarks`, `capture: "view"`), with the centred node when there is one. */
export function usePublishedView(surface: SlotId, surfaceId: string | undefined): void {
  React.useEffect(() => {
    if (!surfaceId) return
    const send = publisher('view', surfaceId)
    const publish = (): void => {
      const { title, view, item } = snapshot(surface)
      send({ title: item?.title ?? (String(view!.preset) || title), ...(item ? { itemId: item.id, ...item.state } : view) })
    }
    publish()
    return subscribe(publish)
  }, [surface, surfaceId])
}

/** The footer of the page and the facts of its two Properties segments, once the realm was read. */
export function usePublishedInfo(data: GraphData): void {
  const send = React.useMemo(() => ({ details: publisher('details'), info: publisher('info'), properties: publisher('properties') }), [])
  const { config, active } = useGraphPresets(GLOBAL_KEYS)
  const { centerId } = view('main_workspace')
  const language = api.ui.language()
  React.useEffect(() => {
    if (getGraphIndex(api).status() !== 'ready') return
    const info = graphInfo(data, config, active)
    send.details({ items: footerItems(info) })
    send.info(infoFacts(info))
  }, [send, data, config, active, language])
  React.useEffect(() => {
    send.properties([
      { id: 'config', label: uiText('surface.config'), value: config as unknown as WorkspaceViewStateValue, type: 'json' },
      { id: 'preset', label: uiText('surface.preset'), value: active },
      { id: 'centerId', label: uiText('surface.center'), value: centerId }
    ] satisfies PluginProperty[])
  }, [send, config, active, centerId, language])
}

/** Properties → Info. */
export function InfoView(): React.ReactElement {
  const entries = useIndexEntries()
  const { documents, sources } = useNoteDocuments()
  const { config, active } = useGraphPresets(GLOBAL_KEYS)
  const data = useGraphProjection(entries, config.filters, documents, config.plugins, config.colorGroups, config.sourceColors, sources)
  const language = api.ui.language()
  const { summary, breakdown } = React.useMemo(() => graphInfo(data, config, active), [data, config, active, language])
  const rows = (fields: PluginProperty[]) => <dl className="props-info-table">{fields.map((field) => <div className="props-info-row" key={field.id}>
    <dt className="props-info-key">{field.label}</dt>
    <dd className="props-info-value">{typeof field.value === 'number' ? formatCount(field.value) : String(field.value ?? '')}</dd>
  </div>)}</dl>
  return <div className="right-panel-body props-info graphview-info">
    {rows(summary)}
    <h3 className="graphview-info-heading">{uiText('graph.info.breakdown')}</h3>
    {rows(breakdown)}
  </div>
}
