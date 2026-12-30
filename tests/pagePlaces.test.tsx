import * as React from 'react'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PLACE_GONE, PLUGIN_SURFACE_V1, noteDocumentId, type PluginPlace, type PluginSurfaceProvider } from '@valley/plugin-sdk'
import { GRAPH_ID, checkPluginPlaces, createMockValleyApi, run, type MockValleyApi } from './harness'
import { PageView, graphRevision, pinRevision, propertiesRevision, register } from '../src/index'
import { DEFAULT_CONFIG, GLOBAL_KEYS, LOCAL_KEYS } from '../src/settings'
import { storeFor } from '../src/presets'
import { patchGraphSurface, readGraphSurface } from '../src/surfaceState'

const disposals: (() => unknown)[] = []
afterEach(async () => { cleanup(); for (const dispose of disposals.splice(0).reverse()) await dispose(); vi.restoreAllMocks() })

const FERN = 'Fern Canopy.md', FUNGUS = 'Shelf Fungus.md'
const note = (relPath: string) => ({ relPath, title: relPath.replace('.md', ''), kind: 'note' as const, mtimeMs: 0, frontmatter: {}, tags: ['moss'] })
const graph = (name: string) => ({ ...DEFAULT_CONFIG, name })

function start(settings: Record<string, unknown> = {}): MockValleyApi {
  const mock = createMockValleyApi({ settings: { savedGraphs: [graph('Habitats'), graph('Wetlands')], ...settings }, indexEntries: [note(FERN), note(FUNGUS)] })
  disposals.push(register(mock.api))
  return mock
}
const page = (mock: MockValleyApi) => mock.api.interop.extensions.providers(PLUGIN_SURFACE_V1).find(({ extension }) => extension.surface === 'main_workspace')!.extension as PluginSurfaceProvider
const place = (mock: MockValleyApi): PluginPlace => page(mock).getSnapshot().place!
const store = () => storeFor(GLOBAL_KEYS)
const centre = (centerId: string | null) => patchGraphSurface('main_workspace', { centerId })

describe('Back and Forward on the Graph page', () => {
  it('has one step for a graph with its centred node, comes back to each, and saves and opens nothing', async () => {
    const mock = start(), saved = vi.spyOn(mock.api.settings, 'set')
    render(<PageView surfaceId="page" />)
    // Choosing a graph saves the choice; that is the person's, not a step back.
    let chosen = 0
    const person = (act_: () => void) => async () => { await act(async () => act_()); chosen = saved.mock.calls.length }
    const provider = page(mock), stepped = { ...provider, showPlace: (...args: Parameters<NonNullable<typeof provider.showPlace>>) => act(async () => { await provider.showPlace!(...args) }) }
    const keys = await checkPluginPlaces(stepped, {
      visit: [() => {}, person(() => centre(FERN)), person(() => { store().select('Habitats'); centre(null) }), person(() => centre(FUNGUS)), person(() => centre('tag:moss'))],
      untouched: () => saved.mock.calls.length - chosen + vi.mocked(mock.api.workspace.openMainTab).mock.calls.length + vi.mocked(mock.api.workspace.openFile).mock.calls.length
    })
    expect(keys).toEqual(['graph:', `graph::${FERN}`, 'graph:Habitats', `graph:Habitats:${FUNGUS}`, 'graph:Habitats:tag:moss'])
    expect(mock.api.settings.get().activeGraph).toBe('Habitats')
  })

  it('goes back a second time to the page before, never between the last two (NAV-HIST-3)', async () => {
    const mock = start(), steps: PluginPlace[] = []
    const visit = (go: () => void) => { act(go); steps.push(place(mock)) }
    visit(() => { store().select('Habitats') })
    visit(() => { store().select('Wetlands') })
    visit(() => centre(FERN))
    // The choices are saved, and the index is read.
    await waitFor(() => expect(place(mock).title).toBe('Wetlands · Fern Canopy'))
    steps[2] = place(mock)
    // Valley alone keeps the steps: what the page reports after Back is the step it went to, so nothing is added.
    for (const step of [...steps.slice(0, -1).reverse(), ...steps.slice(1)]) {
      const reported: string[] = []
      const off = page(mock).subscribe(() => reported.push(place(mock).key))
      await act(async () => { await page(mock).showPlace!(step.state) })
      off()
      expect(place(mock)).toEqual(step)
      // The graph and the centre change in one: a step half made would be a step of its own.
      expect(new Set(reported)).toEqual(new Set([step.key]))
    }
  })

  it('takes a search, a found node, a filter and a pin for no step', async () => {
    const mock = start(), before = place(mock).key
    act(() => { patchGraphSurface('main_workspace', { search: 'fern', focusId: FERN, focusRun: 1 }) })
    act(() => { store().apply({ ...store().get().config, filters: { ...store().get().config.filters, base: 'fern' } }) })
    await act(async () => { await run('pin', { id: FERN, x: 1, y: 2 }) })
    expect(place(mock).key).toBe(before)
  })

  it('names the graph and the node in the list of steps', async () => {
    const mock = start()
    expect(place(mock).title).toBe('Default graph')
    act(() => { store().select('Habitats'); centre(FERN) })
    await waitFor(() => expect(place(mock).title).not.toContain('.md'))
    expect(place(mock)).toEqual({ key: `graph:Habitats:${FERN}`, state: { preset: 'Habitats', centerId: FERN }, title: 'Habitats · Fern Canopy' })
    act(() => centre('tag:moss'))
    expect(place(mock).title).toBe('Habitats · #moss')
    act(() => centre('??:lichen'))
    expect(place(mock).title).toBe('Habitats · lichen')
  })

  it('says a place is gone when its graph was deleted or renamed, or its node is gone, and stays where it is', async () => {
    const mock = start()
    act(() => { store().select('Habitats'); centre(FERN) })
    await waitFor(() => expect(place(mock).title).toBe('Habitats · Fern Canopy'))
    const before = place(mock)
    for (const state of [{ preset: 'Marsh' }, { preset: 'Marsh', centerId: FERN }, { preset: 'Wetlands', centerId: 'Gone.md' }, {}]) {
      await expect(page(mock).showPlace!(state)).rejects.toMatchObject({ code: PLACE_GONE })
    }
    expect(place(mock)).toEqual(before)
  })

  it('keeps a step that only failed: a node Valley refused to read just then is not gone', async () => {
    const mock = start(), read = vi.spyOn(mock.api.documents, 'read').mockRejectedValueOnce(new Error('Valley is busy.'))
    const document = noteDocumentId({ pluginId: 'valley.todo', sourceId: 'tasks', itemId: 'moss' })
    await expect(page(mock).showPlace!({ preset: 'Habitats', centerId: document })).rejects.toThrow('Valley is busy.')
    read.mockResolvedValueOnce(null as never)
    await expect(page(mock).showPlace!({ preset: 'Habitats', centerId: document })).rejects.toMatchObject({ code: PLACE_GONE })
  })

  it('leaves the chosen graph the chosen one when a graph Back shows is searched, or another is renamed or deleted', async () => {
    const mock = start({ savedGraphs: [graph('Habitats'), graph('Wetlands'), graph('Marsh')], activeGraph: 'Wetlands' })
    const opens = () => mock.api.settings.get().activeGraph
    await page(mock).showPlace!({ preset: 'Habitats' })
    await act(async () => { await run('search', { query: 'fern' }) })
    expect((mock.api.settings.get().savedGraphs as { name: string; filters: { base: string } }[]).map(({ name, filters }) => [name, filters.base])).toEqual([['Habitats', 'fern'], ['Wetlands', ''], ['Marsh', '']])
    expect(opens()).toBe('Wetlands')
    await act(async () => { await run('preset-rename', { name: 'Marsh', to: 'Bog' }) })
    expect(opens()).toBe('Wetlands')
    await act(async () => { await run('preset-rename', { name: 'Wetlands', to: 'Fen' }) })
    expect(opens()).toBe('Fen')
    expect(place(mock).key).toBe('graph:Habitats')
    await act(async () => { await run('preset-delete', { name: 'Fen' }) })
    expect(opens()).toBe('')
    await act(async () => { await run('preset-select', { name: 'Habitats' }) })
    expect(opens()).toBe('Habitats')
  })
})

describe('what the Graph page is given back', () => {
  it('shows the graph of a link or a route and saves nothing', async () => {
    const mock = start({ activeGraph: 'Habitats', [LOCAL_KEYS.saved]: [graph('Wetlands')] }), saved = vi.spyOn(mock.api.settings, 'set')
    for (const { extension } of mock.api.interop.extensions.providers(PLUGIN_SURFACE_V1)) await act(async () => { await extension.restore!({ preset: 'Wetlands' }) })
    expect(place(mock).key).toBe('graph:Wetlands')
    expect(storeFor(LOCAL_KEYS).get().active).toBe('Wetlands')
    expect(saved).not.toHaveBeenCalled()
  })

  it('opens with the graph chosen last, not with the older one a page was closed with', async () => {
    const mock = start({ activeGraph: 'Wetlands' }), saved = vi.spyOn(mock.api.settings, 'set')
    await page(mock).restore({ preset: 'Habitats', section: 'filters', centerId: FERN }, undefined, { background: true })
    expect(place(mock).key).toBe('graph:Wetlands')
    expect(readGraphSurface('main_workspace').section).toBe('filters')
    await page(mock).restore({ preset: 'Wetlands', section: null, centerId: FERN }, undefined, { background: true })
    expect(place(mock).key).toBe(`graph:Wetlands:${FERN}`)
    expect(saved).not.toHaveBeenCalled()
  })

  it('keeps the graph and the centre a person chose while it came back', async () => {
    const mock = start({ activeGraph: 'Habitats' })
    const back = page(mock).restore({ preset: 'Habitats', section: null, centerId: FERN }, undefined, { background: true })
    act(() => { store().select('Wetlands'); centre(FUNGUS) })
    await back
    expect(place(mock).key).toBe(`graph:Wetlands:${FUNGUS}`)
  })

  it('leaves out a node or a graph that is gone when it comes back by itself, and says so when a bookmark is opened', async () => {
    const mock = start()
    await page(mock).restore({ preset: 'Marsh', section: null, centerId: 'Gone.md' }, undefined, { background: true })
    expect(place(mock).key).toBe('graph:')
    await expect(page(mock).restore({ preset: '', centerId: 'Gone.md' })).rejects.toThrow('unavailable')
    await expect(page(mock).restore({ preset: 'Marsh' })).rejects.toThrow('unavailable')
    expect(place(mock).key).toBe('graph:')
  })

  it('takes a state that names only a part and leaves the rest as it is', async () => {
    const mock = start()
    await page(mock).restore({ preset: 'Habitats', centerId: FERN })
    await page(mock).restore({ section: 'filters' })
    expect(place(mock).key).toBe(`graph:Habitats:${FERN}`)
    expect(readGraphSurface('main_workspace').section).toBe('filters')
    await page(mock).restore({ centerId: FUNGUS })
    expect(place(mock).key).toBe(`graph:Habitats:${FUNGUS}`)
    await page(mock).restore({ preset: 'Wetlands' })
    expect(place(mock).key).toBe('graph:Wetlands')
    expect(mock.api.settings.get().activeGraph).toBeUndefined()
  })
})

describe('what an approval of a change is tied to', () => {
  it('stays short for any number of saved graphs and pins, and changes with each of them', () => {
    const pins = Object.fromEntries(Array.from({ length: 900 }, (_, at) => [`Meadow/Fern ${at}.md`, { x: at, y: at }]))
    start({ savedGraphs: Array.from({ length: 200 }, (_, at) => graph(`Habitat ${at}`)), graphPins: pins })
    const subject = { pluginId: GRAPH_ID, surface: 'main_workspace', view: {} } as const
    const read = () => [graphRevision({}), pinRevision({ id: FERN }), propertiesRevision({ subject, values: {} })].map((value) => JSON.stringify(value))
    const before = read()
    for (const text of before) expect(text.length).toBeLessThan(8192)
    store().apply({ ...store().get().config, localDepth: 3 })
    const after = read()
    expect([after[0] === before[0], after[1] === before[1], after[2] === before[2]]).toEqual([false, true, false])
  })
})
