import { React, api } from './runtime'
import type { ReactElement, ReactNode } from 'react'
import type { ColorGroup, FilterState, GraphConfig, SourceColorState } from './types'
import { QueryRules } from './QueryRules'
import { Slider, Switch } from './fields'
import { graphPluginColors, graphPluginSources } from './graphModel'
import { QUERY_PLACEHOLDER } from './filters'
import { uiText } from './localization'
import { Eye, Filter, GraphIcon, GripVertical, Groups, X } from './icons'
import { useNoteDocuments } from './useGraph'
import { nextPaletteColor, runtimePaletteSnapshot, subscribeRuntimePalette } from '@valley/plugin-sdk/palette'

export type GraphSection = 'graphs' | 'filters' | 'groups' | 'display'

export const GRAPH_SECTIONS: readonly GraphSection[] = ['graphs', 'filters', 'groups', 'display']

const SECTIONS: { id: GraphSection; icon: (p: { className?: string }) => ReactElement }[] = [
  { id: 'graphs', icon: GraphIcon },
  { id: 'filters', icon: Filter },
  { id: 'groups', icon: Groups },
  { id: 'display', icon: Eye }
]

const sectionLabel = (id: GraphSection): string =>
  id === 'graphs' ? uiText('graph.list')
    : id === 'groups' ? uiText('graph.groups')
    : id === 'filters' ? uiText('auto.96e578211aa2')
      : uiText('auto.574ff9b0c49c')

/** One icon button per section; a click on the open one asks to close it. */
export const SectionChips = ({ graphs, section, onSection }: {
  graphs: boolean
  section: GraphSection | null
  onSection: (next: GraphSection | null) => void
}): ReactElement => (
  <>
    {SECTIONS.filter(({ id }) => id !== 'graphs' || graphs).map(({ id, icon: Icon }) => {
      const label = sectionLabel(id)
      return (
        <button
          key={id}
          type="button"
          className={`graphview-chip${section === id ? ' active' : ''}`}
          aria-pressed={section === id}
          aria-label={label}
          title={label}
          onClick={() => onSection(section === id ? null : id)}
        >
          <Icon />
        </button>
      )
    })}
  </>
)

interface Props {
  config: GraphConfig
  onChange: (next: GraphConfig) => void
  /** Active section; `null` collapses the body to a bare chip row. Clicking the
   *  active chip emits `null` — a caller that must always show a section (the
   *  left sidebar, which holds nothing else) just ignores it. */
  section: GraphSection | null
  onSection: (next: GraphSection | null) => void
  /** The saved-graph list; without it the Graphs section is not offered. */
  graphs?: ReactNode
  /** Name of the graph being edited, shown beside the other sections' headings as the way back to the list. */
  graphName?: string
  hideTabs?: boolean
  /** Hide the base and exclusions (the local graph ignores them). */
  hideRules?: boolean
  /** Offer the legend switch (the surface draws the legend). */
  legend?: boolean
}

/**
 * The Filters / Color groups / Display controls, shown one section at a time
 * behind an icon-chip strip. One component for every surface, so they can never
 * drift. Pure controlled component: every change goes back out through
 * `onChange` with a full config.
 */
export const GraphControls = ({
  config,
  onChange,
  section,
  onSection,
  hideTabs,
  hideRules,
  legend,
  graphs,
  graphName
}: Props): ReactElement => {
  const { sources, error } = useNoteDocuments()
  React.useSyncExternalStore(subscribeRuntimePalette, runtimePaletteSnapshot, runtimePaletteSnapshot)
  const owners = graphPluginSources(sources)
  const colors = graphPluginColors(sources, config.sourceColors.plugins)
  const { ColorField, useReorderDrag } = api.ui.settings
  const patchFilters = (p: Partial<FilterState>): void =>
    onChange({ ...config, filters: { ...config.filters, ...p } })
  const patchSourceColors = (patch: Partial<SourceColorState>): void =>
    onChange({ ...config, sourceColors: { ...config.sourceColors, ...patch } })
  const colorField = (label: string, value: string, onColorChange: (color: string) => void): ReactElement => (
    <ColorField value={value} onChange={onColorChange} ariaLabel={uiText('graph.groups.color', { p0: label })} />
  )

  const setColorGroups = (colorGroups: ColorGroup[]): void => onChange({ ...config, colorGroups })
  const addColorGroup = (): void => {
    const base = `g${Date.now().toString(36)}`
    let id = base
    let suffix = 2
    while (config.colorGroups.some((group) => group.id === id)) id = `${base}-${suffix++}`
    setColorGroups([...config.colorGroups, {
      id,
      query: '',
      color: nextPaletteColor(config.colorGroups.map((group) => group.color))
    }])
  }
  const patchColorGroup = (id: string, patch: Partial<ColorGroup>): void =>
    setColorGroups(config.colorGroups.map((group) => group.id === id ? { ...group, ...patch } : group))
  const removeColorGroup = (id: string): void =>
    setColorGroups(config.colorGroups.filter((group) => group.id !== id))
  const groupReorder = useReorderDrag({
    items: config.colorGroups,
    getId: (group) => group.id,
    getLabel: (group) => group.query.trim() || uiText('graph.groups.untitled', { p0: config.colorGroups.indexOf(group) + 1 }),
    onReorder: setColorGroups,
    indicatorOnly: true
  })

  const open = section !== null && (section !== 'graphs' || Boolean(graphs))

  const filters = (
    <>
      {hideRules ? null : (
        <QueryRules base={config.filters.base} rules={config.filters.rules} showAttachments={config.filters.showAttachments} onChange={patchFilters} />
      )}
      <Switch
        label={uiText('auto.2ad69e7df2c9')}
        checked={config.filters.existingOnly}
        onChange={(v) => patchFilters({ existingOnly: v })}
      />
      <Switch
        label={uiText('auto.cb5dc4a4087a')}
        checked={config.filters.showOrphans}
        onChange={(v) => patchFilters({ showOrphans: v })}
        trailing={colorField(uiText('auto.cb5dc4a4087a'), config.sourceColors.orphans, (orphans) => patchSourceColors({ orphans }))}
      />
      <Switch
        label={uiText('auto.6771ade6e896')}
        checked={config.filters.showAttachments}
        onChange={(v) => patchFilters({ showAttachments: v })}
        trailing={colorField(uiText('auto.6771ade6e896'), config.sourceColors.attachments, (attachments) => patchSourceColors({ attachments }))}
      />
      <Switch
        label={uiText('auto.848eed0fbd54')}
        checked={config.filters.showTags}
        onChange={(v) => patchFilters({ showTags: v })}
        trailing={colorField(uiText('auto.848eed0fbd54'), config.sourceColors.tags, (tags) => patchSourceColors({ tags }))}
      />
      <div className="graphview-subsection-label">{uiText('graph.plugins.heading')}</div>
      {owners.map((source) => (
        <Switch
          key={source.pluginId}
          label={source.label}
          checked={config.plugins[source.pluginId] !== false}
          onChange={(enabled) => onChange({ ...config, plugins: { ...config.plugins, [source.pluginId]: enabled } })}
          trailing={colorField(source.label, colors[source.pluginId],
            (color) => patchSourceColors({ plugins: { ...config.sourceColors.plugins, [source.pluginId]: color } }))}
        />
      ))}
      {!owners.length && !error ? <p className="graphview-hint">{uiText('graph.plugins.empty')}</p> : null}
      {error ? <p role="alert" className="graphview-hint">{uiText('graph.plugins.failed')} {error}</p> : null}
    </>
  )

  const display = (
    <>
      <Switch
        label={uiText('auto.0cf604cb001b')}
        checked={config.display.showArrows}
        onChange={(v) => onChange({ ...config, display: { ...config.display, showArrows: v } })}
      />
      {legend ? (
        <Switch
          label={uiText('graph.legend')}
          checked={config.display.showLegend}
          onChange={(v) => onChange({ ...config, display: { ...config.display, showLegend: v } })}
        />
      ) : null}
      <Slider
        label={uiText('auto.ffc602e0a3d3')}
        value={config.display.textFade}
        min={0.1}
        max={2}
        step={0.1}
        onChange={(v) => onChange({ ...config, display: { ...config.display, textFade: v } })}
      />
      <Slider
        label={uiText('auto.1e61b70dda4a')}
        value={config.display.nodeSize}
        min={0.4}
        max={3}
        step={0.1}
        onChange={(v) => onChange({ ...config, display: { ...config.display, nodeSize: v } })}
      />
      <Slider
        label={uiText('auto.96d3591f60ea')}
        value={config.display.linkThickness}
        min={0.4}
        max={3}
        step={0.1}
        onChange={(v) => onChange({ ...config, display: { ...config.display, linkThickness: v } })}
      />
      {/* Forces are an appearance control too — one section, not a fourth chip. */}
      <div className="graphview-subsection-label">{uiText('auto.5eb175b94606')}</div>
      <Slider
        label={uiText('auto.a2391118c814')}
        value={config.forces.center}
        min={0}
        max={3}
        step={0.1}
        onChange={(v) => onChange({ ...config, forces: { ...config.forces, center: v } })}
      />
      <Slider
        label={uiText('auto.c3d48707d414')}
        value={config.forces.repel}
        min={0.1}
        max={3}
        step={0.1}
        onChange={(v) => onChange({ ...config, forces: { ...config.forces, repel: v } })}
      />
      <Slider
        label={uiText('auto.d0517071aa37')}
        value={config.forces.link}
        min={0.1}
        max={3}
        step={0.1}
        onChange={(v) => onChange({ ...config, forces: { ...config.forces, link: v } })}
      />
      <Slider
        label={uiText('auto.5b3968877184')}
        value={config.forces.linkDistance}
        min={20}
        max={200}
        step={5}
        onChange={(v) => onChange({ ...config, forces: { ...config.forces, linkDistance: v } })}
      />
    </>
  )

  const groups = (
    <>
      <div className="graphview-hint">{uiText('graph.groups.description')}</div>
      {config.colorGroups.map((group, index) => {
        const handleProps = groupReorder.getHandleProps(group)
        const name = group.query.trim() || uiText('graph.groups.untitled', { p0: index + 1 })
        return (
          <div className="graphview-group graphview-sortable" key={group.id} {...groupReorder.getItemProps(group)}>
            <button
              {...handleProps}
              className={`${handleProps.className ?? ''} graphview-group-handle`}
              title={uiText('graph.groups.reorder')}
              aria-label={handleProps['aria-label'] ?? uiText('graph.groups.reorderLabel', { p0: name })}
            >
              <GripVertical />
            </button>
            <div className="graphview-query">
              <div className="search-field">
                <input
                  type="text"
                  className="search-field-input"
                  placeholder={QUERY_PLACEHOLDER}
                  aria-label={uiText('graph.groups.query', { p0: index + 1 })}
                  spellCheck={false}
                  value={group.query}
                  onChange={(event) => patchColorGroup(group.id, { query: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') patchColorGroup(group.id, { query: '' })
                  }}
                />
                <button
                  type="button"
                  className="search-field-action"
                  title={uiText('graph.groups.remove', { p0: name })}
                  aria-label={uiText('graph.groups.remove', { p0: name })}
                  onClick={() => removeColorGroup(group.id)}
                >
                  <X />
                </button>
              </div>
            </div>
            <ColorField
              value={group.color}
              onChange={(color) => patchColorGroup(group.id, { color })}
              ariaLabel={uiText('graph.groups.color', { p0: name })}
            />
          </div>
        )
      })}
      {groupReorder.liveRegion}
      <button type="button" className="graphview-btn-accent" onClick={addColorGroup}>
        {uiText('graph.groups.add')}
      </button>
    </>
  )

  return (
    <div className="graphview-controls" data-open={open}>
      {hideTabs ? null : <div className="graphview-chipbar" data-open={open}>
        <SectionChips graphs={Boolean(graphs)} section={section} onSection={onSection} />
      </div>}
      {open ? (
        <div className="graphview-body">
          {section === 'graphs' ? graphs : (
            <div className="graphview-section-head">
              <div className="graphview-section-label">{sectionLabel(section)}</div>
              {graphs && graphName ? (
                <button type="button" className="graphview-current" aria-label={uiText('graph.saved', { p0: graphName })} title={uiText('graph.saved', { p0: graphName })} onClick={() => onSection('graphs')}>
                  <span className="graphview-current-name">{graphName}</span>
                </button>
              ) : null}
            </div>
          )}
          {section === 'filters' ? filters : null}
          {section === 'groups' ? groups : null}
          {section === 'display' ? display : null}
        </div>
      ) : null}
    </div>
  )
}
