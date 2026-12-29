import { createMockValleyApi as createBaseMock, type MockValleyApi } from '@valley/plugin-testkit'
import * as graph from '../src/index'
import * as backend from '../src/backend'
import config from '../config.json'
import { commandContracts, commandOutput, declaredCommands, written } from './commandContracts'
export * from '@valley/plugin-testkit'

type MockOptions = NonNullable<Parameters<typeof createBaseMock>[0]>
type Handler = (input: unknown, context?: unknown) => unknown

export const GRAPH_ID = 'valley.graph-view'
/** What makes a mock run the declared commands as Valley does. */
const DECLARED = { id: GRAPH_ID, apiVersion: 6, ui: written(config.ui), indexState: 'scoped' } as unknown as NonNullable<MockOptions['manifest']>
const PUBLISHED = config.ui.published.map((entry) => ({ ...entry, schema: written(entry.schema) })) as unknown as MockOptions['published']

/** The exports of the interface, each command held to the result it declares. */
const checked = Object.fromEntries(Object.entries(graph).map(([name, value]) => {
  const command = declaredCommands.find(({ run }) => run.kind === 'view' && run.handler === name)
  if (!command) return [name, value]
  return [name, async (input: unknown, context: unknown) => {
    const result = await (value as unknown as Handler)(input, context)
    commandOutput(command.id, command.sideEffect === 'write' ? (result as { value: unknown }).value : result)
    return result
  }]
}))

export function createMockValleyApi(options: MockOptions = {}): MockValleyApi {
  return createBaseMock({ declaredCommandModules: { ui: checked, backend: { ...backend } }, published: PUBLISHED, ...options, manifest: { ...DECLARED, ...options.manifest } })
}

/** Calls a command's handler as Valley does, after its declared input was checked. The caller sees what the handler threw. */
export async function run(id: string, input: unknown): Promise<unknown> {
  const contract = commandContracts.find((entry) => entry.command.id === id)
  if (!contract) throw new Error(`${id} has no handler`)
  if (!contract.input(input)) throw new Error(`Invalid ${id} input: ${JSON.stringify(contract.input.errors)}`)
  return (checked[contract.command.run.handler!] as Handler)(input, { caller: 'agent', dryRun: false })
}
