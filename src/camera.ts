import type { GraphNode } from './types'

export const MIN_SCALE = 0.05
export const MAX_SCALE = 5

export interface Camera {
  scale: number
  x: number
  y: number
}

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

// Sub-linear (sqrt) growth: hubs still read as hubs without uniform fat blobs.
export const radiusOf = (n: GraphNode, size: number): number =>
  (1.7 + Math.sqrt(Math.min(32, n.degree)) * 0.7) * size

/** Nodes grow with the zoom only within these bounds. */
export const nodeScale = (scale: number): number => clamp(scale, 0.15, 2.2)

/**
 * Camera that frames `nodes` with padding. With `centerId` present in the
 * data, the camera keeps that node in the middle and frames the farthest
 * neighbour on each axis, so a local graph re-centres on its active file.
 */
export function fitCamera(nodes: readonly GraphNode[], w: number, h: number, nodeSize: number, centerId?: string | null): Camera | null {
  if (nodes.length === 0 || w === 0 || h === 0) return null
  const focus = centerId ? nodes.find((n) => n.id === centerId) : undefined
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const n of nodes) {
    const r = radiusOf(n, nodeSize)
    if (n.x - r < minX) minX = n.x - r
    if (n.y - r < minY) minY = n.y - r
    if (n.x + r > maxX) maxX = n.x + r
    if (n.y + r > maxY) maxY = n.y + r
  }
  const cx = focus ? focus.x : (minX + maxX) / 2
  const cy = focus ? focus.y : (minY + maxY) / 2
  const pad = 24
  const bw = Math.max(focus ? 2 * Math.max(cx - minX, maxX - cx) : maxX - minX, 1)
  const bh = Math.max(focus ? 2 * Math.max(cy - minY, maxY - cy) : maxY - minY, 1)
  const fitScale = Math.min((w - pad * 2) / bw, (h - pad * 2) / bh)
  const scale = clamp(fitScale * (focus ? 1 : 1.04), MIN_SCALE, MAX_SCALE)
  return { scale, x: w / 2 - cx * scale, y: h / 2 - cy * scale }
}
