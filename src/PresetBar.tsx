import { React, api } from './runtime'
import type { ReactNode } from 'react'
import type { UiMenuItem } from '@valley/plugin-sdk'
import { ChevronDown, GraphIcon } from './icons'
import { uiText } from './localization'

export interface GraphChoices {
  active: string
  /** The Graphs list of the left sidebar, in its order. */
  graphs: string[]
  /** Local graphs that list does not hold. */
  localOnly: string[]
  select: (name: string) => void
}

/**
 * The local graph's first row: the name opens a menu that switches graphs. It
 * offers the Graphs list of the left sidebar, in the same order.
 * Naming, duplicating and deleting live in the left sidebar's Graphs list.
 *
 * Switching graphs re-draws the same view; it opens nothing, so it is not a
 * stop on the workspace back/forward trail.
 */
export const GraphNameBar = ({ choices, actions }: { choices: GraphChoices; actions?: ReactNode }): ReturnType<typeof React.createElement> => {
  const nameRef = React.useRef<HTMLButtonElement | null>(null)
  const name = choices.active || uiText('graph.default')

  const openMenu = async (): Promise<void> => {
    const anchor = nameRef.current
    if (!anchor) return
    // Radio ids carry a prefix: the host menu only selects truthy ids, and the
    // Default graph's name is ''.
    const radio = (name: string): UiMenuItem => ({ id: `graph:${name}`, type: 'radio', label: name || uiText('graph.default'), checked: name === choices.active })
    const items: UiMenuItem[] = [
      radio(''),
      ...choices.graphs.map(radio),
      ...(choices.localOnly.length ? [{ type: 'separator' as const }, ...choices.localOnly.map(radio)] : [])
    ]
    const picked = await api.ui.openMenu(items, { anchor, gap: 4 })
    if (picked?.startsWith('graph:')) choices.select(picked.slice(6))
  }

  return (
    <div className="search-field-row graphview-namebar">
      <div className="graphview-name-cell">
        <button
          ref={nameRef}
          type="button"
          className="search-field graphview-name-field"
          data-default={choices.active ? undefined : 'true'}
          aria-haspopup="menu"
          aria-label={uiText('graph.saved', { p0: name })}
          title={uiText('auto.1913d1bc43fa')}
          onClick={() => void openMenu()}
        >
          <GraphIcon className="search-field-icon" />
          <span className="graphview-name-text">{name}</span>
          <ChevronDown className="search-field-icon" />
        </button>
      </div>
      {actions}
    </div>
  )
}
