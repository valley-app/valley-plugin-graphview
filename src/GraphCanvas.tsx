import { React, api } from './runtime'
import type { ForceState, GraphConfig, GraphData, GraphNode } from './types'
import type { GraphPins } from './settings'
import { MAX_SCALE, MIN_SCALE, clamp, fitCamera, nodeScale, radiusOf, type Camera } from './camera'
import { createDrawCache, drawGraph } from './draw'
import { layoutKernelFor, type LayoutHandle } from './layout'
import { graphAnimationOrder, graphAnimationSlice } from './replay'
import { edgeEnds, graphTopologyChanged } from './topology'
import { uiText } from './localization'
import { getGraphIndex, type GraphIndex } from './indexOwner'

const HOVER_FADE_MS = 150
const FIT_ANIM_MS = 400
const ZOOM_RESPONSE_MS = 65
const FIT_RESPONSE_MS = 120

interface CameraAnim {
  fromX: number
  fromY: number
  fromScale: number
  toX: number
  toY: number
  toScale: number
  start: number
  duration: number
}

interface Props {
  data: GraphData
  config: GraphConfig
  /** The saved graph shown; another one is framed anew. */
  graphKey?: string
  /** Node id to emphasise (the active file in a local graph). */
  centerId?: string | null
  onOpen: (path: string, newTab?: boolean) => void
  /** Ask the owner to centre on a node — a navigation, so it enters history. */
  onCenter?: (id: string) => void
  /** Persisted pinned positions (Alt-drag or the context menu pins). */
  pins?: GraphPins
  onTogglePin?: (id: string, pos: { x: number; y: number } | null) => void
  onUnpinAll?: () => void
  /** Increment to replay graph growth from oldest to newest. */
  animationRun?: number
  /** Find matches: drawn at full strength while everything else recedes. */
  highlightIds?: ReadonlySet<string> | null
  /** Node the camera glides to whenever `focusRun` changes. */
  focusId?: string | null
  focusRun?: number
  /** Fit around `centerId` (local neighbourhoods) instead of the whole graph's bounds. */
  centerFit?: boolean
  /** Replaces the filtered-empty message when the owner knows why nothing is drawn. */
  emptyText?: string
}

interface GraphAnimation {
  startedAt: number
  duration: number
  order: string[]
  visibleCount: number
  /** The slice shown at `visibleCount`, worked out once. */
  slice: { of: GraphData; count: number; graph: GraphData } | null
}

/** Said only once the index is current, so a graph still loading is never reported as filtered empty. */
const EmptyHint = ({ owner, text }: { owner: GraphIndex; text?: string }): ReturnType<typeof React.createElement> | null => {
  const status = React.useSyncExternalStore(owner.subscribe, owner.status, owner.status)
  return status === 'loading' ? null : React.createElement('div', { className: 'graphview-empty' }, text ?? uiText('auto.af410c618763'))
}

const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3)

export const graphForcesChanged = (previous: ForceState, next: ForceState): boolean =>
  previous.center !== next.center ||
  previous.repel !== next.repel ||
  previous.link !== next.link ||
  previous.linkDistance !== next.linkDistance

/**
 * Canvas force-graph: pan (drag bg), zoom (wheel), drag nodes, click
 * to open, animated hover highlighting, optional link arrows, zoom-to-fit.
 * Drawing (draw.ts) is O(nodes + edges) per frame; the layout is one tick per
 * frame of the WebAssembly kernel (Barnes-Hut), synced back onto the node objects.
 */
export const GraphCanvas = ({
  data,
  config,
  graphKey,
  centerId,
  onOpen,
  onCenter,
  pins,
  onTogglePin,
  onUnpinAll,
  animationRun,
  highlightIds,
  focusId,
  focusRun,
  centerFit,
  emptyText
}: Props): ReturnType<typeof React.createElement> => {
  const [owner] = React.useState(() => getGraphIndex(api))
  const [openError, setOpenError] = React.useState('')
  const [layoutError, setLayoutError] = React.useState('')
  const openNode = (node: GraphNode, newTab?: boolean): void => {
    try { owner.assertCurrent() } catch { return }
    setOpenError('')
    if (node.documentRef) {
      void owner.api.documents.open(node.documentRef, { newTab }).then((opened) => {
        try { owner.assertCurrent(); if (!opened) setOpenError(uiText('surface.unavailable')) } catch {}
      }).catch(() => { try { owner.assertCurrent(); setOpenError(uiText('surface.unavailable')) } catch {} })
    } else if (node.path) onOpen(node.path, newTab)
  }
  const wrapRef = React.useRef<HTMLDivElement | null>(null)
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null)
  const cameraRef = React.useRef<Camera>({ scale: 1, x: 0, y: 0 })
  const camAnimRef = React.useRef<CameraAnim | null>(null)
  const zoomTargetRef = React.useRef<Camera | null>(null)
  const initialFitRef = React.useRef(true)
  const centerRef = React.useRef(centerId)
  centerRef.current = centerId
  const centerFitRef = React.useRef(centerFit)
  centerFitRef.current = centerFit
  /** The last node drawn under each id, so a node that returns keeps its place and speed. */
  const posRef = React.useRef<Map<string, GraphNode>>(new Map())
  const dataRef = React.useRef<GraphData>(data)
  const animationRef = React.useRef<GraphAnimation | null>(null)
  const alphaRef = React.useRef(1)
  const layoutRef = React.useRef<LayoutHandle | null>(null)
  const layoutFailedRef = React.useRef(false)
  const loadedGraphRef = React.useRef<{ nodes: GraphNode[]; edges: GraphData['edges'] } | null>(null)
  /** Positions, speeds or pins of the nodes were changed outside the layout. */
  const movedRef = React.useRef(true)
  const drawCacheRef = React.useRef(createDrawCache())
  const failLayoutRef = React.useRef((): void => {
    layoutRef.current?.dispose()
    layoutRef.current = null
    layoutFailedRef.current = true
    setLayoutError(uiText('graph.layoutUnavailable'))
  })
  const rafRef = React.useRef<number | null>(null)
  const frameViewRef = React.useRef<Window | null>(null)
  const lastTimeRef = React.useRef(0)
  const hoverRef = React.useRef<{ id: string | null; t: number }>({ id: null, t: 0 })
  const neighborsRef = React.useRef<Set<string>>(new Set())
  const dragRef = React.useRef<{
    id: string | null
    startX: number
    startY: number
    moved: boolean
    alt: boolean
  } | null>(null)
  const sizeRef = React.useRef<{ w: number; h: number }>({ w: 0, h: 0 })
  const intersectingRef = React.useRef(typeof IntersectionObserver === 'undefined')
  const pausedAtRef = React.useRef<number | null>(null)
  const pendingFitRef = React.useRef(true)
  /** The camera still frames the graph: nobody panned, zoomed or stepped to a match since. */
  const framedRef = React.useRef(true)
  const prevCenterRef = React.useRef<string | null | undefined>(centerId)
  const prevGraphRef = React.useRef(graphKey)
  const configRef = React.useRef(config)
  configRef.current = config
  const pinsRef = React.useRef<GraphPins>(pins ?? {})
  pinsRef.current = pins ?? {}
  const onTogglePinRef = React.useRef(onTogglePin)
  onTogglePinRef.current = onTogglePin
  const onUnpinAllRef = React.useRef(onUnpinAll)
  onUnpinAllRef.current = onUnpinAll
  const onCenterRef = React.useRef(onCenter)
  onCenterRef.current = onCenter
  const findRef = React.useRef<{ ids: ReadonlySet<string> | null; focus: string | null }>({ ids: null, focus: null })
  findRef.current = { ids: highlightIds ?? null, focus: focusId ?? null }

  const visibleGraph = React.useCallback((): GraphData => {
    const animation = animationRef.current
    const data = dataRef.current
    if (!animation) return data
    const { slice, order, visibleCount } = animation
    if (slice?.of === data && slice.count === visibleCount) return slice.graph
    const graph = graphAnimationSlice(data, order, visibleCount)
    animation.slice = { of: data, count: visibleCount, graph }
    return graph
  }, [])

  const drawable = React.useCallback((): boolean => {
    try { owner.assertCurrent() } catch { return false }
    return Boolean(canvasRef.current && intersectingRef.current && canvasRef.current.ownerDocument.visibilityState !== 'hidden' && sizeRef.current.w > 0 && sizeRef.current.h > 0)
  }, [owner])
  const stopRunning = React.useCallback((): void => {
    if (rafRef.current !== null) frameViewRef.current?.cancelAnimationFrame(rafRef.current)
    rafRef.current = null
    pausedAtRef.current ??= performance.now()
  }, [])

  const draw = React.useCallback((): void => {
    if (!drawable()) return
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const { w, h } = sizeRef.current
    const { id, t } = hoverRef.current
    const { ids: found, focus } = findRef.current
    drawGraph(canvas, ctx, {
      graph: visibleGraph(),
      width: w,
      height: h,
      pixelRatio: canvas.ownerDocument.defaultView?.devicePixelRatio || 1,
      camera: cameraRef.current,
      display: configRef.current.display,
      centerId: centerRef.current,
      hoverId: id,
      hover: t,
      neighbors: neighborsRef.current,
      found,
      focusId: focus
    }, drawCacheRef.current)
  }, [visibleGraph, drawable])

  /** Animate camera to frame all nodes (with padding), or the centred node's neighbourhood around it. */
  const fitView = React.useCallback((animate: boolean, blend = 1): void => {
    const { w, h } = sizeRef.current
    const target = fitCamera(dataRef.current.nodes, w, h, configRef.current.display.nodeSize, centerFitRef.current ? centerRef.current : null)
    if (!target) return
    const { scale: toScale, x: toX, y: toY } = target
    const cam = cameraRef.current
    zoomTargetRef.current = null
    framedRef.current = true
    if (!animate) {
      cam.scale += (toScale - cam.scale) * blend
      cam.x += (toX - cam.x) * blend
      cam.y += (toY - cam.y) * blend
      camAnimRef.current = null
      return
    }
    camAnimRef.current = {
      fromX: cam.x,
      fromY: cam.y,
      fromScale: cam.scale,
      toX,
      toY,
      toScale,
      start: performance.now(),
      duration: FIT_ANIM_MS
    }
  }, [])

  const ensureRunning = React.useCallback((): void => {
    if (!drawable()) { stopRunning(); return }
    if (pausedAtRef.current !== null) {
      const resumedAt = performance.now()
      const paused = resumedAt - pausedAtRef.current
      if (animationRef.current) animationRef.current.startedAt += Math.min(paused, resumedAt - animationRef.current.startedAt)
      if (camAnimRef.current) camAnimRef.current.start += Math.min(paused, resumedAt - camAnimRef.current.start)
      pausedAtRef.current = null
    }
    if (initialFitRef.current && dataRef.current.nodes.length > 0) {
      fitView(false)
      initialFitRef.current = false
    }
    if (rafRef.current != null) return
    const view = canvasRef.current?.ownerDocument.defaultView
    if (!view) return
    frameViewRef.current = view
    lastTimeRef.current = performance.now()
    const loop = (): void => {
      if (!drawable()) { stopRunning(); return }
      const now = performance.now()
      let again = false
      const dt = Math.max(0, now - lastTimeRef.current)
      lastTimeRef.current = now

      const animation = animationRef.current
      if (animation) {
        const progress = clamp((now - animation.startedAt) / animation.duration, 0, 1)
        const nextCount = Math.max(1, Math.ceil(progress * animation.order.length))
        if (nextCount !== animation.visibleCount) {
          animation.visibleCount = nextCount
          alphaRef.current = Math.max(alphaRef.current, 0.45)
        }
        if (progress >= 1) animationRef.current = null
        else again = true
      }

      // Camera animation.
      const anim = camAnimRef.current
      if (anim) {
        const t = clamp((now - anim.start) / anim.duration, 0, 1)
        const k = easeOutCubic(t)
        const cam = cameraRef.current
        cam.x = anim.fromX + (anim.toX - anim.fromX) * k
        cam.y = anim.fromY + (anim.toY - anim.fromY) * k
        cam.scale = anim.fromScale + (anim.toScale - anim.fromScale) * k
        if (t >= 1) {
          camAnimRef.current = null
        } else again = true
      }

      const zoom = zoomTargetRef.current
      if (zoom) {
        const cam = cameraRef.current
        const blend = 1 - Math.exp(-dt / ZOOM_RESPONSE_MS)
        cam.x += (zoom.x - cam.x) * blend
        cam.y += (zoom.y - cam.y) * blend
        cam.scale += (zoom.scale - cam.scale) * blend
        if (Math.abs(zoom.scale - cam.scale) < 0.0001 && Math.hypot(zoom.x - cam.x, zoom.y - cam.y) < 0.05) {
          Object.assign(cam, zoom)
          zoomTargetRef.current = null
        } else again = true
      }

      // Hover highlight fade.
      const hover = hoverRef.current
      const target = hover.id ? 1 : 0
      if (hover.t !== target) {
        const step = dt / HOVER_FADE_MS
        hover.t = hover.t < target ? Math.min(target, hover.t + step) : Math.max(target, hover.t - step)
        if (hover.t !== target) again = true
      }

      // Ecology: one kernel tick per frame on the SoA buffers, synced both ways.
      const layout = layoutRef.current
      const simulating = alphaRef.current > 0.02
      if (simulating && layout) {
        const graph = visibleGraph()
        try {
          const loaded = loadedGraphRef.current
          if (!loaded || loaded.nodes !== graph.nodes || loaded.edges !== graph.edges) {
            layout.load(graph)
            loadedGraphRef.current = { nodes: graph.nodes, edges: graph.edges }
          } else if (movedRef.current) layout.write(graph.nodes)
          movedRef.current = false
          const dragId = dragRef.current?.id
          alphaRef.current = layout.tick(configRef.current.forces, alphaRef.current, dragId ? edgeEnds(graph).index.get(dragId) ?? -1 : -1)
          layout.read(graph.nodes)
        } catch {
          failLayoutRef.current()
        }
        again = true
        if (pendingFitRef.current) fitView(false, 1 - Math.exp(-dt / FIT_RESPONSE_MS))
        if (pendingFitRef.current && alphaRef.current < 0.05) {
          pendingFitRef.current = false
          fitView(true)
        }
      } else if (pendingFitRef.current && (!simulating || layoutFailedRef.current)) {
        pendingFitRef.current = false
        fitView(true)
        again = true
      }

      draw()
      if (again) rafRef.current = view.requestAnimationFrame(loop)
      else rafRef.current = null
    }
    rafRef.current = view.requestAnimationFrame(loop)
  }, [draw, fitView, visibleGraph, drawable, stopRunning])

  // The layout kernel: one shared instance per plugin API, one layout per canvas.
  React.useEffect(() => {
    let live = true
    const entry = layoutKernelFor(api)
    const attach = (kernel: NonNullable<typeof entry.kernel>): void => {
      if (!live) return
      try {
        layoutRef.current = kernel.create()
      } catch {
        fail()
        return
      }
      ensureRunning()
    }
    const fail = (): void => {
      if (!live) return
      failLayoutRef.current()
      ensureRunning()
    }
    if (entry.kernel) attach(entry.kernel)
    else if (entry.failed !== undefined) fail()
    else entry.pending.then(attach, fail)
    return () => {
      live = false
      layoutRef.current?.dispose()
      layoutRef.current = null
      loadedGraphRef.current = null
    }
  }, [ensureRunning])

  const kick = React.useCallback((): void => {
    alphaRef.current = Math.max(alphaRef.current, 0.6)
    ensureRunning()
  }, [ensureRunning])

  const topoRef = React.useRef<GraphData>()

  // Seed/restore positions whenever the data prop changes. Only reheat the
  // simulation when the topology actually changed — index reloads triggered by
  // unrelated realm writes (autosave, todos, …) must not make the layout boil.
  // Pins win over remembered sim positions; unpinned nodes rejoin the sim.
  const applyPins = React.useCallback((): void => {
    movedRef.current = true
    for (const n of dataRef.current.nodes) {
      const pin = pinsRef.current[n.id]
      if (pin) {
        n.pinned = true
        n.x = pin.x
        n.y = pin.y
        n.vx = 0
        n.vy = 0
      } else if (n.pinned) {
        n.pinned = false
      }
    }
  }, [])

  React.useEffect(() => {
    const hadNodes = dataRef.current.nodes.length > 0 && posRef.current.size > 0
    for (const n of data.nodes) {
      const prev = posRef.current.get(n.id)
      if (prev === n) continue
      if (prev) {
        n.x = prev.x
        n.y = prev.y
        n.vx = prev.vx
        n.vy = prev.vy
      }
      posRef.current.set(n.id, n)
    }
    dataRef.current = data
    applyPins()
    const topologyChanged = graphTopologyChanged(topoRef.current, data)
    topoRef.current = data
    // Refit on first load, for another saved graph (a renamed one shows the same nodes) and whenever a graph recenters on another file.
    if (!hadNodes || prevCenterRef.current !== centerId || (prevGraphRef.current !== graphKey && topologyChanged)) {
      pendingFitRef.current = true
    }
    prevCenterRef.current = centerId
    prevGraphRef.current = graphKey
    if (hoverRef.current.id && !data.nodes.some((n) => n.id === hoverRef.current.id)) {
      hoverRef.current.id = null
      neighborsRef.current = new Set()
    }
    if (topologyChanged) {
      kick()
    } else {
      ensureRunning()
    }
  }, [data, centerId, graphKey, kick, ensureRunning, applyPins])

  const previousAnimationRunRef = React.useRef(animationRun)
  React.useEffect(() => {
    if (animationRun === undefined || animationRun === previousAnimationRunRef.current) return
    previousAnimationRunRef.current = animationRun
    const order = graphAnimationOrder(dataRef.current)
    if (order.length < 2) return
    animationRef.current = {
      startedAt: performance.now(),
      duration: Math.min(8000, Math.max(2400, order.length * 16)),
      order,
      visibleCount: 1,
      slice: null
    }
    hoverRef.current = { id: null, t: 0 }
    neighborsRef.current = new Set()
    alphaRef.current = 1
    ensureRunning()
  }, [animationRun, ensureRunning])

  // Find: repaint on new matches, and glide to the stepped-to node at a zoom
  // where its label reads. A pending auto-fit must not pull the camera back.
  React.useEffect(() => { ensureRunning() }, [highlightIds, focusId, ensureRunning])
  React.useEffect(() => {
    if (!focusId || !focusRun) return
    const node = dataRef.current.nodes.find((n) => n.id === focusId)
    const { w, h } = sizeRef.current
    if (!node || !w || !h) return
    const cam = cameraRef.current
    const toScale = clamp(Math.max(cam.scale, 1.4), MIN_SCALE, MAX_SCALE)
    pendingFitRef.current = false
    framedRef.current = false
    zoomTargetRef.current = null
    camAnimRef.current = {
      fromX: cam.x,
      fromY: cam.y,
      fromScale: cam.scale,
      toX: w / 2 - node.x * toScale,
      toY: h / 2 - node.y * toScale,
      toScale,
      start: performance.now(),
      duration: FIT_ANIM_MS
    }
    ensureRunning()
  }, [focusId, focusRun, ensureRunning])

  // Re-apply pins when they change from outside a drag (menu pin/unpin-all).
  React.useEffect(() => {
    applyPins()
    ensureRunning()
  }, [pins, applyPins, ensureRunning])

  // Repaint on any config change (the loop idles once settled, so a paused
  // canvas would otherwise ignore display/color tweaks); re-layout live when
  // the force sliders move.
  const prevForcesRef = React.useRef(config.forces)
  React.useEffect(() => {
    const prev = prevForcesRef.current
    prevForcesRef.current = config.forces
    if (graphForcesChanged(prev, config.forces)) {
      kick()
    } else {
      ensureRunning()
    }
  }, [config, kick, ensureRunning])

  // Size tracking.
  React.useEffect(() => {
    const wrap = wrapRef.current
    const canvas = canvasRef.current
    if (!wrap || !canvas) return
    const view = canvas.ownerDocument.defaultView as (Window & typeof globalThis) | null
    if (!view) return
    let released = false
    let pendingResize: number | null = null
    const apply = (): void => {
      pendingResize = null
      if (released) return
      try { owner.assertCurrent() } catch { return }
      const rect = wrap.getBoundingClientRect()
      const dpr = view.devicePixelRatio || 1
      const previous = sizeRef.current
      const width = Math.max(1, Math.round(rect.width * dpr))
      const height = Math.max(1, Math.round(rect.height * dpr))
      if (previous.w === rect.width && previous.h === rect.height && canvas.width === width && canvas.height === height) return
      sizeRef.current = { w: rect.width, h: rect.height }
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
      canvas.style.width = `${rect.width}px`
      canvas.style.height = `${rect.height}px`
      const cam = cameraRef.current
      if (previous.w > 0 && previous.h > 0 && framedRef.current && dataRef.current.nodes.length > 0) {
        fitView(false)
      } else if (previous.w > 0 && previous.h > 0) {
        const dx = (rect.width - previous.w) / 2
        const dy = (rect.height - previous.h) / 2
        cam.x += dx
        cam.y += dy
        const zoom = zoomTargetRef.current
        if (zoom) { zoom.x += dx; zoom.y += dy }
        const anim = camAnimRef.current
        if (anim) { anim.fromX += dx; anim.toX += dx; anim.fromY += dy; anim.toY += dy }
      } else if (cam.x === 0 && cam.y === 0) {
        cam.x = rect.width / 2
        cam.y = rect.height / 2
      }
      ensureRunning()
    }
    apply()
    const ro = new view.ResizeObserver(() => {
      if (!released && pendingResize === null) pendingResize = view.requestAnimationFrame(apply)
    })
    ro.observe(wrap)
    const cleanup = (): void => {
      if (released) return
      released = true
      ro.disconnect()
      if (pendingResize !== null) view.cancelAnimationFrame(pendingResize)
      pendingResize = null
    }
    const offOwner = owner.onDispose(cleanup)
    return () => { offOwner(); cleanup() }
  }, [owner, ensureRunning, fitView])

  React.useEffect(() => {
    const wrap = wrapRef.current
    const document = canvasRef.current?.ownerDocument
    if (!wrap || !document) return
    const Observer = document.defaultView?.IntersectionObserver
    const observer = Observer ? new Observer(records => {
      const record = records.find(record => record.target === wrap)
      if (record) intersectingRef.current = record.isIntersecting
      ensureRunning()
    }) : null
    intersectingRef.current = !observer
    observer?.observe(wrap)
    const update = (): void => ensureRunning()
    document.addEventListener('visibilitychange', update)
    // The host restyles this document when the appearance changes; colours are
    // read at draw time, so repaint instead of keeping the old theme's pixels.
    const ThemeObserver = document.defaultView?.MutationObserver
    const theme = ThemeObserver ? new ThemeObserver(update) : null
    theme?.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] })
    let released = false
    const cleanup = (): void => {
      if (released) return
      released = true
      observer?.disconnect()
      theme?.disconnect()
      document.removeEventListener('visibilitychange', update)
      stopRunning()
    }
    const offOwner = owner.onDispose(cleanup)
    ensureRunning()
    return () => { offOwner(); cleanup() }
  }, [owner, ensureRunning, stopRunning])

  const nodeAt = (clientX: number, clientY: number): GraphNode | null => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    const px = clientX - rect.left
    const py = clientY - rect.top
    const cam = cameraRef.current
    const size = configRef.current.display.nodeSize
    const zoom = nodeScale(cam.scale)
    let best: GraphNode | null = null
    let bestD = Infinity
    for (const n of visibleGraph().nodes) {
      const d = (n.x * cam.scale + cam.x - px) ** 2 + (n.y * cam.scale + cam.y - py) ** 2
      if (d >= bestD) continue
      const r = radiusOf(n, size) * zoom + 6
      if (d <= r * r) {
        best = n
        bestD = d
      }
    }
    return best
  }

  const setHover = (node: GraphNode | null): void => {
    const id = node ? node.id : null
    if (id !== hoverRef.current.id) {
      hoverRef.current.id = id
      if (id) {
        const neighbors = new Set<string>()
        const graph = visibleGraph()
        const { index, source, target } = edgeEnds(graph)
        const at = index.get(id) ?? -1
        for (let e = 0; e < source.length; e++) {
          if (source[e] === at) neighbors.add(graph.edges[e].target)
          if (target[e] === at) neighbors.add(graph.edges[e].source)
        }
        neighborsRef.current = neighbors
      }
      const canvas = canvasRef.current
      if (canvas) canvas.style.cursor = id ? 'pointer' : 'grab'
      ensureRunning()
    }
  }

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    if (e.button !== 0) return
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    camAnimRef.current = null
    zoomTargetRef.current = null
    pendingFitRef.current = false
    const hit = nodeAt(e.clientX, e.clientY)
    dragRef.current = {
      id: hit ? hit.id : null,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      alt: e.altKey
    }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const drag = dragRef.current
    const cam = cameraRef.current
    if (drag) {
      const dx = e.clientX - drag.startX
      const dy = e.clientY - drag.startY
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true
      drag.startX = e.clientX
      drag.startY = e.clientY
      if (drag.id) {
        const node = dataRef.current.nodes.find((n) => n.id === drag.id)
        if (node) {
          node.x += dx / cam.scale
          node.y += dy / cam.scale
          node.vx = 0
          node.vy = 0
          movedRef.current = true
        }
        // Gentle reheat while dragging — a full kick makes the layout boil.
        alphaRef.current = Math.max(alphaRef.current, 0.3)
        ensureRunning()
      } else {
        framedRef.current = false
        cam.x += dx
        cam.y += dy
        ensureRunning()
      }
      return
    }
    setHover(nodeAt(e.clientX, e.clientY))
  }

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const drag = dragRef.current
    dragRef.current = null
    if (!drag || !drag.id) return
    const node = dataRef.current.nodes.find((n) => n.id === drag.id)
    if (!node) return
    if (!drag.moved) {
      openNode(node, owner.api.ui.hasModKey(e))
      return
    }
    // A dropped pinned node stays pinned at the new spot; Alt-drag pins.
    if (node.pinned || drag.alt) {
      node.pinned = true
      movedRef.current = true
      onTogglePinRef.current?.(node.id, { x: node.x, y: node.y })
      draw()
    }
  }

  const onPointerLeave = (): void => {
    setHover(null)
  }

  // Right-click: node actions (open / pin / copy path) or canvas actions.
  const onContextMenu = (e: React.MouseEvent<HTMLCanvasElement>): void => {
    e.preventDefault()
    const node = nodeAt(e.clientX, e.clientY)
    const position = { x: e.clientX, y: e.clientY }
    if (node) {
      void owner.api.ui
        .openMenu(
          [
            { id: 'open', label: uiText('auto.cf9b77061f7b'), enabled: Boolean(node.path || node.documentRef) },
            ...(onCenterRef.current
              ? [{ id: 'center', label: uiText('auto.331bfe68a6ba'), enabled: node.id !== centerId }]
              : []),
            { id: 'pin', label: node.pinned ? uiText('auto.2eba6a03b89a') : uiText('auto.e8b68c5b53e6') },
            { id: 'copy', label: uiText('auto.9804556fd4b8'), enabled: Boolean(node.path || node.documentRef) }
          ],
          position
        )
        .then((choice) => {
          try { owner.assertCurrent() } catch { return }
          if (choice === 'open') openNode(node)
          if (choice === 'center') onCenterRef.current?.(node.id)
          if (choice === 'copy' && (node.path || node.documentRef)) void navigator.clipboard.writeText(node.documentRef ? `[[${node.id}|${node.label}]]` : node.path)
          if (choice === 'pin') {
            const next = !node.pinned
            node.pinned = next
            movedRef.current = true
            onTogglePinRef.current?.(node.id, next ? { x: node.x, y: node.y } : null)
            if (next) ensureRunning()
            else kick()
          }
        }).catch(() => {})
      return
    }
    const anyPinned = dataRef.current.nodes.some((n) => n.pinned)
    void owner.api.ui
      .openMenu(
        [
          { id: 'fit', label: uiText('auto.be866a8e8673') },
          { id: 'unpin-all', label: uiText('auto.f4289396ca57'), enabled: anyPinned }
        ],
        position
      )
      .then((choice) => {
        try { owner.assertCurrent() } catch { return }
        if (choice === 'fit') {
          pendingFitRef.current = false
          fitView(true)
          ensureRunning()
        }
        if (choice === 'unpin-all') {
          for (const n of dataRef.current.nodes) n.pinned = false
          movedRef.current = true
          onUnpinAllRef.current?.()
          kick()
        }
      }).catch(() => {})
  }

  // Wheel zoom must be a native non-passive listener — React delegates wheel
  // passively at the root, so its synthetic handler can't preventDefault.
  React.useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      camAnimRef.current = null
      const rect = canvas.getBoundingClientRect()
      const px = e.clientX - rect.left
      const py = e.clientY - rect.top
      pendingFitRef.current = false
      framedRef.current = false
      const cam = zoomTargetRef.current ?? cameraRef.current
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1
      const delta = clamp(e.deltaY * unit, -500, 500)
      const next = clamp(cam.scale * Math.exp(-delta * 0.0015), MIN_SCALE, MAX_SCALE)
      zoomTargetRef.current = {
        x: px - ((px - cam.x) * next) / cam.scale,
        y: py - ((py - cam.y) * next) / cam.scale,
        scale: next
      }
      ensureRunning()
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', onWheel)
  }, [ensureRunning])

  const h = React.createElement
  return h(
    'div',
    { ref: wrapRef, className: 'graphview-canvas-wrap' },
    openError ? h('p', { role: 'alert', className: 'graphview-open-error' }, openError) : null,
    layoutError ? h('p', { role: 'alert', className: 'graphview-open-error' }, layoutError) : null,
    h('canvas', {
      ref: canvasRef,
      className: 'graphview-canvas',
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerLeave,
      onContextMenu,
      style: { touchAction: 'none', cursor: 'grab', display: 'block' }
    }),
    data.nodes.length === 0 ? h(EmptyHint, { owner, text: emptyText }) : null
  )
}
