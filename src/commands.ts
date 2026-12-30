import type { PluginInspectionSubject } from '@valley/plugin-sdk'
import type { CommandRunResult } from '@valley/plugin-sdk/commands'
import { GLOBAL_KEYS, LOCAL_KEYS, mergeConfig, readPins, pinsKeyFor, type PresetKeys } from './settings'
import { deleteLocalCopy, renameLocalCopy, storeFor, type StoreState } from './presets'
import { abandonGraphEdit, beforeEffect, commitGraphEdit, refuse } from './edits'
import { patchGraphSurface, readGraphSurface, view } from './surfaceState'
import { uiText } from './localization'
import { keysFor, validateCenter } from './center'
import { shortRevision } from './revision'
import { api, sessionIndex } from './runtime'

/**
 * The commands `config.json` runs in the interface: they point the graph at a query or a file and change its saved
 * graphs, which one store holds for every view of this window. `open` and `open-local` only open a declared route.
 */
type Written<T> = CommandRunResult<T, 'write'>
interface Scope { local?: boolean }
interface PresetInput extends Scope { name: string; to?: string }
interface PinInput extends Scope { id: string; x?: number; y?: number }
interface EditInput { subject: PluginInspectionSubject; values: { config?: unknown; preset?: string; centerId?: string | null } }

const scoped = (input?: Scope): PresetKeys => input?.local === true ? LOCAL_KEYS : GLOBAL_KEYS
const invalid = (): Error => refuse('INVALID_ARGUMENTS', uiText('surface.invalid'))

/** What an approval of a change to a graph is tied to: the graphs as they are saved. */
export const graphRevision = (input?: Scope): unknown => shortRevision(storeFor(scoped(input)).get())
export const pinRevision = (input: PinInput): unknown => shortRevision(readPins(scoped(input)))
export function propertiesRevision(input: EditInput): unknown {
  const { subject } = checkedEdit(input)
  return shortRevision({ config: storeFor(keysFor(subject.surface)).get(), view: view(subject.surface) })
}

export const searchText = ({ query }: { query: string }): string => `Graph filtered to "${query}".`
export const focusText = ({ path }: { path: string }): string => `Graph focused on ${path}.`

// One command-set query becomes the base and drops the rows, exactly as it
// replaced the single query box it used to write.
async function setQuery(query: string) {
  const store = storeFor(GLOBAL_KEYS)
  const previous = structuredClone(store.get())
  const config = previous.config
  await commitGraphEdit(store, previous, () => store.apply({ ...config, filters: { ...config.filters, base: query.trim(), rules: [] } }))
  return { store, previous, revert: { label: uiText('surface.config'), run: async () => store.restore(previous) } }
}

export async function searchCommand({ query }: { query: string }): Promise<Written<{ query: string }>> {
  const owner = api
  const { revert } = await setQuery(query)
  owner.workspace.openMainTab()
  return { value: { query }, revert }
}

export async function focusCommand(input: { path: string }): Promise<Written<{ path: string }>> {
  const owner = api, index = sessionIndex(), path = input.path.trim()
  await beforeEffect(() => index.ready())
  const previousCenter = beforeEffect(() => {
    index.assertCurrent()
    if (!index.entry(path)) throw refuse('GRAPH_NODE_UNAVAILABLE', uiText('surface.unavailable'))
    return readGraphSurface('main_workspace').centerId
  })
  const { store, previous, revert: config } = await setQuery(`path:"${path}"`)
  // The filter is already committed here, so a failure must roll it back and report an unknown outcome.
  try { index.assertCurrent() } catch (cause) { throw await abandonGraphEdit(store, previous, cause) }
  patchGraphSurface('main_workspace', { centerId: path })
  owner.workspace.openMainTab()
  // Undo puts back both effects: the stored filter and the centre focus moved the graph to.
  const revert = { label: config.label, run: async () => { try { await config.run() } finally { patchGraphSurface('main_workspace', { centerId: previousCenter }) } } }
  return { value: { path }, revert }
}

export function inspectCommand(input?: Scope): Omit<StoreState, 'chosen'> & { pins: ReturnType<typeof readPins> } {
  const { chosen: _chosen, ...state } = structuredClone(storeFor(scoped(input)).get())
  return { ...state, pins: readPins(scoped(input)) }
}

const editPreset = (operation: 'save' | 'select' | 'rename' | 'delete') => async (input: PresetInput): Promise<Written<{ name: string }>> => {
  const name = input.name.trim(), to = input.to?.trim() ?? ''
  const { store, previous } = beforeEffect(() => {
    const store = storeFor(scoped(input))
    const previous = structuredClone(store.get())
    if (operation !== 'save' && !previous.saved.some((preset) => preset.name === name)) throw refuse('GRAPH_PRESET_UNAVAILABLE', uiText('surface.unavailable'))
    // The same check renameGraph makes before it changes anything.
    if (operation === 'rename' && store.nameError(to, name)) throw refuse('GRAPH_PRESET_NAME_INVALID', uiText('surface.invalid'))
    return { store, previous }
  })
  const linked = !input.local && (operation === 'rename' || operation === 'delete') ? storeFor(LOCAL_KEYS) : null
  const previousLocal = linked && structuredClone(linked.get())
  await commitGraphEdit(store, previous, () => {
    if (operation === 'save') store.saveAs(name)
    else if (operation === 'select') store.select(name)
    else if (operation === 'delete') store.deleteGraph(name)
    else if (!store.renameGraph(name, to)) throw new Error(uiText('surface.invalid'))
    if (linked && operation === 'rename') renameLocalCopy(name, to)
    if (linked && operation === 'delete') deleteLocalCopy(name)
  }, () => { if (linked && previousLocal) linked.restore(previousLocal).catch(() => { /* The edit's own error already reports the failed save. */ }) })
  return { value: { name: operation === 'rename' ? to : name }, revert: { label: uiText(`surface.preset-${operation}`), run: async () => { await store.restore(previous); if (linked && previousLocal) await linked.restore(previousLocal) } } }
}
export const presetSaveCommand = editPreset('save')
export const presetSelectCommand = editPreset('select')
export const presetRenameCommand = editPreset('rename')
export const presetDeleteCommand = editPreset('delete')

export async function pinCommand({ id, x, y, local }: PinInput): Promise<Written<{ id: string; pinned: boolean }>> {
  if ((x === undefined) !== (y === undefined)) throw invalid()
  const { settings } = api
  const keys = scoped({ local })
  const save = async (pins: Awaited<ReturnType<typeof readPins>>): Promise<void> => {
    const result = await settings.set(pinsKeyFor(keys), pins)
    if (!result.ok) throw new Error(uiText('surface.invalid'))
  }
  const previous = readPins(keys)
  const next = { ...previous }
  if (x !== undefined && y !== undefined) next[id] = { x, y }
  else delete next[id]
  await save(next)
  return { value: { id, pinned: x !== undefined }, revert: { label: uiText('surface.pin'), run: () => save(previous) } }
}

function checkedEdit(input: EditInput): EditInput {
  const { config } = input.values
  if (input.subject.pluginId !== api.pluginId || !['main_workspace', 'left_sidebar', 'right_sidebar'].includes(input.subject.surface)) throw invalid()
  if (config !== undefined && (!config || typeof config !== 'object' || Array.isArray(config))) throw invalid()
  return input
}

export async function propertiesEditCommand(input: EditInput): Promise<Written<{ updated: string[] }>> {
  const { subject, values } = checkedEdit(input)
  const index = sessionIndex()
  const validated = await beforeEffect(async () => {
    index.assertCurrent()
    return values.centerId !== undefined ? { centerId: await validateCenter(values.centerId, index) } : null
  })
  // Snapshot after the awaited checks so the revert restores exactly what this edit replaces.
  const { store, prior, previousView, config } = beforeEffect(() => {
    index.assertCurrent()
    const store = storeFor(keysFor(subject.surface))
    const prior = structuredClone(store.get())
    if (values.preset && !prior.saved.some((preset) => preset.name === values.preset)) throw refuse('GRAPH_PRESET_UNAVAILABLE', uiText('surface.unavailable'))
    return { store, prior, previousView: readGraphSurface(subject.surface), config: values.config !== undefined ? mergeConfig(values.config) : undefined }
  })
  const centerId = validated ? validated.centerId : previousView.centerId
  await commitGraphEdit(store, prior, () => {
    if (values.preset !== undefined) store.select(values.preset)
    if (config !== undefined) store.apply(config)
    patchGraphSurface(subject.surface, validated ? { centerId } : { centerId, followsPath: previousView.followsPath })
  }, () => patchGraphSurface(subject.surface, previousView))
  return { value: { updated: Object.keys(values) }, revert: { label: uiText('surface.edit'), run: async () => { await store.restore(prior); patchGraphSurface(subject.surface, previousView) } } }
}
