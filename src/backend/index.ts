import { createWorkflowAdapter } from './workflow'
import type { PluginBackendApi, PluginBackendOperationContext } from '@valley/plugin-sdk'
import type { GraphSourcePlugin } from '../types'

const sources = async (owner: Pick<PluginBackendApi, 'plugins'>): Promise<GraphSourcePlugin[]> =>
  (await owner.plugins.list())
    .filter(plugin => plugin.enabled && !plugin.error && plugin.noteDocuments?.length)
    .map(({ id, name, version, author, noteDocuments = [], datasets = [] }) => ({
      id, name, version, author: author ?? [],
      nodeTypes: [...new Set(noteDocuments.map(source => {
        const datasetId = source.dataset.replace(`${id}.`, '')
        return datasets.find(dataset => dataset.id === datasetId || dataset.id === source.dataset)?.title || source.label || name
      }))],
      linksSourceFiles: noteDocuments.some(source => Boolean(source.sourcePathColumn))
    }))

/** The command `sources`, declared in `config.json`. The Workflow block of the same name answers with it too. */
export const sourcesCommand = (_input: unknown, context: Pick<PluginBackendOperationContext, 'api'>): Promise<GraphSourcePlugin[]> => sources(context.api)

export function register(api: PluginBackendApi): () => void {
  const workflow = createWorkflowAdapter(api)
  const offRpc = api.rpc.handle('sourcePlugins', () => sources(api))
  const offBlock = workflow.local('command.sourcePlugins', (_input, context) => sourcesCommand(_input, context))
  return () => { workflow.dispose(); offBlock(); offRpc() }
}
