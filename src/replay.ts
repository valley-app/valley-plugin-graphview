import type { GraphData } from './types'
import { edgeEnds } from './topology'

/** Node ids from the oldest to the newest; undated nodes come last. */
export function graphAnimationOrder(data: GraphData): string[] {
  return [...data.nodes]
    .sort((a, b) => {
      const aTime = a.createdAt && Number.isFinite(a.createdAt) ? a.createdAt : Number.MAX_SAFE_INTEGER
      const bTime = b.createdAt && Number.isFinite(b.createdAt) ? b.createdAt : Number.MAX_SAFE_INTEGER
      return aTime - bTime || a.id.localeCompare(b.id)
    })
    .map((node) => node.id)
}

/** The graph as it was when the first `visibleCount` nodes of `order` existed. */
export function graphAnimationSlice(data: GraphData, order: readonly string[], visibleCount: number): GraphData {
  const { index, source, target } = edgeEnds(data)
  const visible = new Uint8Array(data.nodes.length)
  for (const id of order.slice(0, Math.max(0, visibleCount))) {
    const at = index.get(id)
    if (at !== undefined) visible[at] = 1
  }
  return {
    nodes: data.nodes.filter((_, i) => visible[i]),
    edges: data.edges.filter((_, e) => visible[source[e]] && visible[target[e]])
  }
}
