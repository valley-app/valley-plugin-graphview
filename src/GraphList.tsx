import { React, api } from './runtime'
import type { MouseEvent as ReactMouseEvent, ReactElement } from 'react'
import type { UiMenuItem } from '@valley/plugin-sdk'
import type { GraphPresets } from './presets'
import type { GraphConfig } from './types'
import { CopyPlus, GraphIcon, MoreHorizontal, Pencil, Plus, Realm, Trash } from './icons'
import { shownFiles } from './filters'
import { useIndexEntries } from './useGraph'
import { uiText } from './localization'

const formatCount = (value: number): string => new Intl.NumberFormat(api.ui.language()).format(value)

/** The row whose name is being typed: a graph's name, or the new graph at the end of the list. */
type Editing = { kind: 'rename'; name: string } | { kind: 'new' } | null

/** A name typed in its row. Enter and leaving the field keep it, Escape drops it; a name that cannot be used stays with its reason. */
const NameField = ({ value, problem, commit, cancel }: {
  value: string
  problem: (name: string) => string
  commit: (name: string) => void
  cancel: () => void
}): ReactElement => {
  const [draft, setDraft] = React.useState(value)
  const [error, setError] = React.useState('')
  const closed = React.useRef(false)
  const close = (action: () => void): void => {
    if (closed.current) return
    closed.current = true
    action()
  }
  return (
    <>
      <input
        className="graphview-graph-input"
        autoFocus
        spellCheck={false}
        value={draft}
        placeholder={uiText('graph.name')}
        aria-label={uiText('graph.name')}
        aria-invalid={Boolean(error)}
        title={error || undefined}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => { setDraft(event.target.value); setError('') }}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.key === 'Escape') close(cancel)
          if (event.key !== 'Enter') return
          const reason = problem(draft)
          if (reason) setError(reason)
          else close(() => commit(draft.trim()))
        }}
        onBlur={() => close(() => { if (problem(draft)) cancel(); else commit(draft.trim()) })}
      />
      {error ? <span role="alert" className="graphview-graph-error">{error}</span> : null}
    </>
  )
}

/**
 * Every saved graph as a row: a click opens it in the workspace, a double-click
 * (or F2) names it in place, ⋯ or a right-click offers its actions, and dragging
 * (or ⌥ with the arrows) reorders it. The Default graph always exists and stays
 * first, so it can only be opened and duplicated.
 */
export const GraphList = ({ presets }: { presets: GraphPresets }): ReactElement => {
  const entries = useIndexEntries()
  const [editing, setEditing] = React.useState<Editing>(null)
  const counts = React.useMemo(() => {
    const count = (config: GraphConfig): number => shownFiles(entries, config.filters, config.filters.showAttachments)
    return new Map<string, number>([['', count(presets.defaultConfig)], ...presets.saved.map((graph): [string, number] => [graph.name, count(graph)])])
  }, [entries, presets.defaultConfig, presets.saved])

  const open = (name: string): void => {
    presets.select(name)
    api.workspace.openMainTab()
  }
  const duplicate = (name: string): void => {
    const copy = presets.duplicate(name)
    if (copy) setEditing({ kind: 'rename', name: copy })
  }
  const remove = async (name: string): Promise<void> => {
    const result = await api.ui.confirm({
      title: uiText('graph.delete.title'),
      message: uiText('graph.delete.message', { p0: name }),
      actions: [
        { label: uiText('auto.77dfd2135f4d'), value: 'cancel', variant: 'ghost' },
        { label: uiText('auto.f6fdbe48dc54'), value: 'delete', variant: 'danger' }
      ]
    })
    if (result === 'delete') presets.remove(name)
  }

  const openMenu = (event: ReactMouseEvent<HTMLElement>, name: string): void => {
    event.preventDefault()
    event.stopPropagation()
    const items: UiMenuItem[] = [
      { id: 'open', label: uiText('graph.open'), icon: <GraphIcon />, onSelect: () => open(name) },
      ...(name ? [{ id: 'rename', label: uiText('graph.rename'), icon: <Pencil />, onSelect: () => setEditing({ kind: 'rename' as const, name }) }] : []),
      { id: 'duplicate', label: uiText('graph.duplicate'), icon: <CopyPlus />, onSelect: () => duplicate(name) },
      ...(name ? [
        { type: 'separator' as const },
        { id: 'delete', label: uiText('auto.f6fdbe48dc54'), icon: <Trash />, danger: true, onSelect: () => void remove(name) }
      ] : [])
    ]
    void api.ui.openMenu(items, event.type === 'contextmenu' ? { x: event.clientX, y: event.clientY } : { anchor: event.currentTarget, gap: 4 })
  }

  const { useReorderDrag } = api.ui.settings
  const names = React.useMemo(() => [...new Set(presets.saved.map((graph) => graph.name).filter(Boolean))], [presets.saved])
  const reorder = useReorderDrag<string>({
    items: names,
    getId: (name) => name,
    onReorder: (next) => presets.reorder(next),
    isDisabled: (name) => editing?.kind === 'rename' && editing.name === name,
    indicatorOnly: true
  })

  const row = (name: string, config: GraphConfig): ReactElement => {
    const label = name || uiText('graph.default')
    const active = name === presets.active
    const Icon = config.filters.base.trim() ? GraphIcon : Realm
    const renaming = editing?.kind === 'rename' && editing.name === name && name !== ''
    // The row is its own grip. The keyboard moves it with ⌥ and the arrows, from the name button.
    const { ref: grip, onKeyDown: moveByKey, 'aria-label': _label, 'aria-describedby': describedBy, 'aria-keyshortcuts': _shortcuts, ...drag } =
      name ? reorder.getRowProps(name) : ({} as Partial<ReturnType<typeof reorder.getRowProps>>)
    return (
      <li {...drag} key={name ? `graph:${name}` : 'default'} className={`graphview-graph${name ? ' graphview-sortable' : ''}${active ? ' active' : ''}`} onContextMenu={(event) => { if (!renaming) openMenu(event, name) }}>
        {renaming ? (
          <div className="graphview-graph-name">
            <Icon />
            <NameField
              value={name}
              problem={(next) => presets.nameError(next, name)}
              commit={(next) => { setEditing(null); presets.rename(name, next) }}
              cancel={() => setEditing(null)}
            />
          </div>
        ) : (
          <>
            <button
              ref={grip}
              type="button"
              className="graphview-graph-name"
              aria-describedby={describedBy}
              aria-keyshortcuts={name ? 'F2 Alt+ArrowUp Alt+ArrowDown' : undefined}
              aria-current={active ? 'true' : undefined}
              onClick={() => open(name)}
              onDoubleClick={() => { if (name) setEditing({ kind: 'rename', name }) }}
              onKeyDown={(event) => {
                if (event.key === 'F2' && name) { event.preventDefault(); setEditing({ kind: 'rename', name }) }
                else if (event.altKey) moveByKey?.(event)
              }}
            >
              <Icon />
              <span className="graphview-graph-label">{label}</span>
            </button>
            <span className="graphview-count" title={uiText('graph.count.shown', { p0: formatCount(counts.get(name) ?? 0) })}>{formatCount(counts.get(name) ?? 0)}</span>
            <button type="button" className="graphview-graph-more" aria-haspopup="menu" aria-label={uiText('graph.more', { p0: label })} title={uiText('graph.more', { p0: label })} onClick={(event) => openMenu(event, name)}>
              <MoreHorizontal />
            </button>
          </>
        )}
      </li>
    )
  }

  return (
    <div className="graphview-graphs">
      <div className="graphview-section-head">
        <div className="graphview-section-label">{uiText('graph.list')}</div>
        <button type="button" className="panel-tool-btn graphview-new" aria-label={uiText('graph.new')} title={uiText('graph.new')} onClick={() => setEditing({ kind: 'new' })}>
          <Plus />
        </button>
      </div>
      <ul className="graphview-graph-list" aria-label={uiText('auto.1913d1bc43fa')}>
        {row('', presets.defaultConfig)}
        {presets.saved.map((graph) => row(graph.name, graph))}
        {editing?.kind === 'new' ? (
          <li className="graphview-graph">
            <div className="graphview-graph-name">
              <Realm />
              <NameField
                value=""
                problem={(next) => presets.nameError(next, '')}
                commit={(next) => { setEditing(null); presets.create(next) }}
                cancel={() => setEditing(null)}
              />
            </div>
          </li>
        ) : null}
      </ul>
      {reorder.liveRegion}
    </div>
  )
}
