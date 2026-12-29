import { commandOutput } from './commandContracts'
import { expect, it, vi } from 'vitest'
import type { PluginBackendApi, PluginBackendOperationContext } from '@valley/plugin-sdk'
import { register, sourcesCommand } from '../src/backend'

it('describes only registered graph data, deduplicating local and qualified datasets', async () => {
  const handle = vi.fn<PluginBackendApi['rpc']['handle']>(() => () => {}), handleOperation = vi.fn<PluginBackendApi['rpc']['handleOperation']>(() => () => {})
  const api = {
    rpc: { handle, handleOperation },
    plugins: { list: async () => [
      {
        id: 'fieldwork', name: 'Fieldwork', version: '1.0.0', enabled: true,
        description: 'General plugin description',
        datasets: [{ id: 'observations', title: 'Observations' }],
        noteDocuments: [
          { dataset: 'observations', sourcePathColumn: 'path' },
          { dataset: 'fieldwork.observations' },
          { dataset: 'archive', label: 'Archive notes' }
        ]
      },
      { id: 'fallback', name: 'Fallback', version: '1.0.0', enabled: true, noteDocuments: [{ dataset: 'notes' }] },
      { id: 'disabled', enabled: false, noteDocuments: [{ dataset: 'notes' }] },
      { id: 'failed', enabled: true, error: 'Unavailable', noteDocuments: [{ dataset: 'notes' }] },
      { id: 'unregistered', enabled: true }
    ] }
  } as unknown as PluginBackendApi
  const dispose = register(api)
  // Valley calls the declared command through its export; registered as an operation as well, it would be answered twice.
  expect(handleOperation.mock.calls.map(([id]) => id)).not.toContain('sourcesCommand')
  expect(handle.mock.calls.map(([id]) => id)).toEqual(['sourcePlugins'])
  const expected = [
    { id: 'fieldwork', name: 'Fieldwork', version: '1.0.0', author: [], nodeTypes: ['Observations', 'Archive notes'], linksSourceFiles: true },
    { id: 'fallback', name: 'Fallback', version: '1.0.0', author: [], nodeTypes: ['Fallback'], linksSourceFiles: false }
  ]
  expect(await handle.mock.calls[0][1]({})).toEqual(expected)
  const answer = await sourcesCommand({}, { api } as unknown as PluginBackendOperationContext)
  commandOutput('sources', answer)
  expect(answer).toEqual(expected)
  // The command reads as its caller may, not as the plugin does.
  expect(await sourcesCommand({}, { api: { plugins: { list: async () => [] } } } as unknown as PluginBackendOperationContext)).toEqual([])
  dispose()
})
