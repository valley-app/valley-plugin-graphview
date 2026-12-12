import type { IndexEntry } from '@valley/plugin-sdk/types'
import type { FilterRule, FilterState, GraphNode } from './types'

interface Token {
  negate: boolean
  field: 'tag' | 'path' | 'text'
  value: string
}

/** What a query reads from a node or an index entry. */
type QueryTarget = Pick<GraphNode, 'label' | 'path' | 'tags'>

/** The query syntax, shown as the filter row's placeholder. Deliberately not a
 *  translatable string: `tag:` and `path:` are literal prefixes {@link parse}
 *  matches on, so a translated copy would name fields that do not exist. */
export const QUERY_PLACEHOLDER = 'tag:#note path:folder text'

/** Whitespace separates tokens except inside double quotes, which are dropped:
 *  `path:"Projects/Copper Finch/"` is one path token. */
function split(query: string): string[] {
  const out: string[] = []
  let current = ''
  let quoted = false
  for (const char of query.trim()) {
    if (char === '"') quoted = !quoted
    else if (!quoted && /\s/.test(char)) {
      if (current) out.push(current)
      current = ''
    } else current += char
  }
  if (current) out.push(current)
  return out
}

function parse(query: string): Token[] {
  const out: Token[] = []
  for (const raw of split(query)) {
    let rest = raw
    const negate = rest.startsWith('-')
    if (negate) rest = rest.slice(1)
    if (rest.startsWith('tag:')) {
      out.push({ negate, field: 'tag', value: rest.slice(4).replace(/^#/, '').toLowerCase() })
    } else if (rest.startsWith('path:')) {
      out.push({ negate, field: 'path', value: rest.slice(5).toLowerCase() })
    } else {
      out.push({ negate, field: 'text', value: rest.toLowerCase() })
    }
  }
  return out
}

function matchToken(node: QueryTarget, t: Token): boolean {
  if (!t.value) return true
  switch (t.field) {
    case 'tag':
      return node.tags.some((tag) => tag.toLowerCase() === t.value || tag.toLowerCase().startsWith(`${t.value}/`))
    case 'path':
      return node.path.toLowerCase().includes(t.value)
    case 'text':
      return (
        node.label.toLowerCase().includes(t.value) ||
        node.path.toLowerCase().includes(t.value) ||
        node.tags.some((tag) => tag.toLowerCase().includes(t.value))
      )
  }
}

/** Parse once, match many: all tokens must pass (AND). Empty query matches everything. */
export function queryMatcher(query: string): (node: QueryTarget) => boolean {
  const tokens = parse(query)
  if (!tokens.length) return () => true
  return (node) => tokens.every((t) => (t.negate ? !matchToken(node, t) : matchToken(node, t)))
}

/** A rule with nothing typed in it filters nothing — a half-written row must not empty the graph. */
const isLive = (rule: FilterRule): boolean => rule.query.trim().length > 0

type BaseAndRules = Pick<FilterState, 'base' | 'rules'>

/** True when the base or a row would actually change what the graph shows. */
export function hasLiveFilters({ base, rules }: BaseAndRules): boolean {
  return Boolean(base.trim()) || rules.some(isLive)
}

interface LiveRule { id: string; exclude: boolean; matches: (node: QueryTarget) => boolean }

const liveRules = (rules: readonly FilterRule[]): LiveRule[] =>
  rules.filter(isLive).map((rule) => ({ id: rule.id, exclude: rule.exclude, matches: queryMatcher(rule.query) }))

/**
 * The graph starts from its base — the whole realm unless the base names less.
 * The rows read top to bottom and the first that matches adds or takes away, so
 * on a collision the higher row wins. Tokens inside one row still AND, so
 * `tag:#x -draft` keeps its meaning as a single row.
 */
export function filtersMatcher({ base, rules }: BaseAndRules): (node: QueryTarget) => boolean {
  const start = queryMatcher(base)
  const live = liveRules(rules)
  if (!live.length) return start
  return (node) => {
    const winner = live.find((rule) => rule.matches(node))
    return winner ? !winner.exclude : start(node)
  }
}

interface FilterCounts {
  /** Files of the base. */
  base: number
  /** Files each live row adds or takes away, compared with the rows below it and the base, by rule id. */
  changed: Record<string, number>
}

const entryTarget = (entry: IndexEntry): QueryTarget => ({
  label: entry.title || (entry.relPath.split('/').pop() ?? entry.relPath).replace(/\.[^.]+$/, ''),
  path: entry.relPath,
  tags: entry.tags ?? []
})

/** A plugin document: a non-note file whose type declares links (a drawing that links notes). It is drawn and counted like a note; files without links stay attachments. */
export const isPluginDocument = (entry: Pick<IndexEntry, 'kind' | 'links'>): boolean => entry.kind === 'asset' && (entry.links?.length ?? 0) > 0

const isCounted = (entry: IndexEntry, showAttachments: boolean): boolean =>
  entry.kind !== 'view' && entry.kind !== 'other' && (entry.kind !== 'asset' || showAttachments || isPluginDocument(entry))

/** Realm files of the base and what each row changes — tags, unresolved links
 *  and plugin items are not files, so they are not counted. */
export function filterCounts(entries: readonly IndexEntry[], { base, rules }: BaseAndRules, showAttachments: boolean): FilterCounts {
  const start = queryMatcher(base)
  const live = liveRules(rules)
  const counts: FilterCounts = { base: 0, changed: Object.fromEntries(live.map(({ id }) => [id, 0])) }
  for (const entry of entries) {
    if (!isCounted(entry, showAttachments)) continue
    const target = entryTarget(entry)
    const inBase = start(target)
    if (inBase) counts.base++
    const [winner, next] = live.filter((rule) => rule.matches(target))
    if (winner && (next ? !next.exclude : inBase) === winner.exclude) counts.changed[winner.id]++
  }
  return counts
}

/** Realm files the base and the rows leave in the graph. */
export function shownFiles(entries: readonly IndexEntry[], filters: BaseAndRules, showAttachments: boolean): number {
  const matches = filtersMatcher(filters)
  return entries.filter((entry) => isCounted(entry, showAttachments) && matches(entryTarget(entry))).length
}
