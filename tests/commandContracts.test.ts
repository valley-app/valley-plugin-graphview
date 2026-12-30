import { expect, it } from 'vitest'
import config from '../config.json'
import { commandContracts, compile, declaredCommands } from './commandContracts'

const input = (id: string) => commandContracts.find(({ command }) => command.id === id)!.input

it('declares a typed input and output for every command that answers', () => {
  expect(declaredCommands.map(({ id, run }) => [id, run.kind])).toEqual([
    ['open', 'route'], ['open-local', 'route'], ['search', 'view'], ['focus', 'view'], ['inspect', 'view'],
    ['preset-save', 'view'], ['preset-select', 'view'], ['preset-rename', 'view'], ['preset-delete', 'view'],
    ['pin', 'view'], ['properties-edit', 'view'], ['sources', 'backend']
  ])
  for (const { command, output } of commandContracts) expect(output({ unexpected: 'not an owner result' }), command.id).toBe(false)
})

it('refuses an empty name, path or node before a command starts', () => {
  for (const [id, wrong] of [['focus', { path: ' ' }], ['focus', {}], ['preset-save', { name: '' }], ['preset-rename', { name: 'Moss' }], ['preset-rename', { name: 'Moss', to: ' ' }], ['pin', {}], ['search', { query: 1 }]] as const) {
    expect(input(id)(wrong), `${id} ${JSON.stringify(wrong)}`).toBe(false)
  }
  for (const [id, right] of [['focus', { path: 'Fern.md' }], ['search', { query: '' }], ['preset-rename', { name: 'Moss', to: 'Bog' }], ['pin', { id: 'Fern.md', x: 1, y: -2 }], ['inspect', { local: true }]] as const) {
    expect(input(id)(right), `${id} ${JSON.stringify(right)}`).toBe(true)
  }
})

it('describes every command in at most 120 characters, because a question shows no more of it', () => {
  for (const { id, label, description } of config.ui.commands as Array<{ id: string; label: string; description?: string }>) expect((description ?? label).length, id).toBeLessThanOrEqual(120)
})

it('takes what the path bar and the plus button hand to the commands that open a page', () => {
  const accepts = (id: string, value: unknown) => compile(declaredCommands.find((command) => command.id === id)!.input!.schema)(value)
  expect(accepts('open', { newTab: true })).toBe(true)
  expect(accepts('open-local', { path: 'Moss' })).toBe(true)
  expect(config.workspaceActions).toEqual({ 'open-graph': 'open' })
})
