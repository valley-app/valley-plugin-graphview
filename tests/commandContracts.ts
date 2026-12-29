import Ajv from 'ajv'
import Ajv2020 from 'ajv/dist/2020'
import config from '../config.json'

export interface DeclaredCommand {
  id: string
  sideEffect: string
  input?: { schema: Record<string, unknown>; cli?: { positional?: string[]; joined?: string; flags?: Record<string, string> } }
  outputSchema?: Record<string, unknown>
  run: { kind: string; handler?: string; route?: string }
  revisionMethod?: string
  textMethod?: string
  noRevision?: string
}

/** A schema of `config.json` with every name written out, as Valley writes it when it reads the file. */
export function written(schema: unknown): Record<string, unknown> {
  const out = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(out)
    if (!value || typeof value !== 'object') return value
    const { $ref, ...own } = value as Record<string, unknown>
    if (typeof $ref !== 'string') return Object.fromEntries(Object.entries(value).map(([key, member]) => [key, out(member)]))
    const definition = (config.definitions as Record<string, unknown>)[$ref.replace('#/definitions/', '')]
    if (!definition) throw new Error(`${$ref} names no definition`)
    return { ...out(definition) as object, ...own }
  }
  return out(schema) as Record<string, unknown>
}

export const compile = (schema: unknown) => {
  const full = written(schema)
  const Compiler = typeof full.$schema === 'string' && full.$schema.includes('draft-07') ? Ajv : Ajv2020
  return new Compiler({ strict: false, strictSchema: true, allowUnionTypes: true, ownProperties: true, validateFormats: false }).compile(full)
}

export const declaredCommands = config.ui.commands as unknown as DeclaredCommand[]
export const commandContracts = declaredCommands.filter((command) => command.run.kind !== 'route').map((command) => {
  if (!command.outputSchema) throw new Error(`Command ${command.id} must declare its result`)
  return { command, input: compile(command.input?.schema ?? { type: 'object' }), output: compile(command.outputSchema) }
})

/** Holds what a command answered to its declared result. */
export function commandOutput(id: string, value: unknown): void {
  const contract = commandContracts.find((entry) => entry.command.id === id)
  if (contract && !contract.output(value ?? null)) throw new Error(`Invalid ${id} output: ${JSON.stringify(contract.output.errors)}`)
}
