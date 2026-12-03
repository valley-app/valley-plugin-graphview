import { React, api } from './runtime'
import type { ReactElement } from 'react'
import type { FilterRule, FilterState } from './types'
import { QUERY_PLACEHOLDER, filterCounts } from './filters'
import { formatCount, uiText } from './localization'
import { GraphIcon, GripVertical, Minus, Plus, Realm, X } from './icons'
import { useIndexEntries } from './useGraph'

const newRuleId = (prefix: string): string => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/**
 * The main row is always on top and says what the graph starts from: the whole
 * realm, or fewer files once a query is typed. Every row below carries a sign
 * that a click switches: + adds its matches, − takes them away. When rows
 * collide the higher one wins, so they reorder by their grip. The numbers say
 * how many files the main row holds and each row changes.
 */
export const QueryRules = ({
  base,
  rules,
  showAttachments,
  onChange
}: {
  base: string
  rules: FilterRule[]
  showAttachments: boolean
  onChange: (filters: Partial<Pick<FilterState, 'base' | 'rules'>>) => void
}): ReactElement => {
  const entries = useIndexEntries()
  const counts = React.useMemo(() => filterCounts(entries, { base, rules }, showAttachments), [entries, base, rules, showAttachments])
  const [focusId, setFocusId] = React.useState<string | null>(null)
  const [baseFocused, setBaseFocused] = React.useState(false)
  const wholeRealm = !base.trim()

  const patch = (id: string, change: Partial<FilterRule>): void => onChange({ rules: rules.map((rule) => (rule.id === id ? { ...rule, ...change } : rule)) })
  const { useReorderDrag } = api.ui.settings
  const reorder = useReorderDrag({
    items: rules,
    getId: (rule) => rule.id,
    getLabel: (rule) => rule.query.trim() || uiText('graph.filter.label'),
    onReorder: (next) => onChange({ rules: next }),
    indicatorOnly: true
  })
  // Nothing can be added to the whole realm, so its rows start by taking away.
  const add = (): void => {
    const id = newRuleId('f')
    setFocusId(id)
    onChange({ rules: [...rules, { id, query: '', exclude: wholeRealm }] })
  }

  return (
    <>
      <div className="search-field graphview-base" data-empty={!base && !baseFocused ? 'true' : undefined} title={uiText('graph.base.hint')}>
        {wholeRealm ? <Realm className="search-field-icon" /> : <GraphIcon className="search-field-icon" />}
        <input
          className="search-field-input"
          spellCheck={false}
          aria-label={uiText('graph.base.label')}
          placeholder={baseFocused ? QUERY_PLACEHOLDER : uiText('graph.wholeRealm')}
          value={base}
          onFocus={() => setBaseFocused(true)}
          onBlur={() => setBaseFocused(false)}
          onChange={(e) => onChange({ base: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onChange({ base: '' })
          }}
        />
        <span className="graphview-count" title={uiText('graph.count.files', { p0: formatCount(counts.base) })}>{formatCount(counts.base)}</span>
        {base ? (
          <button type="button" className="search-field-action" aria-label={uiText('graph.base.clear')} title={uiText('graph.base.clear')} onClick={() => onChange({ base: '' })}>
            <X />
          </button>
        ) : null}
      </div>
      {rules.map((rule) => {
        const sign = uiText(rule.exclude ? 'graph.filter.excluded' : 'graph.filter.included')
        const count = counts.changed[rule.id]
        const handleProps = reorder.getHandleProps(rule)
        return (
          <div className="graphview-group graphview-sortable" key={rule.id} {...reorder.getItemProps(rule)}>
            <button
              {...handleProps}
              className={`${handleProps.className ?? ''} graphview-group-handle`}
              title={uiText('graph.filter.reorder')}
              aria-label={handleProps['aria-label'] ?? uiText('graph.groups.reorderLabel', { p0: rule.query.trim() || uiText('graph.filter.label') })}
            >
              <GripVertical />
            </button>
            <div className="graphview-query">
              <div className="search-field graphview-filter" data-exclude={rule.exclude ? 'true' : undefined}>
                <button type="button" className="graphview-sign" aria-label={sign} title={sign} onClick={() => patch(rule.id, { exclude: !rule.exclude })}>
                  {rule.exclude ? <Minus /> : <Plus />}
                </button>
                <input
                  className="search-field-input"
                  spellCheck={false}
                  autoFocus={rule.id === focusId}
                  aria-label={uiText('graph.filter.label')}
                  placeholder={QUERY_PLACEHOLDER}
                  value={rule.query}
                  onChange={(e) => patch(rule.id, { query: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') patch(rule.id, { query: '' })
                  }}
                />
                {count !== undefined ? (
                  <span className="graphview-count" title={uiText(rule.exclude ? 'graph.count.removed' : 'graph.count.added', { p0: formatCount(count) })}>
                    {rule.exclude ? '−' : '+'}{formatCount(count)}
                  </span>
                ) : null}
                <button type="button" className="search-field-action" aria-label={uiText('graph.filter.remove')} title={uiText('graph.filter.remove')} onClick={() => onChange({ rules: rules.filter((entry) => entry.id !== rule.id) })}>
                  <X />
                </button>
              </div>
            </div>
          </div>
        )
      })}
      {reorder.liveRegion}
      <button type="button" className="graphview-btn-accent" onClick={add}>
        {uiText('graph.filter.add')}
      </button>
    </>
  )
}
