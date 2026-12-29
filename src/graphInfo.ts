import type { PluginProperty } from '@valley/plugin-sdk'
import { queryMatcher } from './filters'
import { formatCount, uiText } from './localization'
import type { GraphConfig, GraphData } from './types'

/** A Properties row and a footer text longer than this is left out by Valley. */
const LABEL_LENGTH = 256, FACTS = 256

/** The Info segment: what the graph shows in numbers, and how its nodes fall to the color groups; the first group that matches counts. */
export function graphInfo(data: GraphData, config: GraphConfig, name: string): { summary: PluginProperty[]; breakdown: PluginProperty[] } {
  const groups = config.colorGroups.filter((group) => group.query.trim())
  const matchers = groups.map((group) => queryMatcher(group.query)), counts = groups.map(() => 0)
  let ungrouped = 0
  for (const node of data.nodes) {
    const group = matchers.findIndex((match) => match(node))
    if (group < 0) ungrouped++
    else counts[group]++
  }
  const field = (id: string, label: string, value: string | number): PluginProperty => ({ id, label, value, readOnly: true })
  return {
    summary: [
      field('name', uiText('graph.name'), name || uiText('graph.default')),
      field('nodes', uiText('graph.info.nodes'), data.nodes.length),
      field('links', uiText('graph.info.links'), data.edges.length),
      field('groups', uiText('graph.info.groups'), groups.length)
    ],
    breakdown: [
      ...groups.map((group, i) => field(`group:${group.id}`, group.query.trim(), counts[i])),
      field('ungrouped', uiText('graph.info.ungrouped'), ungrouped)
    ]
  }
}

/** The same rows as Valley takes them from a published value. */
export const infoFacts = ({ summary, breakdown }: ReturnType<typeof graphInfo>): PluginProperty[] =>
  [...summary, ...breakdown].slice(0, FACTS).map((field) => ({ ...field, label: field.label.slice(0, LABEL_LENGTH) }))

export const footerItems = ({ summary }: ReturnType<typeof graphInfo>): Record<string, { text: string }> =>
  Object.fromEntries(summary.map((field) => [field.id, { text: field.id === 'name' ? String(field.value) : `${field.label}: ${formatCount(Number(field.value))}` }]))
