import * as React from 'react'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createMockValleyApi, loadPackageWasm, type PackageWasmModule } from '@valley/plugin-testkit'
import { layoutKernelFor, type LayoutKernel } from '../src/layout'
import { GraphCanvas, graphForcesChanged } from '../src/GraphCanvas'
import { createDrawCache, drawGraph, graphEdgeAlphas, graphLabelAlpha, graphNodeColor } from '../src/draw'
import { selectVisibleLabels } from '../src/labels'
import { graphAnimationOrder, graphAnimationSlice } from '../src/replay'
import { graphTopologyChanged } from '../src/topology'
import type { ForceState, GraphData, GraphNode } from '../src/types'
import { initRuntime } from '../src/runtime'
import { DEFAULT_CONFIG } from '../src/settings'
import { getGraphIndex } from '../src/indexOwner'
import { randomGraph } from './layoutFixtures'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

let layoutModule: PackageWasmModule
let shared: ReturnType<typeof createMockValleyApi>
let kernel: LayoutKernel

/** A mock API whose frame `api.wasm` serves the committed layout module, with the kernel already instantiated. */
async function graphApi(): Promise<ReturnType<typeof createMockValleyApi>> {
  const mock = createMockValleyApi({ wasm: { modules: [layoutModule] } })
  await layoutKernelFor(mock.api).pending
  return mock
}

beforeAll(async () => {
  layoutModule = await loadPackageWasm(process.cwd(), 'layout')
  shared = await graphApi()
  kernel = await layoutKernelFor(shared.api).pending
})

/** Ticks a graph in its own kernel layout and syncs the positions back onto the node objects after every tick. */
function tick(graph: GraphData, forces: ForceState, alpha: number, pinnedId?: string): number {
  const layout = kernel.create()
  layout.load(graph)
  const next = layout.tick(forces, alpha, pinnedId ? graph.nodes.findIndex((value) => value.id === pinnedId) : -1)
  layout.read(graph.nodes)
  layout.dispose()
  return next
}

const FORCES: ForceState = { center: 1, repel: 1, link: 1, linkDistance: 75 }

function node(id: string, x: number, y: number): GraphNode {
  return { id, label: id, kind: 'note', path: `${id}.md`, tags: [], degree: 0, x, y, vx: 0, vy: 0 }
}

const dist = (a: GraphNode, b: GraphNode): number => Math.hypot(a.x - b.x, a.y - b.y)

describe('kernel repulsion', () => {
  const REPEL: ForceState = { center: 0, repel: 1, link: 0, linkDistance: 75 }

  it('pushes nearby nodes apart', () => {
    const a = node('a', 0, 0)
    const b = node('b', 4, 0)
    tick({ nodes: [a, b], edges: [] }, REPEL, 1)
    expect(a.vx).toBeLessThan(0)
    expect(b.vx).toBeGreaterThan(0)
  })

  it('handles coincident nodes without NaN', () => {
    const nodes = [node('a', 5, 5), node('b', 5, 5), node('c', 5, 5)]
    tick({ nodes, edges: [] }, REPEL, 1)
    for (const n of nodes) {
      expect(Number.isFinite(n.vx)).toBe(true)
      expect(Number.isFinite(n.vy)).toBe(true)
      expect(Number.isFinite(n.x)).toBe(true)
    }
    expect(new Set(nodes.map((n) => `${n.x},${n.y}`)).size).toBe(3)
  })

  it('approximates the pairwise force for a far cluster', () => {
    // A tight far-away cluster of 10 should repel roughly like one body of mass 10.
    const probe = node('p', 0, 0)
    const cluster = Array.from({ length: 10 }, (_, i) => node(`c${i}`, 1000 + (i % 3), 1000 + Math.floor(i / 3)))
    tick({ nodes: [probe, ...cluster], edges: [] }, REPEL, 1)
    const d2 = 1000 * 1000 * 2
    const expected = (2500 * 10) / d2
    const got = Math.hypot(probe.vx, probe.vy) / 0.82
    expect(got).toBeGreaterThan(expected * 0.8)
    expect(got).toBeLessThan(expected * 1.2)
  })
})

describe('graph labels', () => {
  it('keeps the highest-priority label and removes collisions', () => {
    const visible = selectVisibleLabels([
      { id: 'background', x: 100, y: 100, width: 80, height: 12, priority: 1 },
      { id: 'hovered', x: 102, y: 101, width: 80, height: 12, priority: 100 },
      { id: 'separate', x: 250, y: 100, width: 80, height: 12, priority: 2 }
    ], 10)

    expect([...visible].sort()).toEqual(['hovered', 'separate'])
  })

  it('caps dense label sets after collision removal', () => {
    const visible = selectVisibleLabels(
      Array.from({ length: 20 }, (_, index) => ({
        id: `n${index}`,
        x: index * 100,
        y: 100,
        width: 40,
        height: 12,
        priority: index
      })),
      6
    )

    expect(visible.size).toBe(6)
    expect(visible.has('n19')).toBe(true)
  })
})

function cameraHarness(data: GraphData) {
  initRuntime(shared.api)
  let now = 0
  let sequence = 0
  let width = 800
  let resize = (): void => {}
  const frames = new Map<number, FrameRequestCallback>()
  const arc = vi.fn()
  const context = new Proxy({ arc, measureText: () => ({ width: 40 }) }, {
    get(target, key) { return key in target ? Reflect.get(target, key) : () => {} }
  })
  vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} closePath() {} })
  vi.stubGlobal('ResizeObserver', class { constructor(callback: () => void) { resize = callback } observe() {} disconnect() {} })
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++sequence, callback); return sequence })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id) })
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ x: 0, y: 0, width, height: 600, top: 0, left: 0, bottom: 600, right: width, toJSON: () => ({}) }))
  const props = { data, config: DEFAULT_CONFIG, onOpen: () => {}, pins: Object.fromEntries(data.nodes.filter(n => n.pinned).map(n => [n.id, { x: n.x, y: n.y }])) }
  const mounted = render(React.createElement(GraphCanvas, props))
  const canvas = mounted.container.querySelector('canvas')!
  return {
    arc,
    frames,
    canvas,
    unmount: mounted.unmount,
    step(ms = 16) {
      now += ms
      const pending = [...frames.values()]
      frames.clear()
      arc.mockClear()
      act(() => { for (const frame of pending) frame(now) })
    },
    settle() { for (let i = 0; frames.size && i < 500; i++) this.step() },
    resize(nextWidth: number) { act(() => { width = nextWidth; resize() }) },
    rerender() { mounted.rerender(React.createElement(GraphCanvas, { ...props, data: { nodes: data.nodes.map(n => ({ ...n, color: '#456' })), edges: [...data.edges] } })) },
    /** Another saved graph, or the same one with other nodes. */
    show(graphKey: string, nodes: GraphNode[]) { mounted.rerender(React.createElement(GraphCanvas, { ...props, graphKey, pins: Object.fromEntries(nodes.map(n => [n.id, { x: n.x, y: n.y }])), data: { nodes, edges: [] } })) },
    /** How many nodes are on the canvas (one beyond its edge is not drawn), and the middle of them. */
    framed() {
      const xs = [...new Set(arc.mock.calls.map(([x]) => x as number))]
      return { nodes: xs.length, middle: Math.round((Math.min(...xs) + Math.max(...xs)) / 2) }
    }
  }
}

// README-GRAPHVIEW-1
describe('the frame around the graph', () => {
  const pair = (left: string, right: string, x: number) => [node(left, x, 0), node(right, x + 400, 0)].map((n) => ({ ...n, pinned: true }))
  const wheel = (canvas: HTMLElement): void => { fireEvent.wheel(canvas, { clientX: 100, clientY: 100, deltaY: 300 }) }

  it('is set anew for another saved graph, and stays while the shown graph changes', () => {
    const view = cameraHarness({ nodes: pair('Fern', 'Moss', 0), edges: [] })
    view.show('Habitats', pair('Fern', 'Moss', 0))
    view.settle()
    expect(view.framed()).toEqual({ nodes: 2, middle: 400 })
    view.show('Habitats', [...pair('Fern', 'Moss', 0), { ...node('Reed', 9000, 0), pinned: true }])
    view.settle()
    expect(view.framed()).toEqual({ nodes: 2, middle: 400 })
    wheel(view.canvas)
    view.settle()
    const zoomed = view.framed()
    expect(zoomed.middle).not.toBe(400)
    view.show('Moss habitats', [...pair('Fern', 'Moss', 0), { ...node('Reed', 9000, 0), pinned: true }])
    view.settle()
    expect(view.framed()).toEqual(zoomed)
    view.show('Wetlands', pair('Reed', 'Heron', 9000))
    view.settle()
    expect(view.framed()).toEqual({ nodes: 2, middle: 400 })
  })

  it('follows the size of its panel until the person moves or zooms the graph', () => {
    const view = cameraHarness({ nodes: pair('Fern', 'Moss', 0), edges: [] })
    view.settle()
    for (const width of [300, 1400]) {
      view.resize(width)
      view.settle()
      expect(view.framed()).toEqual({ nodes: 2, middle: width / 2 })
    }
    wheel(view.canvas)
    view.settle()
    const { nodes, middle } = view.framed()
    view.resize(1500)
    view.settle()
    expect(nodes).toBe(2)
    expect(view.framed()).toEqual({ nodes, middle: middle + 50 })
  })
})

describe('smooth graph camera', () => {
  it('coalesces resize notifications outside observer delivery and cancels queued geometry after unmount', () => {
    const view = cameraHarness({ nodes: [node('single', 0, 0)], edges: [] })
    view.settle()
    expect(view.canvas.width).toBe(800)
    view.resize(900)
    view.resize(1000)
    expect(view.canvas.width).toBe(800)
    expect(view.frames.size).toBe(1)
    view.step()
    expect(view.canvas.width).toBe(1000)
    view.settle()
    view.resize(1000)
    view.step()
    expect(view.frames.size).toBe(0)
    view.resize(1200)
    const pending = [...view.frames.values()]
    view.unmount()
    expect(view.frames.size).toBe(0)
    act(() => { for (const frame of pending) frame(1000) })
    expect(view.canvas.width).toBe(1000)
  })

  it('draws a lone node centered from its first frame without drifting or flickering', () => {
    const single = node('single', 320, -170)
    const view = cameraHarness({ nodes: [single], edges: [] })
    for (let i = 0; view.frames.size && i < 100; i++) {
      view.step()
      expect(view.arc.mock.calls[0].slice(0, 2)).toEqual([400, 300])
    }
    expect(view.frames.size).toBe(0)
    expect([single.x, single.y]).toEqual([320, -170])
    view.rerender()
    view.step()
    expect(view.arc.mock.calls[0].slice(0, 2)).toEqual([400, 300])
    expect(view.frames.size).toBe(0)
  })

  it('accumulates wheel bursts, eases around the cursor, reverses smoothly and leaves the layout asleep', () => {
    const single = node('single', 0, 0)
    const view = cameraHarness({ nodes: [single], edges: [] })
    view.settle()
    view.arc.mockClear()
    const wheel = (deltaY: number): void => { fireEvent.wheel(view.canvas, { clientX: 100, clientY: 100, deltaY }) }
    wheel(100)
    wheel(100)
    expect(view.arc).not.toHaveBeenCalled()
    view.step()
    const [x, y] = view.arc.mock.calls[0]
    const targetX = 100 + 300 * Math.exp(-0.3)
    expect(x).toBeGreaterThan(targetX)
    expect(x).toBeLessThan(400)
    expect((x - 100) / (y - 100)).toBeCloseTo(1.5)
    view.rerender()
    view.settle()
    expect(view.arc.mock.calls[0][0]).toBeCloseTo(targetX)
    wheel(-100)
    view.step()
    expect(view.arc.mock.calls[0][0]).toBeGreaterThan(targetX)
    expect(view.arc.mock.calls[0][0]).toBeLessThan(100 + 300 * Math.exp(-0.15))
    view.settle()
    expect(view.arc.mock.calls[0][0]).toBeCloseTo(100 + 300 * Math.exp(-0.15))
    expect(view.frames.size).toBe(0)
    expect([single.x, single.y]).toEqual([0, 0])
  })

  it.each([[1, 2, 32], [2, 0.1, 60]])('normalizes wheel delta mode %s', (deltaMode, deltaY, pixels) => {
    const view = cameraHarness({ nodes: [node('single', 0, 0)], edges: [] })
    view.settle()
    fireEvent.wheel(view.canvas, { clientX: 100, clientY: 100, deltaMode, deltaY })
    view.settle()
    expect(view.arc.mock.calls[0][0]).toBeCloseTo(100 + 300 * Math.exp(-pixels * 0.0015))
  })

  it('keeps manual zoom through pending layout fitting and a resize', () => {
    const nodes = [node('a', -100, 0), node('b', 100, 0)].map(n => ({ ...n, pinned: true }))
    const view = cameraHarness({ nodes, edges: [{ source: 'a', target: 'b' }] })
    view.step()
    const initialX = view.arc.mock.calls[0][0]
    fireEvent.wheel(view.canvas, { clientX: 400, clientY: 300, deltaY: 200 })
    view.step()
    view.resize(1000)
    view.settle()
    expect(view.arc.mock.calls[0][0]).toBeCloseTo(500 + (initialX - 400) * Math.exp(-0.3))
    expect(view.frames.size).toBe(0)
  })
})

describe('what a frame draws', () => {
  function drawn(camera: { scale: number; x: number; y: number }) {
    const calls = { arc: [] as number[][], move: [] as number[][], text: [] as string[], measured: [] as string[] }
    vi.stubGlobal('Path2D', class { moveTo(x: number, y: number) { calls.move.push([x, y]) } lineTo() {} closePath() {} })
    const context = new Proxy({
      arc: (...args: number[]) => { calls.arc.push(args.slice(0, 2)) },
      fillText: (text: string) => { calls.text.push(text) },
      measureText: (text: string) => { calls.measured.push(text); return { width: 40 } }
    }, { get: (target, key) => key in target ? Reflect.get(target, key) : () => {}, set: () => true })
    const graph = { nodes: [node('near', 0, 0), node('far', 10_000, 0), node('beyond', 10_000, 50)], edges: [{ source: 'near', target: 'far' }, { source: 'far', target: 'beyond' }] }
    const cache = createDrawCache()
    const frame = (): void => drawGraph(document.createElement('canvas'), context as unknown as CanvasRenderingContext2D, {
      graph, width: 800, height: 600, pixelRatio: 1, camera, display: DEFAULT_CONFIG.display, hoverId: null, hover: 0, neighbors: new Set(), found: null, focusId: null
    }, cache)
    frame()
    frame()
    return calls
  }

  it('skips nodes, edges and names beyond the canvas and measures a name once', () => {
    const calls = drawn({ scale: 1.5, x: 400, y: 300 })
    expect(calls.arc).toEqual([[400, 300], [400, 300]])
    expect(calls.move).toEqual([[400, 300], [400, 300]])
    expect(calls.text).toEqual(['near', 'near'])
    expect(new Set(calls.measured).size).toBe(calls.measured.length)
  })
})

describe('graph visual hierarchy', () => {
  it('suspends offscreen, hidden and zero-size simulation and resumes the same layout until disposal', async () => {
    const mock = await graphApi()
    initRuntime(mock.api)
    let intersect!: (value: boolean) => void
    let resize!: () => void
    let width = 800
    let visibility: DocumentVisibilityState = 'visible'
    let sequence = 0
    const frames = new Map<number, FrameRequestCallback>()
    const disconnectIntersection = vi.fn()
    const disconnectResize = vi.fn()
    vi.stubGlobal('IntersectionObserver', class {
      constructor(private callback: IntersectionObserverCallback) {}
      observe(target: Element) { intersect = value => this.callback([{ target, isIntersecting: value } as IntersectionObserverEntry], this as unknown as IntersectionObserver) }
      disconnect() { disconnectIntersection() }
    })
    vi.stubGlobal('ResizeObserver', class { constructor(callback: () => void) { resize = callback } observe() {} disconnect() { disconnectResize() } })
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++sequence, callback); return sequence })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id) })
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ x: 0, y: 0, width, height: 600, top: 0, left: 0, bottom: 600, right: width, toJSON: () => ({}) }))
    const data: GraphData = { nodes: [node('a', -100, 0), node('b', 100, 0)], edges: [{ source: 'a', target: 'b' }] }
    const mounted = render(React.createElement(GraphCanvas, { data, config: DEFAULT_CONFIG, onOpen: () => {} }))
    expect(frames.size).toBe(0)
    act(() => intersect(true))
    expect(frames.size).toBe(1)
    const frame = [...frames.values()][0]
    act(() => intersect(false))
    const before = data.nodes.map(value => [value.x, value.y])
    act(() => frame(16))
    expect(data.nodes.map(value => [value.x, value.y])).toEqual(before)
    expect(frames.size).toBe(0)
    act(() => intersect(true))
    act(() => { visibility = 'hidden'; document.dispatchEvent(new Event('visibilitychange')) })
    expect(frames.size).toBe(0)
    act(() => { visibility = 'visible'; document.dispatchEvent(new Event('visibilitychange')) })
    expect(frames.size).toBe(1)
    act(() => { width = 0; resize() })
    const hiddenFrames = [...frames.values()]
    frames.clear()
    act(() => { for (const callback of hiddenFrames) callback(24) })
    expect(frames.size).toBe(0)
    act(() => { width = 800; resize() })
    const sizeFrames = [...frames.values()]
    frames.clear()
    act(() => { for (const callback of sizeFrames) callback(28) })
    expect(frames.size).toBe(1)
    const resumed = [...frames.values()][0]
    frames.clear()
    act(() => resumed(32))
    expect(data.nodes.map(value => [value.x, value.y])).not.toEqual(before)
    await act(async () => { await getGraphIndex(mock.api).dispose() })
    expect(frames.size).toBe(0)
    expect(disconnectIntersection).toHaveBeenCalledOnce()
    expect(disconnectResize).toHaveBeenCalledOnce()
    mounted.unmount()
    expect(disconnectIntersection).toHaveBeenCalledOnce()
    expect(disconnectResize).toHaveBeenCalledOnce()
  })

  it('stops idle frames, redraws metadata without moving nodes, reheats rewired edges, and cancels on unmount', () => {
    initRuntime(shared.api)
    let now = 0
    let sequence = 0
    const frames = new Map<number, FrameRequestCallback>()
    const disconnected = vi.fn()
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() { disconnected() } })
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++sequence, callback); return sequence })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id) })
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, width: 800, height: 600, top: 0, left: 0, bottom: 600, right: 800, toJSON: () => ({}) })
    const step = (): void => {
      now += 16
      const pending = [...frames.values()]
      frames.clear()
      act(() => { for (const frame of pending) frame(now) })
    }
    const initial: GraphData = { nodes: [node('a', -100, 0), node('b', 100, 0), node('c', 0, 100)], edges: [{ source: 'a', target: 'b' }] }
    const props = { config: DEFAULT_CONFIG, onOpen: () => {} }
    const mounted = render(React.createElement(GraphCanvas, { ...props, data: initial }))
    for (let index = 0; frames.size && index < 500; index++) step()
    expect(frames.size).toBe(0)
    const positions = initial.nodes.map(value => [value.x, value.y])
    const recolored = { nodes: initial.nodes.map(value => ({ ...value, color: '#456' })), edges: [...initial.edges] }
    mounted.rerender(React.createElement(GraphCanvas, { ...props, data: recolored }))
    step()
    expect(frames.size).toBe(0)
    expect(recolored.nodes.map(value => [value.x, value.y])).toEqual(positions)
    mounted.rerender(React.createElement(GraphCanvas, { ...props, data: { ...recolored, edges: [{ source: 'a', target: 'c' }] } }))
    step()
    expect(frames.size).toBe(1)
    expect(recolored.nodes.map(value => [value.x, value.y])).not.toEqual(positions)
    mounted.unmount()
    expect(frames.size).toBe(0)
    expect(disconnected).toHaveBeenCalled()
  })

  it('reheats changed link endpoints but keeps reordered or restyled topology asleep', () => {
    const original: GraphData = { nodes: [node('a', 1, 2), node('b', 3, 4), node('c', 5, 6)], edges: [{ source: 'a', target: 'b' }] }
    expect(graphTopologyChanged(original, { ...original, edges: [{ source: 'a', target: 'c' }] })).toBe(true)
    expect(graphTopologyChanged(original, { ...original, edges: [{ source: 'b', target: 'a' }] })).toBe(true)
    expect(graphTopologyChanged(original, { nodes: [...original.nodes].reverse().map(value => ({ ...value, x: 100, color: '#456' })), edges: [...original.edges] })).toBe(false)
    expect(graphTopologyChanged(undefined, original)).toBe(true)
  })

  it('replays dated nodes oldest-first and reveals only complete edges', () => {
    const oldest = { ...node('oldest', 0, 0), createdAt: 10 }
    const newest = { ...node('newest', 0, 0), createdAt: 30 }
    const middle = { ...node('middle', 0, 0), createdAt: 20 }
    const undated = node('undated', 0, 0)
    const data: GraphData = {
      nodes: [newest, undated, oldest, middle],
      edges: [
        { source: 'oldest', target: 'middle' },
        { source: 'middle', target: 'newest' },
        { source: 'newest', target: 'undated' }
      ]
    }
    const order = graphAnimationOrder(data)
    expect(order).toEqual(['oldest', 'middle', 'newest', 'undated'])
    expect(graphAnimationSlice(data, order, 2)).toEqual({
      nodes: [oldest, middle],
      edges: [{ source: 'oldest', target: 'middle' }]
    })
  })

  it('uses color groups for resolved nodes and keeps unresolved nodes faint', () => {
    for (const kind of ['note', 'tag', 'attachment'] as const) {
      expect(graphNodeColor(kind, 'neutral', 'faint')).toBe('neutral')
      expect(graphNodeColor(kind, 'neutral', 'faint', 'group')).toBe('group')
    }
    expect(graphNodeColor('unresolved', 'neutral', 'faint', 'group')).toBe('faint')
  })

  it('keeps the resting web visible and strongly isolates hover connections', () => {
    const rest = graphEdgeAlphas(500, 0)
    const hover = graphEdgeAlphas(500, 1)
    expect(rest.base).toBeGreaterThan(0.3)
    expect(hover.active).toBeGreaterThan(0.9)
    expect(hover.dimmed).toBeLessThan(0.04)
  })

  it('removes labels completely at distant zoom levels', () => {
    expect(graphLabelAlpha(1, 0.5)).toBe(0)
    expect(graphLabelAlpha(1.25, 0.5)).toBeGreaterThan(0)
    expect(graphLabelAlpha(1.5, 0.5)).toBe(1)
  })

  it('restarts the layout for every force control, including link distance', () => {
    for (const [key, value] of [
      ['center', 2],
      ['repel', 2],
      ['link', 2],
      ['linkDistance', 140]
    ] as const) {
      expect(graphForcesChanged(FORCES, { ...FORCES, [key]: value })).toBe(true)
    }
    expect(graphForcesChanged(FORCES, { ...FORCES })).toBe(false)
  })
})

describe('layout kernel in the canvas', () => {
  function frameHarness(mock: ReturnType<typeof createMockValleyApi>, data: GraphData) {
    initRuntime(mock.api)
    let now = 0
    let sequence = 0
    const frames = new Map<number, FrameRequestCallback>()
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++sequence, callback); return sequence })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id) })
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, width: 800, height: 600, top: 0, left: 0, bottom: 600, right: 800, toJSON: () => ({}) })
    const mounted = render(React.createElement(GraphCanvas, { data, config: DEFAULT_CONFIG, onOpen: () => {} }))
    return {
      frames,
      mounted,
      step() {
        now += 16
        const pending = [...frames.values()]
        frames.clear()
        act(() => { for (const frame of pending) frame(now) })
      }
    }
  }

  it('runs one kernel tick per frame and syncs the positions back onto the nodes', () => {
    const graph = (): GraphData => ({ nodes: [node('a', -100, 0), node('b', 100, 0), node('c', 0, 100), node('d', 3, 3)], edges: [{ source: 'a', target: 'b' }, { source: 'c', target: 'd' }] })
    const shown = graph()
    const view = frameHarness(shared, shown)
    for (let i = 0; i < 5; i++) view.step()
    const reference = graph()
    const layout = kernel.create()
    layout.load(reference)
    let alpha = 1
    for (let i = 0; i < 5; i++) alpha = layout.tick(DEFAULT_CONFIG.forces, alpha, -1)
    layout.read(reference.nodes)
    layout.dispose()
    expect(shown.nodes.map((n) => [n.x, n.y, n.vx, n.vy])).toEqual(reference.nodes.map((n) => [n.x, n.y, n.vx, n.vy]))
    view.mounted.unmount()
  })

  it('keeps the graph still and shows a localized alert when the layout module cannot load', async () => {
    const broken = createMockValleyApi()
    await expect(layoutKernelFor(broken.api).pending).rejects.toThrow()
    const data: GraphData = { nodes: [node('a', -100, 0), node('b', 100, 0)], edges: [{ source: 'a', target: 'b' }] }
    const view = frameHarness(broken, data)
    await act(async () => { await Promise.resolve() })
    for (let i = 0; view.frames.size && i < 20; i++) view.step()
    expect(data.nodes.map((n) => [n.x, n.y])).toEqual([[-100, 0], [100, 0]])
    expect(view.mounted.getByRole('alert').textContent).toBe('The graph layout could not start, so nodes stay where they are. Reload Graph View to try again.')
    view.mounted.unmount()
  })
})

describe('tick', () => {
  it('separates overlapping nodes and stays finite on a few hundred nodes', () => {
    const nodes = Array.from({ length: 300 }, (_, i) =>
      node(`n${i}`, Math.cos(i) * 10, Math.sin(i) * 10)
    )
    const edges = Array.from({ length: 200 }, (_, i) => ({ source: `n${i}`, target: `n${i + 50}` }))
    const graph: GraphData = { nodes, edges }
    let alpha = 1
    for (let i = 0; i < 60; i++) alpha = tick(graph, FORCES, alpha)
    expect(alpha).toBeLessThan(1)
    for (const n of nodes) {
      expect(Number.isFinite(n.x)).toBe(true)
      expect(Number.isFinite(n.y)).toBe(true)
    }
    // The blob must have expanded well past its 10px seed radius.
    const spread = Math.max(...nodes.map((n) => Math.hypot(n.x, n.y)))
    expect(spread).toBeGreaterThan(30)
  })

  it('pulls linked nodes toward the spring length', () => {
    const a = node('a', -300, 0)
    const b = node('b', 300, 0)
    const graph: GraphData = { nodes: [a, b], edges: [{ source: 'a', target: 'b' }] }
    let alpha = 1
    for (let i = 0; i < 200; i++) alpha = tick(graph, { ...FORCES, center: 0, repel: 0.1 }, alpha)
    expect(dist(a, b)).toBeLessThan(300)
  })

  it('honours the configured link distance', () => {
    const settle = (linkDistance: number): number => {
      const a = node('a', -300, 0)
      const b = node('b', 300, 0)
      const graph: GraphData = { nodes: [a, b], edges: [{ source: 'a', target: 'b' }] }
      let alpha = 1
      for (let i = 0; i < 400; i++) alpha = tick(graph, { ...FORCES, center: 0, repel: 0, linkDistance }, alpha)
      return dist(a, b)
    }
    expect(settle(40)).toBeLessThan(settle(200))
  })

  it('keeps a pinned (dragged) node in place while its neighbor follows', () => {
    const a = node('a', 0, 0)
    const b = node('b', 400, 0)
    const graph: GraphData = { nodes: [a, b], edges: [{ source: 'a', target: 'b' }] }
    let alpha = 1
    for (let i = 0; i < 20; i++) alpha = tick(graph, { ...FORCES, center: 0, repel: 0 }, alpha, 'a')
    expect(a.x).toBe(0)
    expect(a.y).toBe(0)
    expect(a.vx).toBe(0)
    expect(a.vy).toBe(0)
    expect(b.x).toBeLessThan(400)
  })

  it('returns 0 for an empty graph', () => {
    expect(tick({ nodes: [], edges: [] }, FORCES, 1)).toBe(0)
  })

  it('lays out 100,000 nodes, and several large graphs at once, within the module memory', () => {
    for (const sizes of [[100_000], [20_000, 20_000, 20_000]]) {
      const layouts = sizes.map((size) => { const layout = kernel.create(); layout.load(randomGraph(size, 1000, size)); return layout })
      for (const layout of layouts) {
        expect(layout.tick(FORCES, 1, -1)).toBe(0.98)
        expect(layout.buffers().x.every(Number.isFinite)).toBe(true)
      }
      layouts.forEach((layout) => layout.dispose())
    }
  })

  it('reports a layout that does not fit the module memory and keeps the module usable', () => {
    const near = { nodes: Array.from({ length: 60_000 }, (_, i) => node(`n${i}`, Math.floor(i / 2) * 5 + (i % 2) * 1e-7, 0)), edges: [] }
    const layout = kernel.create()
    layout.load(near)
    expect(() => layout.tick(FORCES, 1, -1)).toThrow('exceeds the kernel memory')
    layout.dispose()
    const small = { nodes: [node('a', -10, 0), node('b', 10, 0)], edges: [] }
    expect(tick(small, FORCES, 1)).toBe(0.98)
  })

  it('refuses a layout above the kernel bounds instead of aborting the module', () => {
    const layout = kernel.create()
    expect(() => layout.load({ nodes: Array.from({ length: 250_001 }, (_, i) => node(`n${i}`, i, 0)), edges: [] })).toThrow('exceeds the kernel bounds')
    layout.dispose()
  })
})
