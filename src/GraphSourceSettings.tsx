import { React, api } from './runtime'
import type { ReactElement } from 'react'
import type { GraphSourcePlugin } from './types'
import { graphPluginSources } from './graphModel'
import { uiText } from './localization'
import { useGraphPresets } from './presets'
import { GLOBAL_KEYS } from './settings'
import { useNoteDocuments } from './useGraph'

export function GraphSourceSettings(): ReactElement {
  const { sources, error } = useNoteDocuments()
  const { Section, PluginCard } = api.ui.settings
  const { config, apply } = useGraphPresets(GLOBAL_KEYS)
  const [plugins, setPlugins] = React.useState<GraphSourcePlugin[]>([])
  const [metadataError, setMetadataError] = React.useState<string | null>(null)
  React.useEffect(() => {
    let active = true
    void api.backend.call<GraphSourcePlugin[]>('sourcePlugins').then(result => {
      if (active) { setPlugins(result); setMetadataError(null) }
    }).catch(reason => {
      if (active) setMetadataError(String(reason))
    })
    return () => { active = false }
  }, [sources])
  const failure = error || metadataError
  return <Section>
    <div className="graphview-source-intro"><p>{uiText('graph.plugins.description')}</p></div>
    <div className="graphview-source-list">
      {graphPluginSources(sources).map(source => {
        const plugin = plugins.find(entry => entry.id === source.pluginId)
        const name = plugin?.name ?? source.label
        return <PluginCard key={source.pluginId} name={name}
          version={plugin?.version ?? '—'} versionLabel={uiText('graph.plugins.version')}
          author={plugin?.author.join(', ')} authorLabel={uiText('graph.plugins.author')}
          description={[
            uiText('graph.plugins.nodes', { p0: plugin?.nodeTypes.join(', ') || source.label }),
            uiText(plugin?.linksSourceFiles ? 'graph.plugins.linksWithFiles' : 'graph.plugins.links')
          ].join(' ')}
          enabled={config.plugins[source.pluginId] !== false} toggleLabel={name}
          onChange={enabled => apply({ ...config, plugins: { ...config.plugins, [source.pluginId]: enabled } })}
          onConfigure={() => api.workspace.openSettings(`plugin:${source.pluginId}`)}
          configureLabel={uiText('graph.plugins.configure', { p0: name })} />
      })}
    </div>
    {!sources.length && !failure ? <p className="settings-toggle-desc">{uiText('graph.plugins.empty')}</p> : null}
    {failure ? <p role="alert" className="settings-toggle-desc">{uiText('graph.plugins.failed')} {failure}</p> : null}
  </Section>
}
