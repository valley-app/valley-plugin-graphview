import { React, api } from './runtime'
import type { ReactNode } from 'react'
import type { UiMenuItem } from '@valley/plugin-sdk'
import type { GraphPresets } from './presets'
import { ChevronDown, GraphIcon } from './icons'
import { uiText } from './localization'

/**
 * The local graph's first row: the name opens a menu that switches graphs.
 * Naming, duplicating and deleting live in the left sidebar's Graphs list.
 *
 * Switching graphs re-draws the same view; it opens nothing, so it is not a
 * stop on the workspace back/forward trail.
 */
export const GraphNameBar = ({ presets, actions }: { presets: GraphPresets; actions?: ReactNode }): ReturnType<typeof React.createElement> => {
  const nameRef = React.useRef<HTMLButtonElement | null>(null)
  const name = presets.active || uiText('graph.default')

  const openMenu = async (): Promise<void> => {
    const anchor = nameRef.current
    if (!anchor) return
    // Radio ids carry a prefix: the host menu only selects truthy ids, and the
    // Default graph's name is ''.
    const items: UiMenuItem[] = [
      { id: 'graph:', type: 'radio', label: uiText('graph.default'), checked: !presets.active },
      ...presets.saved.map((graph) => ({ id: `graph:${graph.name}`, type: 'radio' as const, label: graph.name, checked: graph.name === presets.active }))
    ]
    const picked = await api.ui.openMenu(items, { anchor, gap: 4 })
    if (picked?.startsWith('graph:')) presets.select(picked.slice(6))
  }

  return (
    <div className="search-field-row graphview-namebar">
      <div className="graphview-name-cell">
        <button
          ref={nameRef}
          type="button"
          className="search-field graphview-name-field"
          data-default={presets.active ? undefined : 'true'}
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
