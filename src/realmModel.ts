import type { IndexEntry } from '@valley/plugin-sdk/types'
import { noteDocumentId, parseNoteDocumentId, type NoteDocument, type NoteDocumentSource } from '@valley/plugin-sdk'
import { isPluginDocument } from './filters'
import type { FilterState, GraphEdge, GraphNode } from './types'

function basename(relPath: string): string {
  const seg = relPath.split('/').pop() ?? relPath
  return seg.replace(/\.[^.]+$/, '').toLowerCase()
}

/** Every name a link may give a file: its path and each end of it, with and without the extension (`b/c.pdf`, `c.pdf`, `b/c`, `c`). */
function pathKeys(relPath: string): string[] {
  const path = relPath.toLowerCase()
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  const forms = dot > 0 ? [path, path.slice(0, path.length - (name.length - dot))] : [path]
  return forms.flatMap((form) => form.split('/').map((_, index, parts) => parts.slice(index).join('/')))
}

/** What a node shows before filters, colors and links decide the rest. */
export type Draft = Pick<GraphNode, 'id' | 'label' | 'kind' | 'path' | 'documentRef' | 'tags' | 'createdAt'>
/** The whole realm's nodes and links under the settings that decide what exists: attachments, tags, plugins and unresolved links. */
export interface Realm {
  drafts: Draft[]
  index: Map<string, number>
  edges: GraphEdge[]
  source: Int32Array
  target: Int32Array
}

interface SourceContribution {
  links: string[]
  /** The names and node ids whose meaning or existence decides the edges. */
  names: string[]
  ids: string[]
  edges: { edge: GraphEdge; unresolved?: string }[]
}

interface EntryInput {
  id: string
  title: string
  kind: IndexEntry['kind']
  createdAt?: number
  aliases: string[]
  tags: string[]
  links: string[]
  /** Lower-case names a link may use for the entry. */
  keys: string[]
}

interface DocumentInput {
  id: string
  ref: NoteDocument['ref']
  refId: string
  title: string
  sourcePath?: string
  tags: string[]
  links: string[]
}

/** What a view shows the realm from. */
export interface RealmRequest {
  entries: readonly IndexEntry[]
  documents?: readonly NoteDocument[]
  sources?: readonly NoteDocumentSource[]
  filters: FilterState
  plugins?: Record<string, boolean>
}

export const sameItems = <T,>(a: readonly T[], b: readonly T[]): boolean => a.length === b.length && a.every((value, index) => value === b[index])
const createdAtOf = (entry: IndexEntry): number | undefined => entry.ctimeMs || entry.mtimeMs || undefined
const sameEntry = (input: EntryInput, entry: IndexEntry): boolean => input.createdAt === createdAtOf(entry)
  && sameItems(input.tags, entry.tags ?? []) && sameItems(input.links, entry.links ?? [])
const sameEntryName = (input: EntryInput, entry: IndexEntry): boolean => input.id === entry.relPath && input.title === entry.title
  && input.kind === entry.kind && sameItems(input.aliases, entry.aliases ?? [])
const entryInput = (entry: IndexEntry): EntryInput => ({
  id: entry.relPath, title: entry.title, kind: entry.kind, createdAt: createdAtOf(entry),
  aliases: [...entry.aliases ?? []], tags: [...entry.tags ?? []], links: [...entry.links ?? []],
  keys: [...new Set([...pathKeys(entry.relPath), entry.title.toLowerCase(), ...(entry.aliases ?? []).map(alias => alias.toLowerCase())])].filter(Boolean)
})

const documentLinks = (document: NoteDocument): string[] => document.resolvedLinks ?? document.links
const sameDocument = (input: DocumentInput, document: NoteDocument): boolean => input.id === document.id && input.refId === noteDocumentId(document.ref)
  && input.title === document.title && input.sourcePath === document.sourcePath && sameItems(input.tags, document.tags) && sameItems(input.links, documentLinks(document))
const documentInput = (document: NoteDocument): DocumentInput => ({
  id: document.id, ref: document.ref, refId: noteDocumentId(document.ref), title: document.title, sourcePath: document.sourcePath,
  tags: [...document.tags], links: [...documentLinks(document)]
})

const registeredDocuments = (documents: readonly NoteDocument[], sources?: readonly NoteDocumentSource[]): readonly NoteDocument[] => {
  if (!sources) return documents
  const registered = new Set(sources.map(source => JSON.stringify([source.pluginId, source.sourceId])))
  return documents.filter(document => registered.has(JSON.stringify([document.ref.pluginId, document.ref.sourceId])))
}

const settingsOf = ({ filters, plugins = {} }: RealmRequest): string => JSON.stringify([filters.showAttachments, filters.showTags, filters.existingOnly, plugins])

/** Follows the realm index incrementally: only the links of changed sources, and of sources whose targets changed, are resolved again. */
function createRealmModel() {
  const contributions = new Map<string, SourceContribution>()
  let ownEdges = new Map<string, GraphEdge[]>()
  let byKey = new Map<string, string>()
  let available = new Set<string>()
  let entries: EntryInput[] = []
  let documents: DocumentInput[] = []
  let seen: Pick<RealmRequest, 'entries' | 'documents' | 'sources'> = { entries: [] }
  let linkSettings = ''
  let realm: Realm | undefined

  /** Resolve a linked name to a path. Prefer notes; first match wins. */
  function resolveNames(): Map<string, string> {
    const names = new Map<string, string>()
    for (const entry of entries) {
      for (const key of entry.keys) if (entry.kind === 'note' || !names.has(key)) names.set(key, entry.id)
    }
    return names
  }

  /** Nodes and links before the view's filters. `IndexEntry.links` (lowercased targets, folders and extension as written) resolve back to real entries. */
  function build({ filters, plugins = {} }: RealmRequest, renamed: boolean): Realm {
    const drafts: Draft[] = []
    const index = new Map<string, number>()
    const add = (draft: Draft): void => {
      const at = index.get(draft.id)
      if (at !== undefined) { drafts[at] = draft; return }
      index.set(draft.id, drafts.length)
      drafts.push(draft)
    }
    const addUnresolved = (id: string, label: string): void => {
      if (!index.has(id)) add({ id, label, kind: 'unresolved', path: '', tags: [] })
    }

    for (const entry of entries) {
      const attachment = entry.kind === 'asset' && !isPluginDocument(entry)
      if (entry.kind === 'view' || entry.kind === 'other' || (attachment && !filters.showAttachments)) continue
      add({ id: entry.id, label: entry.title || basename(entry.id), kind: attachment ? 'attachment' : 'note', path: entry.id, tags: entry.tags, createdAt: entry.createdAt })
    }
    const shownDocuments = documents.filter(document => plugins[document.ref.pluginId] !== false)
    for (const document of shownDocuments) {
      const origin = document.sourcePath ? index.get(document.sourcePath) : undefined
      add({ id: document.id, label: document.title, kind: 'document', path: '', documentRef: document.ref, tags: document.tags, createdAt: origin === undefined ? undefined : drafts[origin].createdAt })
    }

    const names = new Set<string>()
    if (renamed) {
      const previous = byKey
      byKey = resolveNames()
      for (const [key, path] of byKey) if (previous.get(key) !== path) names.add(key)
      for (const key of previous.keys()) if (!byKey.has(key)) names.add(key)
    }
    const ids = new Set<string>()
    const previous = available
    available = new Set(index.keys())
    for (const id of available) if (!previous.has(id)) ids.add(id)
    for (const id of previous) if (!available.has(id)) ids.add(id)
    const settings = JSON.stringify([filters.existingOnly, plugins])
    const relink = linkSettings !== settings
    linkSettings = settings
    const isStale = (contribution: SourceContribution): boolean => relink
      || (names.size > 0 && contribution.names.some(name => names.has(name)))
      || (ids.size > 0 && contribution.ids.some(id => ids.has(id)))

    // Edges are found again by their ends, so an unchanged connection keeps its edge even when it changes from a link to a tag or file.
    const previousOwn = ownEdges
    const previousLinks = new Map<string, GraphEdge[]>()
    const edgeBetween = (source: string, target: string): GraphEdge =>
      previousLinks.get(source)?.find(edge => edge.target === target) ?? previousOwn.get(source)?.find(edge => edge.target === target) ?? { source, target }
    const resolveLinks = (id: string, links: string[]): SourceContribution => {
      previousLinks.set(id, contributions.get(id)?.edges.map(({ edge }) => edge) ?? [])
      const contribution: SourceContribution = { links, names: [], ids: [], edges: [] }
      const link = (target: string, unresolved?: string): void => {
        if (target === id || contribution.edges.some(({ edge }) => edge.target === target)) return
        contribution.edges.push({ edge: edgeBetween(id, target), unresolved })
      }
      for (const name of links) {
        const documentRef = parseNoteDocumentId(name)
        if (documentRef && plugins[documentRef.pluginId] === false) continue
        const alias = name.split('#')[0].toLowerCase()
        const id = documentRef ? noteDocumentId(documentRef) : name
        const target = documentRef || index.has(name) ? id : byKey.get(alias)
        contribution.names.push(alias)
        contribution.ids.push(id)
        if (target && target !== id) contribution.ids.push(target)
        if (target && index.has(target)) link(target)
        else if (!filters.existingOnly) {
          const ghost = `??:${name.toLowerCase()}`
          addUnresolved(ghost, name)
          link(ghost, name)
        }
      }
      contributions.set(id, contribution)
      return contribution
    }

    const edges: GraphEdge[] = []
    const retained = new Set<string>()
    const linkFrom = (id: string, links: string[]): void => {
      if (!index.has(id)) return
      retained.add(id)
      let contribution = contributions.get(id)
      if (!contribution || isStale(contribution) || !sameItems(contribution.links, links) || links.some(link => link.startsWith('??:'))) contribution = resolveLinks(id, links)
      for (const { edge, unresolved } of contribution.edges) {
        if (unresolved !== undefined) addUnresolved(edge.target, unresolved)
        edges.push(edge)
      }
    }
    for (const entry of entries) linkFrom(entry.id, entry.links)
    for (const document of shownDocuments) linkFrom(document.id, document.links)
    for (const id of contributions.keys()) if (!retained.has(id)) contributions.delete(id)

    // Edges that are not links in a text: a document to its file, and a node to its tags.
    ownEdges = new Map()
    const addOwnEdge = (source: string, target: string): void => {
      if (source === target || contributions.get(source)?.edges.some(({ edge }) => edge.target === target)) return
      let own = ownEdges.get(source)
      if (!own) ownEdges.set(source, own = [])
      if (own.some(edge => edge.target === target)) return
      const edge = edgeBetween(source, target)
      own.push(edge)
      edges.push(edge)
    }
    for (const document of shownDocuments) {
      if (document.sourcePath && index.has(document.sourcePath)) addOwnEdge(document.id, document.sourcePath)
    }

    // Synthetic nodes have no file timestamp. Let them appear beside their
    // earliest dated neighbour during history replay instead of all at the end.
    for (const edge of edges) {
      const source = drafts[index.get(edge.source)!]
      const target = drafts[index.get(edge.target)!]
      if (!source.createdAt && target.createdAt) source.createdAt = target.createdAt
      if (!target.createdAt && source.createdAt) target.createdAt = source.createdAt
    }

    // Tag nodes: one per distinct tag, edge note → tag.
    if (filters.showTags) {
      for (let i = 0, size = drafts.length; i < size; i++) {
        const source = drafts[i]
        for (const tag of source.tags) {
          const id = `tag:${tag.toLowerCase()}`
          const at = index.get(id)
          if (at === undefined) add({ id, label: `#${tag}`, kind: 'tag', path: '', tags: [tag], createdAt: source.createdAt })
          else {
            const node = drafts[at]
            if (source.createdAt && (!node.createdAt || source.createdAt < node.createdAt)) node.createdAt = source.createdAt
          }
          addOwnEdge(source.id, id)
        }
      }
    }

    const source = new Int32Array(edges.length)
    const target = new Int32Array(edges.length)
    for (let e = 0; e < edges.length; e++) {
      source[e] = index.get(edges[e].source)!
      target[e] = index.get(edges[e].target)!
    }
    return { drafts, index, edges, source, target }
  }

  return {
    settings: '',
    read(request: RealmRequest): Realm {
      const settings = settingsOf(request)
      let changed = !realm || this.settings !== settings
      let renamed = false
      if (seen.entries !== request.entries || seen.documents !== request.documents || seen.sources !== request.sources) {
        const noteDocuments = registeredDocuments(request.documents ?? [], request.sources)
        renamed = request.entries.length !== entries.length
        changed ||= renamed || noteDocuments.length !== documents.length
        entries = request.entries.map((entry, i) => {
          const input = entries[i]
          const sameName = input !== undefined && sameEntryName(input, entry)
          if (sameName && sameEntry(input, entry)) return input
          renamed ||= !sameName
          changed = true
          return entryInput(entry)
        })
        documents = noteDocuments.map((document, i) => {
          const input = documents[i]
          if (input !== undefined && sameDocument(input, document)) return input
          changed = true
          return documentInput(document)
        })
        seen = { entries: request.entries, documents: request.documents, sources: request.sources }
      }
      this.settings = settings
      if (changed) realm = build(request, renamed)
      return realm!
    }
  }
}

/** Shares realm models between the views that ask for the same nodes and links. */
export function createRealmPool() {
  interface Slot { model: ReturnType<typeof createRealmModel>; users: number }
  const slots = new Set<Slot>()
  return {
    join() {
      let slot: Slot | undefined
      const leave = (): void => {
        if (slot && --slot.users === 0) slots.delete(slot)
        slot = undefined
      }
      return {
        read(request: RealmRequest): Realm {
          const settings = settingsOf(request)
          if (slot?.model.settings !== settings) {
            const shared = [...slots].find(({ model }) => model.settings === settings)
            // A model nobody else reads follows its view to the new settings.
            if (shared || slot?.users !== 1) {
              leave()
              slot = shared ?? { model: createRealmModel(), users: 0 }
              slots.add(slot)
              slot.users++
            }
          }
          return slot!.model.read(request)
        },
        leave
      }
    }
  }
}

export type RealmPool = ReturnType<typeof createRealmPool>
