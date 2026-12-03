import type { IndexEntry } from '@valley/plugin-sdk/types'
import { noteDocumentId, type NoteDocument, type NoteDocumentSource } from '@valley/plugin-sdk'
import type { ColorGroup, FilterState, GraphData, GraphNode, SourceColorState } from './types'
import { filtersMatcher, hasLiveFilters, queryMatcher } from './filters'
import { createRealmPool, sameItems, type Draft, type Realm, type RealmPool } from './realmModel'
import { EdgeEnds, rememberEnds, sameEnds } from './topology'
import { paletteRef, runtimePaletteSnapshot } from '@valley/plugin-sdk/palette'

export function graphPluginSources(sources: readonly NoteDocumentSource[]): NoteDocumentSource[] {
  return [...new Map(sources.map(source => [source.pluginId, source])).values()]
    .sort((a, b) => a.pluginId.localeCompare(b.pluginId, 'en'))
}

export function graphPluginColors(sources: readonly NoteDocumentSource[], overrides: Record<string, string> = {}): Record<string, string> {
  const palette = runtimePaletteSnapshot()
  const colors = palette.families.flatMap(family => palette.colors.filter(color => color.familyId === family.id)).reverse()
  return Object.fromEntries(graphPluginSources(sources).map((source, index) => [
    source.pluginId, overrides[source.pluginId] ?? paletteRef(colors[index % colors.length]?.id ?? 'blue')
  ]))
}

type Place = Pick<GraphNode, 'x' | 'y' | 'vx' | 'vy' | 'pinned'>

const isNode = (place: GraphNode | Place): place is GraphNode => 'id' in place
const sameNode = (node: GraphNode, draft: Draft, degree: number, color: string | undefined): boolean => node.label === draft.label && node.kind === draft.kind && node.path === draft.path
  && node.createdAt === draft.createdAt && node.degree === degree && node.color === color && sameItems(node.tags, draft.tags)
  && (node.documentRef === draft.documentRef || Boolean(node.documentRef && draft.documentRef && noteDocumentId(node.documentRef) === noteDocumentId(draft.documentRef)))

// deterministic-ish initial spread so the layout doesn't start collapsed
function scatter(): Place {
  const a = Math.random() * Math.PI * 2
  const r = 40 + Math.random() * 360
  return { x: Math.cos(a) * r, y: Math.sin(a) * r, vx: 0, vy: 0 }
}

/** One view's graph over a realm it may share with other views. It keeps the identity and place of the nodes that did not change. */
export function createGraphProjection(pool: RealmPool = createRealmPool()) {
  const reader = pool.join()
  /** Every node of the realm: as it is shown, or only its place while the filters hide it. */
  const places = new Map<string, GraphNode | Place>()
  let realm: Realm | undefined
  let viewSettings = ''
  let graph: GraphData = { nodes: [], edges: [] }

  /** The realm as the view shows it: filter rules, orphans, degrees and colors. */
  function show({ drafts, index, edges, source, target }: Realm, filters: FilterState, colorGroups: ColorGroup[], sourceColors: SourceColorState | undefined, pluginColors: Record<string, string>): GraphData {
    const kept = new Uint8Array(drafts.length).fill(1)
    if (hasLiveFilters(filters)) {
      const matches = filtersMatcher(filters)
      for (let i = 0; i < drafts.length; i++) if (drafts[i].kind !== 'tag' && !matches(drafts[i])) kept[i] = 0
    }
    const degrees = new Int32Array(drafts.length)
    const shownEdges: number[] = []
    for (let e = 0; e < edges.length; e++) {
      if (!kept[source[e]] || !kept[target[e]]) continue
      shownEdges.push(e)
      degrees[source[e]]++
      degrees[target[e]]++
    }
    const groups = colorGroups.filter(group => group.query.trim()).map(group => ({ color: group.color, matches: queryMatcher(group.query) }))
    const colorOf = (draft: Draft, degree: number): string | undefined => {
      const group = groups.find(({ matches }) => matches(draft))
      if (group) return group.color
      if (draft.kind === 'tag') return sourceColors?.tags
      if (draft.kind === 'attachment') return sourceColors?.attachments
      if (draft.kind === 'document' && draft.documentRef) return pluginColors[draft.documentRef.pluginId]
      return degree === 0 ? sourceColors?.orphans : undefined
    }

    const nodes: GraphNode[] = []
    const positions = new Int32Array(drafts.length)
    for (let i = 0; i < drafts.length; i++) {
      const draft = drafts[i]
      const previous = places.get(draft.id) ?? scatter()
      if (!kept[i] || (!filters.showOrphans && degrees[i] === 0)) { places.set(draft.id, previous); continue }
      const degree = degrees[i]
      const color = colorOf(draft, degree)
      let node: GraphNode
      if (isNode(previous) && sameNode(previous, draft, degree, color)) node = previous
      else {
        const { x, y, vx, vy, pinned } = previous
        node = { ...draft, degree, x, y, vx, vy, pinned, color }
        places.set(draft.id, node)
      }
      positions[i] = nodes.length
      nodes.push(node)
    }
    if (places.size > drafts.length) for (const id of places.keys()) if (!index.has(id)) places.delete(id)
    const next: GraphData = { nodes, edges: shownEdges.map(e => edges[e]) }
    if (sameItems(graph.nodes, next.nodes) && graph.edges.length === next.edges.length && graph.edges.every((edge, e) => sameEnds(edge, next.edges[e]))) return graph
    rememberEnds(next, new EdgeEnds(nodes, Int32Array.from(shownEdges, e => positions[source[e]]), Int32Array.from(shownEdges, e => positions[target[e]]), nodes.length === drafts.length ? index : undefined))
    return next
  }

  return {
    update(entries: IndexEntry[], filters: FilterState, documents: NoteDocument[] = NO_DOCUMENTS, plugins: Record<string, boolean> = {}, colorGroups: ColorGroup[] = [], sourceColors?: SourceColorState, sources?: readonly NoteDocumentSource[]): GraphData {
      const next = reader.read({ entries, documents, sources, filters, plugins })
      const pluginColors = graphPluginColors(sources ?? documents.map(({ ref }) => ({ pluginId: ref.pluginId, sourceId: ref.sourceId, label: ref.pluginId })), sourceColors?.plugins)
      const settings = JSON.stringify([filters, colorGroups, sourceColors, pluginColors])
      if (realm === next && viewSettings === settings) return graph
      realm = next
      viewSettings = settings
      return graph = show(next, filters, colorGroups, sourceColors, pluginColors)
    },
    dispose(): void {
      reader.leave()
      places.clear()
      realm = undefined
      viewSettings = ''
      graph = { nodes: [], edges: [] }
    }
  }
}

const NO_DOCUMENTS: NoteDocument[] = []

export function buildGraph(entries: IndexEntry[], filters: FilterState, documents: NoteDocument[] = [], plugins: Record<string, boolean> = {}, colorGroups: ColorGroup[] = [], sourceColors?: SourceColorState, sources?: readonly NoteDocumentSource[]): GraphData {
  return createGraphProjection().update(entries, filters, documents, plugins, colorGroups, sourceColors, sources)
}

/** Nodes whose label contains `query`: exact names first, then prefixes, then hubs. */
export function findMatches(data: GraphData, query: string): string[] {
  const wanted = query.trim().toLowerCase()
  if (!wanted) return []
  const matches: { node: GraphNode; rank: number }[] = []
  for (const node of data.nodes) {
    const label = node.label.toLowerCase()
    if (label.includes(wanted)) matches.push({ node, rank: label === wanted ? 0 : label.startsWith(wanted) ? 1 : 2 })
  }
  return matches
    .sort((a, b) => a.rank - b.rank || b.node.degree - a.node.degree || a.node.label.localeCompare(b.node.label))
    .map(({ node }) => node.id)
}
