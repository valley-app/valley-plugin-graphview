import type { DisplayState, GraphData, GraphNode } from './types'
import { readPaletteColor } from '@valley/plugin-sdk/palette'
import { clamp, nodeScale, radiusOf, type Camera } from './camera'
import { selectVisibleLabels, type LabelCandidate } from './labels'
import { edgeEnds } from './topology'

const LABEL_MAX_CHARS = 24
/** Farthest a node's rings, an arrow or a label's halo reach beyond its geometry, in pixels. */
const REACH = 16

export interface GraphScene {
  graph: GraphData
  width: number
  height: number
  pixelRatio: number
  camera: Camera
  display: DisplayState
  centerId?: string | null
  hoverId: string | null
  /** How far the hover highlight has faded in, 0–1. */
  hover: number
  neighbors: ReadonlySet<string>
  found: ReadonlySet<string> | null
  focusId: string | null
}

const ellipsize = (s: string): string =>
  s.length > LABEL_MAX_CHARS ? `${s.slice(0, LABEL_MAX_CHARS - 1)}…` : s

export const graphNodeColor = (kind: GraphNode['kind'], nodeColor: string, faint: string, custom?: string): string =>
  kind === 'unresolved' ? faint : custom ?? nodeColor

export function graphEdgeAlphas(edgeCount: number, hover: number): { base: number; active: number; dimmed: number } {
  const density = clamp(1 - edgeCount / 6000, 0.6, 1)
  const base = 0.4 * density
  return {
    base,
    active: base + (0.96 - base) * hover,
    dimmed: base * (1 - 0.92 * hover)
  }
}

export const graphLabelAlpha = (scale: number, fade: number): number =>
  clamp((scale - (0.65 + fade)) / 0.35, 0, 1)

/** What one canvas keeps between frames: text widths at the current font and room for the screen positions. */
export interface DrawCache { font: string; widths: Map<string, number>; x: Float64Array; y: Float64Array }
export const createDrawCache = (): DrawCache => ({ font: '', widths: new Map(), x: new Float64Array(0), y: new Float64Array(0) })

class Label implements LabelCandidate {
  constructor(
    readonly id: string,
    readonly x: number,
    readonly y: number,
    readonly height: number,
    readonly priority: number,
    readonly text: string,
    readonly alpha: number,
    readonly active: boolean,
    private readonly measure: (text: string) => number
  ) {}

  get width(): number { return this.measure(this.text) }
}

/** Draws one frame. Nodes, edges and label texts beyond the canvas are skipped; what they would cover stays as it was. */
export function drawGraph(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, scene: GraphScene, cache: DrawCache): void {
  const { graph, width: w, height: h, camera: cam, display, centerId, hoverId, hover: hoverT, neighbors, found, focusId } = scene
  const { nodes, edges } = graph
  ctx.setTransform(scene.pixelRatio, 0, 0, scene.pixelRatio, 0, 0)
  ctx.clearRect(0, 0, w, h)

  const styles = getComputedStyle(canvas)
  // Labels take the brightest text tone rather than a muted one — a name over
  // a dark canvas is the thing you read, not chrome.
  const textColor = styles.getPropertyValue('--title-color')?.trim() || styles.color || '#999'
  const nodeColor = styles.getPropertyValue('--text-secondary')?.trim() || textColor
  const faint = styles.getPropertyValue('--text-tertiary')?.trim() || nodeColor
  const muted = nodeColor
  const accent = styles.getPropertyValue('--accent-color')?.trim() || '#8b5cf6'

  if (cache.x.length < nodes.length) {
    cache.x = new Float64Array(nodes.length)
    cache.y = new Float64Array(nodes.length)
  }
  const xs = cache.x
  const ys = cache.y
  for (let i = 0; i < nodes.length; i++) {
    xs[i] = nodes[i].x * cam.scale + cam.x
    ys[i] = nodes[i].y * cam.scale + cam.y
  }
  const zoom = nodeScale(cam.scale)
  const highlighting = hoverT > 0.001
  const findDim = found && !highlighting ? 0.3 : 1
  const { index, source, target } = edgeEnds(graph)
  const hovered = hoverId === null ? -1 : index.get(hoverId) ?? -1

  // ---- Edges: batch into highlighted / dimmed groups (two strokes total) ----
  // Dense graphs get fainter edges so structure stays readable.
  const { active: activeAlpha, dimmed: dimmedAlpha } = graphEdgeAlphas(edges.length, hoverT)
  const activePath = new Path2D()
  const dimmedPath = new Path2D()
  const drawArrows = display.showArrows && cam.scale >= 0.45
  const activeArrows = drawArrows ? new Path2D() : null
  const dimmedArrows = drawArrows ? new Path2D() : null
  const arrowSize = 3 + display.linkThickness * 1.6

  for (let e = 0; e < source.length; e++) {
    const a = source[e]
    const b = target[e]
    if (a < 0 || b < 0) continue
    const ax = xs[a]
    const ay = ys[a]
    const bx = xs[b]
    const by = ys[b]
    if ((ax < -REACH && bx < -REACH) || (ay < -REACH && by < -REACH) || (ax > w + REACH && bx > w + REACH) || (ay > h + REACH && by > h + REACH)) continue
    const isActive = highlighting && (a === hovered || b === hovered)
    const path = isActive ? activePath : dimmedPath
    path.moveTo(ax, ay)
    path.lineTo(bx, by)

    if (drawArrows) {
      const dx = bx - ax
      const dy = by - ay
      const d = Math.sqrt(dx * dx + dy * dy)
      const rb = radiusOf(nodes[b], display.nodeSize) * zoom
      if (d > rb + 8) {
        const ux = dx / d
        const uy = dy / d
        const tipX = bx - ux * (rb + 2)
        const tipY = by - uy * (rb + 2)
        const arrows = isActive ? activeArrows! : dimmedArrows!
        arrows.moveTo(tipX, tipY)
        arrows.lineTo(tipX - ux * arrowSize - uy * arrowSize * 0.55, tipY - uy * arrowSize + ux * arrowSize * 0.55)
        arrows.lineTo(tipX - ux * arrowSize + uy * arrowSize * 0.55, tipY - uy * arrowSize - ux * arrowSize * 0.55)
        arrows.closePath()
      }
    }
  }

  ctx.lineWidth = Math.max(0.4, display.linkThickness * 0.65)
  ctx.strokeStyle = muted
  ctx.globalAlpha = Math.max(0, dimmedAlpha) * findDim
  ctx.stroke(dimmedPath)
  if (drawArrows) {
    ctx.fillStyle = muted
    ctx.fill(dimmedArrows!)
  }
  if (highlighting) {
    ctx.strokeStyle = accent
    ctx.globalAlpha = activeAlpha
    ctx.stroke(activePath)
    if (drawArrows) {
      ctx.fillStyle = accent
      ctx.fill(activeArrows!)
    }
  }

  // ---- Nodes + labels ----
  // Plain notes fade in late and steeply; hubs surface much earlier, so a
  // zoomed-out dense graph shows only the important names — no gray mush.
  const labelAlpha = graphLabelAlpha(cam.scale, display.textFade)
  const hubLabelAlpha = clamp(labelAlpha * 1.12, 0, 1)
  const fontSize = 10.5 * clamp(cam.scale, 0.9, 1.2)
  const font = `${fontSize}px -apple-system, system-ui, sans-serif`
  ctx.font = font
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  // Halo behind label text so names stay readable over edges/nodes.
  const halo = styles.getPropertyValue('--surface-color-alt')?.trim() || '#ffffff'
  ctx.lineJoin = 'round'
  if (cache.font !== font) {
    cache.font = font
    cache.widths.clear()
  }
  const measure = (text: string): number => {
    let width = cache.widths.get(text)
    if (width === undefined) {
      width = ctx.measureText(text).width
      cache.widths.set(text, width)
    }
    return width
  }

  const labels: Label[] = []
  const palette = new Map<string, string>()
  const customColor = (color: string): string => {
    let value = palette.get(color)
    if (value === undefined) {
      value = readPaletteColor(color)
      palette.set(color, value)
    }
    return value
  }
  // The context parses every style it is given, so it is told only what changes.
  let fill = ''
  let alpha = -1
  const setAlpha = (value: number): void => { if (value !== alpha) ctx.globalAlpha = alpha = value }
  const ring = (x: number, y: number, r: number, lineWidth: number, color: string, value: number): void => {
    setAlpha(value)
    ctx.strokeStyle = color
    ctx.lineWidth = lineWidth
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.stroke()
  }

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    const sx = xs[i]
    const sy = ys[i]
    const r = radiusOf(n, display.nodeSize) * zoom
    const isHovered = i === hovered
    const isNeighbor = neighbors.size > 0 && neighbors.has(n.id)
    const isFocused = n.id === focusId
    const isFound = found !== null && found.has(n.id)
    const isCenter = n.id === centerId
    if (sx + r >= -REACH && sy + r >= -REACH && sx - r <= w + REACH && sy - r <= h + REACH) {
      const isNear = isHovered || isNeighbor
      const dimT = highlighting && !isNear ? hoverT : 0
      const nodeAlpha = isFocused || isNear ? 1 : (1 - 0.9 * dimT) * (found && !isFound ? 0.15 : 1)
      const color = isHovered || isCenter || isFocused ? accent : graphNodeColor(n.kind, nodeColor, faint, n.color ? customColor(n.color) : undefined)
      setAlpha(isHovered ? 1 : nodeAlpha)
      ctx.beginPath()
      ctx.arc(sx, sy, r, 0, Math.PI * 2)
      if (n.kind === 'unresolved') {
        ctx.strokeStyle = color
        ctx.lineWidth = 1
        ctx.stroke()
      } else {
        if (color !== fill) ctx.fillStyle = fill = color
        ctx.fill()
      }
      if (isCenter && centerId) {
        setAlpha(1)
        ctx.strokeStyle = accent
        ctx.lineWidth = 2
        ctx.stroke()
      }
      if (n.pinned) ring(sx, sy, r + 2.5, 1, textColor, nodeAlpha * 0.7)
      if ((isFound || isFocused) && !isHovered) ring(sx, sy, r + 3, isFocused ? 3 : 1.5, accent, 1)
      if (isHovered && hoverT > 0.01) ring(sx, sy, r + 3, 2, accent, hoverT)
    }

    const zoomAlpha = n.degree >= 6 ? hubLabelAlpha : labelAlpha
    const active = isHovered || (highlighting && isNeighbor) || isFound
    const thisLabelAlpha = active
      ? Math.max(zoomAlpha, isFound ? 0.95 : hoverT)
      : zoomAlpha * (highlighting ? 1 - 0.95 * hoverT : 0.78) * (found ? 0.25 : 1)
    if (thisLabelAlpha <= 0.02) continue
    const priority =
      (isHovered ? 1_000_000 : 0) +
      (isCenter || isFocused ? 500_000 : 0) +
      (isFound ? 200_000 : 0) +
      (active ? 100_000 : 0) +
      n.degree * 100 - Math.hypot(sx - w / 2, sy - h / 2) * 0.01
    labels.push(new Label(n.id, sx, sy + r + 2, fontSize + 2, priority, ellipsize(n.label), thisLabelAlpha, active, measure))
  }

  // Labels beyond the canvas take part in the selection, so panning never changes which names win.
  const labelLimit = Math.max(16, Math.floor((w * h) / (highlighting ? 8500 : 6800)))
  const visible = selectVisibleLabels(labels, labelLimit)
  for (const label of labels.filter(({ id }) => visible.has(id)).sort((a, b) => a.priority - b.priority)) {
    const half = label.width / 2 + REACH
    if (label.x + half < 0 || label.x - half > w || label.y - REACH > h || label.y + label.height + REACH < 0) continue
    ctx.globalAlpha = label.alpha * (label.active ? 0.92 : 0.72)
    ctx.strokeStyle = halo
    ctx.lineWidth = 3.2
    ctx.strokeText(label.text, label.x, label.y)
    ctx.globalAlpha = label.alpha
    ctx.fillStyle = textColor
    ctx.fillText(label.text, label.x, label.y)
  }
  ctx.globalAlpha = 1
}
