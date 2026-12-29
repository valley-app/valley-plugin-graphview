import { readdirSync, readFileSync as readStyleFile } from 'node:fs'
import { join as joinStylePath } from 'node:path'
import * as React from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { DEFAULT_PALETTE } from '@valley/plugin-sdk/palette'
import { afterEach, describe, expect, it } from 'vitest'
import { PLUGIN_SURFACE_V1, type PluginSurfaceProvider } from '@valley/plugin-sdk'
import { createMockValleyApi, GRAPH_ID } from './harness'
import { compile, declaredCommands, written } from './commandContracts'
import * as plugin from '../src/index'
import * as backend from '../src/backend'
import manifest from '../manifest.json'
import config from '../config.json'
import en from '../locales/en.json'
import { injectStyles } from '../src/styles'

const exported = plugin as unknown as Record<string, unknown>
const local = (id: string) => id.replace(`${GRAPH_ID}/`, '')

afterEach(() => { cleanup(); document.head.querySelectorAll('style[id]').forEach((style) => style.remove()); delete document.documentElement.dataset.theme })

describe('package host contracts', () => {
  it('declares its views, commands and code block, registers none of them at run time, and disposes cleanly', async () => {
    expect(manifest).toMatchObject({ apiVersion: 6, id: GRAPH_ID, replaces: ['graphView'] })
    const mock = createMockValleyApi()
    const dispose = plugin.register(mock.api)
    expect(mock.api.registerView).not.toHaveBeenCalled()
    expect(mock.commands).toEqual([])
    expect(mock.codeBlockRenderers.size).toBe(0)
    for (const [id, view] of Object.entries(config.ui.views)) expect(typeof exported[view.export], id).toBe('function')
    const named = [...Object.values(config.uiSlots).map((slot) => slot.view), config.settingsView, ...config.ui.codeBlocks.map((block) => block.view), ...config.ui.propertiesSegments.map((segment) => segment.view), ...Object.values(config.ui.routes).map((route) => route.view)]
    for (const id of named) expect(Object.keys(config.ui.views)).toContain(local(id))
    for (const command of declaredCommands) {
      const home = command.run.kind === 'backend' ? backend as unknown as Record<string, unknown> : exported
      if (command.run.kind === 'route') expect(Object.keys(config.ui.routes), command.id).toContain(command.run.route)
      else for (const name of [command.run.handler, command.revisionMethod, command.textMethod]) if (name) expect(typeof home[name], `${command.id}: ${name}`).toBe('function')
      // A change is undone as it was made, so an approval is tied to what it replaces.
      if (command.sideEffect !== 'read') expect(command.revisionMethod, command.id).toBeTruthy()
    }
    await dispose()
    expect(mock.api.interop.extensions.providers(PLUGIN_SURFACE_V1)).toEqual([])
  })

  it('has an English text for every declared label key', () => {
    const keys = [...JSON.stringify(config).matchAll(/"(?:label|description)Key":"([^"]+)"/g)].map(([, key]) => key)
    expect(keys.length).toBeGreaterThan(20)
    for (const key of keys) expect(Object.keys(en), key).toContain(key)
  })

  it('keeps the ids a person has bookmarks, footer choices and Properties order under', () => {
    expect(config.ui.bookmarks.map(({ id }) => id)).toEqual(['graphView.main_workspace', 'graphView.left_sidebar', 'graphView.right_sidebar'])
    expect(config.ui.footerDetails.map(({ id, defaultItems }) => [id, defaultItems])).toEqual([['graphView.details', ['nodes', 'links']]])
    expect(config.ui.propertiesSegments.map(({ id }) => id)).toEqual(['graphView.info', 'graphView.properties'])
    expect(config.ui.propertiesSegments[1].editCommand).toBe('properties-edit')
  })

  it('publishes what a bookmark of each mounted surface keeps, and shows it again', async () => {
    const mock = createMockValleyApi({ activePath: 'Fern.md', indexEntries: [{ relPath: 'Fern.md', title: 'Fern', kind: 'note', mtimeMs: 0, frontmatter: {} }] })
    const dispose = plugin.register(mock.api)
    const surfaces = mock.api.interop.extensions.providers(PLUGIN_SURFACE_V1).map(({ extension }) => extension)
    const page = surfaces.find(({ surface }) => surface === 'main_workspace') as PluginSurfaceProvider
    const { PageView, PanelView, LocalView } = plugin
    await act(async () => { render(<><PageView surfaceId="page" /><PanelView surfaceId="panel" /><LocalView surfaceId="local" /></>) })
    expect(mock.readPublished('view', 'page')).toEqual({ title: 'Graph', preset: '', section: null })
    expect(mock.readPublished('view', 'panel')).toEqual({ title: 'Graph', preset: '', section: 'graphs' })
    expect(mock.readPublished('view', 'local')).toEqual({ title: 'Fern', itemId: 'Fern.md', preset: '', section: null, centerId: 'Fern.md' })
    await act(async () => { await page.restore({ centerId: 'Fern.md' }) })
    const { title, itemId, ...state } = mock.readPublished('view', 'page') as Record<string, never>
    expect({ title, itemId }).toEqual({ title: 'Fern', itemId: 'Fern.md' })
    for (const bookmark of config.ui.bookmarks) expect(Object.keys(written(bookmark.itemStateSchema).properties as object), bookmark.id).toEqual(Object.keys(state))
    for (const [id, route] of Object.entries(config.ui.routes)) for (const part of [state, {}, { preset: '' }]) expect(compile(route.state)(part), id).toBe(true)
    await act(async () => { await page.restore({ preset: '' }) })
    expect(mock.readPublished('view', 'page')).toEqual({ title: 'Graph', preset: '', section: null })
    await act(async () => { await page.restore(state) })
    expect(page.getSnapshot().item).toMatchObject({ id: 'Fern.md', title: 'Fern' })
    // Opened by the command alone, the page comes up as it was left.
    await act(async () => { await page.restore({}, undefined, { route: 'page' }) })
    expect(page.getSnapshot().item).toMatchObject({ id: 'Fern.md' })
    await dispose()
  })

  it('owns and disposes its stylesheet in every theme', () => {
    for (const theme of ['dark', 'light']) {
      document.documentElement.dataset.theme = theme
      for (let pass = 0; pass < 2; pass++) {
        const dispose = injectStyles()
        expect(document.querySelectorAll('#graphview-styles')).toHaveLength(1)
        dispose()
        expect(document.querySelectorAll('#graphview-styles')).toHaveLength(0)
      }
    }
  })
})

function styleSources(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isSymbolicLink() || /claude/i.test(entry.name) || ['tests', '__tests__', 'node_modules'].includes(entry.name)) return []
    const file = joinStylePath(root, entry.name)
    return entry.isDirectory() ? styleSources(file) : /\.(?:css|ts|tsx)$/.test(entry.name) ? [file] : []
  })
}

it('keeps package styles tokenized, scalable, and consistent with SDK drop markers', () => {
  const hexes = new Set(DEFAULT_PALETTE.flatMap((color) => [color.light, color.dark]))
  hexes.delete('#3b82f6')
  const fixedGlyph = new RegExp('(?!)')
  const retired = /var\(--(?:pink-color|danger-color|red-color|red|monospace-font|font-monospace|font-mono|code-font|ui-font|tint-blue-(?:bg|text))\b|--(?:pink-color|danger-color|red-color|red|monospace-font|font-monospace|font-mono|code-font|ui-font|tint-blue-(?:bg|text))\s*:/
  for (const file of styleSources(joinStylePath(process.cwd(), 'src'))) {
    const source = readStyleFile(file, 'utf8')
    expect(source, file).not.toMatch(retired)
    for (const hex of hexes) expect(source.toLowerCase(), file).not.toContain(hex)
    for (const [, selector, body] of source.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
      if (/\.drop-(?:before|after)\b|\[data-drop-position|is-drop-target/.test(selector) && /\bheight:/.test(body)) expect(body, `${file}: ${selector}`).toContain('var(--drop-indicator-fill)')
      if (/(?<![-\w])font-size:\s*[0-9.]+px/.test(body)) expect(selector, file).toMatch(fixedGlyph)
    }
  }
})
