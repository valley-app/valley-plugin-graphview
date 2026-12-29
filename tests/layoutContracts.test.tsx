import * as React from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockValleyApi, loadPackageWasm } from './harness'
import config from '../config.json'
import en from '../locales/en.json'
import { register } from '../src/index'
import { initRuntime } from '../src/runtime'
import { FenceView } from '../src/fence'
import { injectStyles } from '../src/styles'
import { GlobalGraphTab } from '../src/GlobalGraph'
import { GraphSearch } from '../src/GraphSearch'

afterEach(() => { cleanup(); document.head.querySelectorAll('style[id]').forEach((style) => style.remove()); document.body.innerHTML = '' })

describe('the graph code block', () => {
  const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  const near = (): void => {
    vi.stubGlobal('IntersectionObserver', class {
      constructor(private seen: IntersectionObserverCallback) {}
      observe(target: Element): void { this.seen([{ isIntersecting: true, target } as IntersectionObserverEntry], this as unknown as IntersectionObserver) }
      disconnect(): void {}
    })
  }
  const start = async () => {
    const mock = createMockValleyApi({
      wasm: { modules: [await loadPackageWasm(process.cwd(), 'layout')] },
      indexEntries: ['Fern', 'Moss'].map((title) => ({ relPath: `${title}.md`, title, kind: 'note' as const, mtimeMs: 0, frontmatter: {}, links: title === 'Fern' ? ['Moss'] : [] }))
    })
    return { mock, dispose: register(mock.api) }
  }
  afterEach(() => { vi.unstubAllGlobals() })

  // Valley loads Graph for the block alone: no page, panel or command of Graph ran before it.
  it('draws the graph around its note as the first thing Graph shows', async () => {
    near()
    const { dispose } = await start()
    const { container } = render(<FenceView code="height: 320" context={{ path: 'Fern.md' }} />)
    await settle()
    expect(container.querySelector('canvas')).toBeTruthy()
    expect(container.querySelector('.graph-fence-empty, .graphview-empty')).toBeNull()
    await dispose()
  })

  it('takes its height from the block, 280 by default and 800 at most, and lets the canvas fill it', async () => {
    near()
    const { dispose } = await start()
    const height = (code: string) => { const { container, unmount } = render(<FenceView code={code} context={{ path: null }} />); const { height } = container.querySelector<HTMLElement>('.graph-fence')!.style; unmount(); return height }
    expect([height(''), height('height: 320'), height('height: 5000')]).toEqual(['280px', '320px', '800px'])
    const { container } = render(<FenceView code="global: true" context={undefined} />)
    await settle()
    // The canvas is absolutely positioned inside its wrap, so the wrap only gets a height as a flex item of the block.
    const inner = getComputedStyle(container.querySelector('.graph-fence-inner')!)
    expect([inner.display, inner.flexDirection]).toEqual(['flex', 'column'])
    expect(getComputedStyle(container.querySelector('.graphview-canvas-wrap')!).flexGrow).toBe('1')
    await dispose()
  })

  it('says that a block without a note names none, and shows every example it declares', async () => {
    near()
    const { dispose } = await start()
    const { container } = render(<FenceView code="" context={{ path: null }} />)
    expect(container.querySelector('.graph-fence-empty')?.textContent).toBe(en['auto.acfc805f8a9f'])
    for (const { label, source } of config.ui.codeBlocks[0].examples) {
      const block = render(<FenceView code={source} context={{ path: 'Fern.md' }} />)
      await settle()
      expect(block.container.querySelector('.graph-fence'), label).toBeTruthy()
      expect(block.container.textContent, label).not.toContain(en['auto.acfc805f8a9f'])
      block.unmount()
    }
    await dispose()
  })
})

// ACCESS-CHK-13: a page whose document has no window any more (its frame was taken away while React still mounted it).
it('mounts the canvas in a document without a window', async () => {
  const mock = createMockValleyApi({ wasm: { modules: [await loadPackageWasm(process.cwd(), 'layout')] }, indexEntries: [{ relPath: 'Fern Canopy.md', title: 'Fern Canopy', kind: 'note', mtimeMs: 0, frontmatter: {} }] })
  initRuntime(mock.api)
  const windowless = document.implementation.createHTMLDocument()
  expect(windowless.defaultView).toBeNull()
  const { container, unmount } = render(<GlobalGraphTab />, { container: windowless.body.appendChild(windowless.createElement('div')) })
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  expect(container.querySelector('canvas')).toBeTruthy()
  unmount()
})

it('shows a plugin documents failure as a compact hint in the Graph tab and in Properties Search', async () => {
  const mock = createMockValleyApi({ wasm: { modules: [await loadPackageWasm(process.cwd(), 'layout')] }, indexEntries: [{ relPath: 'Fern Canopy.md', title: 'Fern Canopy', kind: 'note', mtimeMs: 0, frontmatter: {} }] })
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
  const mock = createMockValleyApi()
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
  const mock = createMockValleyApi({ indexEntries: entries })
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
