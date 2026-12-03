import type { GraphData, GraphEdge, GraphNode } from './types'

/** A graph's edges as node positions. */
export class EdgeEnds {
  private positions?: Map<string, number>

  constructor(
    private readonly nodes: readonly GraphNode[],
    /** Position of every edge's ends in `nodes`, -1 for an end that is not among them. */
    readonly source: Int32Array,
    readonly target: Int32Array,
    positions?: Map<string, number>
  ) { this.positions = positions }

  /** Position of every node, by id. */
  get index(): Map<string, number> {
    return this.positions ??= nodePositions(this.nodes)
  }
}

function nodePositions(nodes: readonly GraphNode[]): Map<string, number> {
  const positions = new Map<string, number>()
  for (let i = 0; i < nodes.length; i++) positions.set(nodes[i].id, i)
  return positions
}

const known = new WeakMap<readonly GraphNode[], { edges: readonly GraphEdge[]; ends: EdgeEnds }>()

/** Keeps the ends a graph's builder already knows. */
export function rememberEnds({ nodes, edges }: GraphData, ends: EdgeEnds): void {
  known.set(nodes, { edges, ends })
}

/** A graph's edge ends, worked out once per graph. */
export function edgeEnds(graph: GraphData): EdgeEnds {
  const { nodes, edges } = graph
  const cached = known.get(nodes)
  if (cached?.edges === edges) return cached.ends
  const positions = nodePositions(nodes)
  const source = new Int32Array(edges.length)
  const target = new Int32Array(edges.length)
  for (let e = 0; e < edges.length; e++) {
    source[e] = positions.get(edges[e].source) ?? -1
    target[e] = positions.get(edges[e].target) ?? -1
  }
  const ends = new EdgeEnds(nodes, source, target, positions)
  rememberEnds(graph, ends)
  return ends
}

interface Adjacency { offsets: Int32Array; edges: Int32Array }
const adjacencies = new WeakMap<EdgeEnds, Adjacency>()

/** Edges at every node, in either direction: `edges[offsets[i]]` up to `edges[offsets[i + 1]]`. */
function adjacency(ends: EdgeEnds, size: number): Adjacency {
  let known = adjacencies.get(ends)
  if (!known) {
    const { source, target } = ends
    const offsets = new Int32Array(size + 1)
    const linked = (e: number): boolean => source[e] >= 0 && target[e] >= 0
    for (let e = 0; e < source.length; e++) if (linked(e)) { offsets[source[e] + 1]++; offsets[target[e] + 1]++ }
    for (let i = 0; i < size; i++) offsets[i + 1] += offsets[i]
    const next = offsets.slice(0, size)
    const edges = new Int32Array(offsets[size])
    for (let e = 0; e < source.length; e++) if (linked(e)) { edges[next[source[e]]++] = e; edges[next[target[e]]++] = e }
    known = { offsets, edges }
    adjacencies.set(ends, known)
  }
  return known
}

/** Restrict a graph to nodes within `depth` hops of `centerId` (undirected). */
export function localSubgraph(full: GraphData, centerId: string, depth: number): GraphData {
  const ends = edgeEnds(full)
  const center = ends.index.get(centerId)
  if (center === undefined) return { nodes: [], edges: [] }
  const { offsets, edges } = adjacency(ends, full.nodes.length)
  const kept = new Uint8Array(full.nodes.length)
  const reached = [center]
  kept[center] = 1
  for (let from = 0, d = 0; d < depth && from < reached.length; d++) {
    const to = reached.length
    for (; from < to; from++) {
      const i = reached[from]
      for (let k = offsets[i]; k < offsets[i + 1]; k++) {
        const e = edges[k]
        const other = ends.source[e] === i ? ends.target[e] : ends.source[e]
        if (!kept[other]) { kept[other] = 1; reached.push(other) }
      }
    }
  }
  const inside = new Set<number>()
  for (const i of reached) {
    for (let k = offsets[i]; k < offsets[i + 1]; k++) {
      const e = edges[k]
      if (kept[ends.source[e]] && kept[ends.target[e]]) inside.add(e)
    }
  }
  return {
    nodes: reached.sort((a, b) => a - b).map((i) => full.nodes[i]),
    edges: [...inside].sort((a, b) => a - b).map((e) => full.edges[e])
  }
}

export const sameEnds = (a: GraphEdge, b: GraphEdge): boolean => a === b || (a.source === b.source && a.target === b.target)

/** Whether `next` links other nodes, or the same nodes differently. Order, positions and looks do not count. */
export function graphTopologyChanged(previous: GraphData | undefined, next: GraphData): boolean {
  if (!previous || previous.nodes.length !== next.nodes.length || previous.edges.length !== next.edges.length) return true
  if (next.nodes.some((node, i) => node.id !== previous.nodes[i].id)) {
    const ids = new Set(previous.nodes.map((node) => node.id))
    if (next.nodes.some((node) => !ids.has(node.id))) return true
  }
  if (next.edges.every((edge, i) => sameEnds(edge, previous.edges[i]))) return false
  const targets = new Map<string, Set<string>>()
  for (const edge of previous.edges) {
    const set = targets.get(edge.source)
    if (set) set.add(edge.target)
    else targets.set(edge.source, new Set([edge.target]))
  }
  return next.edges.some((edge) => !targets.get(edge.source)?.has(edge.target))
}
