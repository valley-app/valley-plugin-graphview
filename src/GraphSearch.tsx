import { React } from './runtime'
import { findMatches } from './graphModel'
import { Search, X } from './icons'
import { uiText } from './localization'
import { useGraphPresets } from './presets'
import { GLOBAL_KEYS } from './settings'
import { edgeEnds } from './topology'
import type { GraphNode } from './types'
import { patchGraphSurface, useGraphSurface } from './surfaceState'
import { useGraphProjection, useIndexEntries, useNoteDocuments } from './useGraph'

interface GraphFind {
  value: string
  /** Matching nodes. */
  count: number
  /** Position of the focused match, or -1 before the first Enter. */
  index: number
  onChange: (value: string) => void
  onStep: (delta: 1 | -1) => void
}

export const GraphSearchInput = ({ find }: { find: GraphFind }): ReturnType<typeof React.createElement> => {
  const label = uiText('graph.find')
  const hasQuery = Boolean(find.value.trim())
  return (
    <div className="search-field-row graphview-searchbar">
      <div className="graphview-find">
        <div className="search-field">
          <Search className="search-field-icon" />
          <input
            type="search"
            className="search-field-input"
            spellCheck={false}
            placeholder={label}
            aria-label={label}
            value={find.value}
            onChange={(e) => find.onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                find.onStep(e.shiftKey ? -1 : 1)
              }
              if (e.key === 'Escape') {
                find.onChange('')
                e.currentTarget.blur()
              }
            }}
          />
          {hasQuery ? (
            <span className="graphview-find-count" title={find.count ? undefined : uiText('graph.find.none')}>
              {find.index >= 0 && find.count ? `${find.index + 1}/${find.count}` : find.count}
            </span>
          ) : null}
          {hasQuery ? (
            <button type="button" className="search-field-action" aria-label={uiText('graph.find.clear')} title={uiText('graph.find.clear')} onClick={() => find.onChange('')}>
              <X />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  )
}

/** Lists longer than this draw only the rows around the visible ones. */
const WINDOWED_FROM = 200
const OVERSCAN = 12

const showsPath = (node: GraphNode): boolean => Boolean(node.path && node.path !== node.label)

/** Which rows of a long list are drawn, and the height of those that are not. Rows come in two heights, measured as they appear. */
function useRowWindow(rows: readonly GraphNode[], active: boolean) {
  const ref = React.useRef<HTMLDivElement | null>(null)
  const [heights, setHeights] = React.useState({ label: 28, path: 44 })
  const [view, setView] = React.useState({ top: 0, height: 0 })
  const [kept, setKept] = React.useState<string | null>(null)
  const offsets = React.useMemo(() => {
    const tops = new Float64Array(active ? rows.length + 1 : 1)
    for (let i = 1; i < tops.length; i++) tops[i] = tops[i - 1] + (showsPath(rows[i - 1]) ? heights.path : heights.label)
    return tops
  }, [rows, heights, active])
  const rowAt = (y: number): number => {
    let low = 0
    let high = rows.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (offsets[middle + 1] <= y) low = middle + 1
      else high = middle
    }
    return low
  }
  const measure = (): void => {
    const list = ref.current
    if (!list || !active) return
    const top = Math.floor(list.scrollTop / 100) * 100
    setView((previous) => previous.top === top && previous.height === list.clientHeight ? previous : { top, height: list.clientHeight })
  }
  React.useLayoutEffect(() => {
    const list = ref.current
    if (!list || !active) return
    measure()
    const buttons = [...list.querySelectorAll('.graphview-search-result')]
    const height = (twoLines: boolean): number | undefined =>
      buttons.find((button) => (button.childElementCount > 1) === twoLines)?.getBoundingClientRect().height || undefined
    const label = height(false)
    const path = height(true)
    setHeights((previous) => {
      const next = { label: label ?? previous.label, path: path ?? previous.path }
      return next.label === previous.label && next.path === previous.path ? previous : next
    })
  })
  React.useEffect(() => {
    const list = ref.current
    const view = list?.ownerDocument.defaultView as (Window & typeof globalThis) | null | undefined
    if (!list || !active || !view?.ResizeObserver) return
    const observer = new view.ResizeObserver(measure)
    observer.observe(list)
    return () => observer.disconnect()
  }, [active])

  const drawn: number[] = []
  if (active) {
    const from = Math.max(0, rowAt(view.top) - OVERSCAN)
    const to = Math.min(rows.length, rowAt(view.top + view.height + 100) + OVERSCAN)
    // The row with the keyboard focus stays, so Tab goes on from it wherever the list is scrolled.
    const focused = kept === null ? -1 : rows.findIndex(({ id }) => id === kept)
    if (focused >= 0 && focused < from) drawn.push(focused)
    for (let i = from; i < to; i++) drawn.push(i)
    if (focused >= to) drawn.push(focused)
  }
  return { ref, offsets, drawn, onScroll: measure, setKept }
}

const SearchResults = ({ rows, focusId, onFocus }: { rows: readonly GraphNode[]; focusId: string | null; onFocus: (id: string) => void }): React.ReactElement => {
  const windowed = rows.length > WINDOWED_FROM
  const { ref, offsets, drawn, onScroll, setKept } = useRowWindow(rows, windowed)
  const row = (node: GraphNode): React.ReactElement => (
    <button type="button" key={node.id} className={`graphview-search-result${node.id === focusId ? ' active' : ''}`} aria-pressed={node.id === focusId}
      onClick={() => onFocus(node.id)} onFocus={() => setKept(node.id)} onBlur={() => setKept(null)} title={node.path ?? node.label}>
      <span>{node.label}</span>
      {showsPath(node) ? <small>{node.path}</small> : null}
    </button>
  )
  const space = (from: number, to: number): React.ReactElement | null =>
    from < to ? <div key={`space:${from}`} aria-hidden="true" style={{ height: offsets[to] - offsets[from] }} /> : null
  return (
    <div ref={ref} className="graphview-search-results" aria-label={uiText('graph.find.results')} onScroll={windowed ? onScroll : undefined}>
      {windowed ? drawn.flatMap((i, at) => [space(at ? drawn[at - 1] + 1 : 0, i), row(rows[i])]) : rows.map(row)}
      {windowed ? space((drawn.at(-1) ?? -1) + 1, rows.length) : null}
      {!rows.length ? <p className="graphview-hint">{uiText('graph.find.none')}</p> : null}
    </div>
  )
}

export function GraphSearch(): React.ReactElement {
  const entries = useIndexEntries()
  const { documents, sources, error } = useNoteDocuments()
  const { config } = useGraphPresets(GLOBAL_KEYS)
  const { search, focusId, focusRun } = useGraphSurface('main_workspace')
  const data = useGraphProjection(entries, config.filters, documents, config.plugins, config.colorGroups, config.sourceColors, sources)
  const query = React.useDeferredValue(search)
  const matches = React.useMemo(() => query.trim() ? findMatches(data, query) : [...data.nodes].sort((a, b) => a.label.localeCompare(b.label)).map((node) => node.id), [data, query])
  const rows = React.useMemo(() => {
    const { index } = edgeEnds(data)
    return matches.map((id) => data.nodes[index.get(id)!])
  }, [data, matches])
  const index = focusId ? matches.indexOf(focusId) : -1
  const focus = (id: string): void => patchGraphSurface('main_workspace', { focusId: id, focusRun: focusRun + 1 })
  return <div className="graphview-panel graphview-search-panel">
    <GraphSearchInput find={{
      value: search, count: matches.length, index,
      onChange: (value) => patchGraphSurface('main_workspace', { search: value, focusId: null }),
      onStep: (delta) => {
        if (matches.length) focus(matches[index < 0 ? (delta > 0 ? 0 : matches.length - 1) : (index + delta + matches.length) % matches.length])
      }
    }} />
    {error ? <p role="alert" className="graphview-hint graphview-alert">{uiText('graph.plugins.failed')} {error}</p> : null}
    <SearchResults rows={rows} focusId={focusId} onFocus={focus} />
  </div>
}
