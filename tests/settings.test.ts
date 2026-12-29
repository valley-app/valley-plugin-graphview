import { describe, expect, it } from 'vitest'
import { paletteRef } from '@valley/plugin-sdk/palette'
import { DEFAULT_CONFIG, mergeConfig } from '../src/settings'
import type { GraphConfig } from '../src/types'
import type { NoteDocument } from '@valley/plugin-sdk'
import { createGraphProjection, graphPluginColors } from '../src/graphModel'

/** Stable deep equality for configs (mergeConfig output has a fixed key order). */
const configEquals = (a: GraphConfig, b: GraphConfig): boolean => JSON.stringify(a) === JSON.stringify(b)

describe('mergeConfig', () => {
  it('enables unconfigured plugins while preserving explicit owner switches', () => {
    expect(mergeConfig({}).plugins).toEqual({})
    expect(mergeConfig({ plugins: { fieldwork: false, observations: true, invalid: 'false' } }).plugins)
      .toEqual({ fieldwork: false, observations: true })
    const first = mergeConfig({ plugins: { observations: true, fieldwork: false } })
    const second = mergeConfig({ plugins: { fieldwork: false, observations: true } })
    expect(configEquals(first, second)).toBe(true)
    expect(configEquals(first, mergeConfig({ plugins: { fieldwork: true, observations: true } }))).toBe(false)
  })
  it('falls back to defaults for garbage input', () => {
    expect(mergeConfig(undefined)).toEqual(DEFAULT_CONFIG)
    expect(mergeConfig('nope')).toEqual(DEFAULT_CONFIG)
    expect(mergeConfig([])).toEqual(DEFAULT_CONFIG)
  })

  it('keeps valid fields and fills the rest', () => {
    const merged = mergeConfig({
      filters: { rules: [{ id: 'f1', query: 'tag:#x', exclude: true }], showTags: true },
      display: { nodeSize: 2 },
      localDepth: 3
    })
    expect(merged.filters.rules).toEqual([{ id: 'f1', query: 'tag:#x', exclude: true }])
    expect(merged.filters.showTags).toBe(true)
    expect(merged.filters.showOrphans).toBe(DEFAULT_CONFIG.filters.showOrphans)
    expect(merged.display.nodeSize).toBe(2)
    expect(merged.display.showArrows).toBe(false)
    expect(merged.display.showLegend).toBe(false)
    expect(mergeConfig({ display: { showLegend: false } }).display.showLegend).toBe(false)
    expect(mergeConfig({ display: { showLegend: 'no' } }).display.showLegend).toBe(false)
    expect(merged.forces).toEqual(DEFAULT_CONFIG.forces)
    expect(merged.localDepth).toBe(3)
    expect(mergeConfig({ localDepth: 10 }).localDepth).toBe(10)
    expect(mergeConfig({ localDepth: 99 }).localDepth).toBe(10)
    expect(mergeConfig({ localDepth: 0 }).localDepth).toBe(1)
  })

  it('fills the link distance a pre-1.2 config never stored', () => {
    const merged = mergeConfig({ forces: { center: 2, repel: 0.5, link: 1 } })
    expect(merged.forces.center).toBe(2)
    expect(merged.forces.linkDistance).toBe(DEFAULT_CONFIG.forces.linkDistance)
  })

  it('clamps and snaps stored control values to the rendered slider steps', () => {
    const merged = mergeConfig({
      display: { textFade: -2, nodeSize: 9, linkThickness: 0.85 },
      forces: { center: 0.04, repel: Number.NaN, link: 1.26, linkDistance: 113 },
      localDepth: 2.7
    })
    expect(merged.display).toMatchObject({ textFade: 0.1, nodeSize: 3, linkThickness: 0.9 })
    expect(merged.forces).toEqual({ center: 0, repel: 1.3, link: 1.3, linkDistance: 115 })
    expect(merged.localDepth).toBe(3)
  })

  it('carries a pre-1.3 single query over as one include rule', () => {
    expect(mergeConfig({ filters: { query: 'path:Fungi/' } }).filters).toMatchObject({ base: 'path:Fungi/', rules: [] })
    expect(mergeConfig({ filters: { query: '' } }).filters).toMatchObject({ base: '', rules: [] })
    expect(mergeConfig({ filters: { query: '   ' } }).filters).toMatchObject({ base: '', rules: [] })
  })

  it('normalizes filter rules', () => {
    const merged = mergeConfig({
      filters: { rules: [{ query: 'a' }, 'junk', { id: 'f9', exclude: 'yes' }, { id: 'f8', exclude: true }] }
    })
    // Without a base the first include becomes it, and the exclusions, which always won, go to the top.
    expect(merged.filters).toMatchObject({ base: 'a', rules: [
      { id: 'f8', query: '', exclude: true },
      { id: 'f9', query: '', exclude: false }
    ] })
    const rules = [{ id: 'a', query: 'x', exclude: false }, { id: 'a', query: 'y', exclude: true }, { id: '', query: 'z', exclude: false }]
    expect(mergeConfig({ filters: { base: '', rules } }).filters).toMatchObject({ base: '', rules: [
      { id: 'a', query: 'x', exclude: false }, { id: 'a-2', query: 'y', exclude: true }, { id: 'f2', query: 'z', exclude: false }
    ] })
    expect(mergeConfig({ filters: { rules } }).filters).toMatchObject({ base: 'x', rules: [
      { id: 'a-2', query: 'y', exclude: true }, { id: 'f2', query: 'z', exclude: false }
    ] })
  })

  it('normalizes color groups', () => {
    // `#fff` is not a valid stored colour (six digits or a palette ref), so it
    // falls back rather than reaching the DOM as a value nothing can resolve.
    const merged = mergeConfig({ colorGroups: [{ query: 'path:Fungi' }, 'junk', { id: 'g9', color: '#fff' }] })
    expect(merged.colorGroups).toEqual([
      { id: 'g0', query: 'path:Fungi', color: paletteRef('violet') },
      { id: 'g9', query: '', color: paletteRef('violet') }
    ])
  })

  it('normalizes source and plugin colors independently', () => {
    const merged = mergeConfig({
      sourceColors: {
        tags: '#247A52',
        attachments: 'palette:orange',
        orphans: '#fff',
        plugins: { observations: 'palette:cyan', fieldwork: '#C93445', invalid: 'red' }
      }
    })
    expect(merged.sourceColors).toEqual({
      tags: '#247a52',
      attachments: paletteRef('orange'),
      orphans: DEFAULT_CONFIG.sourceColors.orphans,
      plugins: { fieldwork: '#c93445', observations: paletteRef('cyan') }
    })
  })
})

describe('configEquals', () => {
  it('is true for merge-normalized clones and false after a change', () => {
    const a = mergeConfig({ display: { nodeSize: 1.5 } })
    const b = mergeConfig(JSON.parse(JSON.stringify(a)))
    expect(configEquals(a, b)).toBe(true)
    expect(configEquals(a, { ...b, display: { ...b.display, nodeSize: 2 } })).toBe(false)
  })
})

describe('settings saved before the plugins got their full ids', () => {
  // A realm of 2.3.6: Calendar switched off with a color of its own, in the Default graph and in a saved one.
  const saved = { plugins: { calendar: false, todo: true }, sourceColors: { plugins: { calendar: 'palette:teal' } } }
  // What `migrate-plugin-ids` does with them at the place `graph`: it turns the keys and nothing else.
  const ids: Record<string, string> = { calendar: 'valley.calendar', todo: 'nausicaa.todo' }
  const turn = <T,>(values: Record<string, T>) => Object.fromEntries(Object.entries(values).map(([id, value]) => [ids[id] ?? id, value]))
  const turned = { ...saved, plugins: turn(saved.plugins), sourceColors: { plugins: turn(saved.sourceColors.plugins) } }
  const document = (pluginId: string): NoteDocument => ({ id: `plugin:${pluginId}/items/fern`, ref: { pluginId, sourceId: 'items', itemId: 'fern' }, title: 'Fern', body: '', explicitTags: [], tags: [], links: [], readOnly: false, revision: 1, realmGeneration: 1, navigation: { command: `${pluginId}:open`, args: {} } })
  const documents = ['valley.calendar', 'nausicaa.todo'].map(document)
  const sources = documents.map(({ ref: { pluginId } }) => ({ pluginId, sourceId: 'items', label: pluginId }))
  const shown = (config: GraphConfig) => createGraphProjection().update([], config.filters, documents, config.plugins, config.colorGroups, config.sourceColors, sources).nodes.map((node) => node.documentRef?.pluginId)

  it('keep the switch and the color of a plugin under its new id', () => {
    const config = mergeConfig(turned)
    expect(config.plugins).toEqual({ 'valley.calendar': false, 'nausicaa.todo': true })
    expect(config.sourceColors.plugins).toEqual({ 'valley.calendar': paletteRef('teal') })
    expect(shown(config)).toEqual(['nausicaa.todo'])
    expect(graphPluginColors(sources, config.sourceColors.plugins)['valley.calendar']).toBe(paletteRef('teal'))
    expect(shown(mergeConfig({ ...turned, plugins: { 'valley.calendar': true } }))).toEqual(['valley.calendar', 'nausicaa.todo'])
  })
})

it('uses the requested display and force defaults for every new graph', () => {
  expect(mergeConfig({}).display).toEqual({ showArrows: false, showLegend: false, textFade: 0.2, nodeSize: 1.2, linkThickness: 0.7 })
  expect(mergeConfig({}).forces).toEqual({ center: 0.4, repel: 1.3, link: 0.5, linkDistance: 135 })
  expect(mergeConfig({ display: { showLegend: true, nodeSize: 2 }, forces: { linkDistance: 80 } })).toMatchObject({ display: { showLegend: true, nodeSize: 2 }, forces: { linkDistance: 80 } })
})
