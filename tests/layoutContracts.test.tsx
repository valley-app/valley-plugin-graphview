import * as React from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { createMockValleyApi, loadPackageWasm } from '@valley/plugin-testkit'
import type { ValleyPluginManifest } from '@valley/plugin-sdk/types'
import manifest from '../manifest.json'
import config from '../config.json'
import { initRuntime } from '../src/runtime'
import { registerGraphFence } from '../src/fence'
import { injectStyles } from '../src/styles'
import { GlobalGraphTab } from '../src/GlobalGraph'
import { GraphSearch } from '../src/GraphSearch'

const declared = { ...manifest, ...config } as unknown as ValleyPluginManifest

afterEach(() => { cleanup(); document.head.querySelectorAll('style[id]').forEach((style) => style.remove()); document.body.innerHTML = '' })

it('lets the graph code block canvas fill the block height', () => {
  const mock = createMockValleyApi({ manifest: declared })
  initRuntime(mock.api)
  const offStyles = injectStyles()
  const dispose = registerGraphFence()
  mock.codeBlockRenderers.get('graph')?.('height: 320', document.createElement('div'), { path: null, meta: null })
  const inner = document.createElement('div')
  inner.className = 'graph-fence-inner'
  const wrap = document.createElement('div')
  wrap.className = 'graphview-canvas-wrap'
  inner.append(wrap)
  document.body.append(inner)
  // The canvas is absolutely positioned inside its wrap, so the wrap only gets a height as a flex item of the block.
  expect(getComputedStyle(inner).display).toBe('flex')
  expect(getComputedStyle(inner).flexDirection).toBe('column')
  expect(getComputedStyle(wrap).flexGrow).toBe('1')
  dispose()
  offStyles()
})

it('shows a plugin documents failure as a compact hint in the Graph tab and in Properties Search', async () => {
  const mock = createMockValleyApi({ manifest: declared, wasm: { modules: [await loadPackageWasm(process.cwd(), 'layout')] }, indexEntries: [{ relPath: 'Fern Canopy.md', title: 'Fern Canopy', kind: 'note', mtimeMs: 0, frontmatter: {} }] })
  vi.spyOn(mock.api.documents, 'query').mockRejectedValue(new Error('Plugin UI request timed out (method=api.call timeoutMs=30000)'))
  initRuntime(mock.api)
  const offStyles = injectStyles()
  const { container } = render(React.createElement(React.Fragment, null, React.createElement(GlobalGraphTab), React.createElement(GraphSearch)))
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  const alerts = [...container.querySelectorAll('[role="alert"]')]
  expect(alerts).toHaveLength(2)
  for (const alert of alerts) {
    expect(alert.classList.contains('graphview-hint')).toBe(true)
    expect(alert.classList.contains('graphview-alert')).toBe(true)
    expect(getComputedStyle(alert).marginTop).toBe('0px')
    expect(getComputedStyle(alert).flexShrink).toBe('0')
  }
  offStyles()
})

it('waits for the index before saying that no nodes match the filters', async () => {
  const mock = createMockValleyApi({ manifest: declared })
  let release!: () => void
  const observe = mock.api.index.observe.bind(mock.api.index)
  vi.spyOn(mock.api.index, 'observe').mockImplementation(((...args: Parameters<typeof observe>) => new Promise((resolve) => { release = () => resolve(observe(...args)) })) as typeof observe)
  initRuntime(mock.api)
  const offStyles = injectStyles()
  const { container } = render(React.createElement(GlobalGraphTab))
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  expect(container.querySelector('.graphview-empty')).toBeNull()
  await act(async () => { release(); await new Promise((resolve) => setTimeout(resolve, 0)) })
  expect(container.querySelector('.graphview-empty')?.textContent).toBe('No nodes match the current filters.')
  offStyles()
})

it('draws only the rows around the visible ones of a long result list and keeps the focused row', async () => {
  const entries = Array.from({ length: 1000 }, (_, i) => ({ relPath: `Field/Taxon ${String(i).padStart(4, '0')}.md`, title: `Taxon ${String(i).padStart(4, '0')}`, kind: 'note' as const, mtimeMs: 0, frontmatter: {} }))
  const mock = createMockValleyApi({ manifest: declared, indexEntries: entries })
  initRuntime(mock.api)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(440)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, width: 300, height: 44, top: 0, left: 0, bottom: 44, right: 300, toJSON: () => ({}) })
  const { container } = render(React.createElement(GraphSearch))
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  const list = container.querySelector<HTMLElement>('.graphview-search-results')!
  const rows = (): HTMLElement[] => [...list.querySelectorAll<HTMLElement>('.graphview-search-result')]
  const height = (): number => [...list.children].reduce((sum, child) => sum + (child.tagName === 'BUTTON' ? 44 : parseFloat((child as HTMLElement).style.height)), 0)
  expect(rows()[0].textContent).toBe('Taxon 0000Field/Taxon 0000.md')
  expect(rows().length).toBeLessThan(50)
  expect(height()).toBe(44000)
  act(() => rows()[1].focus())
  act(() => { list.scrollTop = 500 * 44; list.dispatchEvent(new Event('scroll', { bubbles: true })) })
  expect(rows().some((row) => row.textContent!.startsWith('Taxon 0505'))).toBe(true)
  expect(rows()[0].textContent).toContain('Taxon 0001')
  expect(document.activeElement).toBe(rows()[0])
  expect(rows().length).toBeLessThan(60)
  expect(height()).toBe(44000)
  act(() => rows()[0].blur())
  expect(rows()[0].textContent).not.toContain('Taxon 0001')
  vi.restoreAllMocks()
})
