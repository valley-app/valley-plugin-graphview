import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createMockValleyApi, type MockValleyApi } from './harness'
import { register } from '../src/index'
import { publisher } from '../src/published'
import { initRuntime } from '../src/runtime'
import { useNoteDocuments } from '../src/useGraph'

type Answer = Awaited<ReturnType<MockValleyApi['api']['published']['set']>>
const text = 'Plugin session is preparing its lifecycle change'
const refusal = () => Object.assign(new Error('refused'), { code: 'PLUGIN_LIFECYCLE_CHANGE' })
const settle = () => new Promise((resolve) => setTimeout(resolve))
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('a published value that Valley refuses', () => {
  const set = vi.fn<(...args: unknown[]) => Promise<Answer>>()
  let warn: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    const mock = createMockValleyApi()
    vi.spyOn(mock.api.published, 'set').mockImplementation(set as typeof mock.api.published.set)
    initRuntime(mock.api)
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => { set.mockReset() })

  it.each<[string, () => Promise<Answer>]>([
    ['an error with the code', () => Promise.reject(refusal())],
    ['an error with only the message', () => Promise.reject(new Error(text))],
    ['an answer with the message', () => Promise.resolve({ ok: false, reason: text })],
    ['a session that has ended', () => Promise.reject(new Error('Plugin session is no longer active'))],
    ['a page that is closing', () => Promise.resolve({ ok: false, reason: 'view: no such surface of valley.graph-view' })],
    ['a closed connection', () => Promise.reject(new Error('Plugin UI channel is closed'))],
    ['a connection that closes', () => Promise.reject(new Error('Plugin UI channel closed'))]
  ])('is not warned of while Graph is being switched off, and is sent again: %s', async (_, refuse) => {
    set.mockImplementationOnce(refuse).mockResolvedValue({ ok: true } as Answer)
    const send = publisher('details')
    for (let round = 0; round < 3; round++) { send({ nodes: 1 }); await settle() }
    expect(warn).not.toHaveBeenCalled()
    expect(set.mock.calls).toEqual([['details', { nodes: 1 }], ['details', { nodes: 1 }]])
  })

  it('is warned of for every other reason', async () => {
    set.mockResolvedValueOnce({ ok: false, reason: 'details: not the declared shape' })
    publisher('details')({ nodes: 1 })
    await settle()
    expect(warn.mock.calls).toEqual([['[graph] "details" could not be published', 'details: not the declared shape']])
  })
})

describe('switching Graph off, reloading it or putting it to sleep', () => {
  it('shows no error for documents Valley no longer hands out', async () => {
    const mock = createMockValleyApi()
    const sources = vi.spyOn(mock.api.documents, 'sources').mockRejectedValueOnce(refusal())
    const dispose = register(mock.api)
    const view = renderHook(useNoteDocuments)
    await waitFor(() => expect(sources).toHaveBeenCalled())
    await act(settle)
    expect(view.result.current.error).toBe('')
    view.unmount()
    await dispose()
  })

  it('still shows what really failed', async () => {
    const mock = createMockValleyApi()
    vi.spyOn(mock.api.documents, 'sources').mockRejectedValueOnce(new Error('The source is broken'))
    const dispose = register(mock.api)
    const view = renderHook(useNoteDocuments)
    await waitFor(() => expect(view.result.current.error).toBe('The source is broken'))
    view.unmount()
    await dispose()
  })

  it('ends ten times in a row without an error or a warning, also when Valley already refuses the index', async () => {
    const told = [vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')].map((spy) => spy.mockImplementation(() => {}))
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      for (let round = 0; round < 10; round++) {
        const mock = createMockValleyApi({ indexEntries: [{ relPath: 'Fern.md', title: 'Fern', kind: 'note', mtimeMs: 0, frontmatter: {} }] })
        const observe = mock.api.index.observe
        vi.spyOn(mock.api.index, 'observe').mockImplementation(async (scope, listener) => {
          const owner = await observe(scope, listener)
          return { read: (request) => owner.read(request), dispose: async () => { await owner.dispose(); if (round % 2) throw refusal() } }
        })
        const dispose = register(mock.api)
        const view = renderHook(useNoteDocuments)
        // Every second round ends before the first page of the index was read.
        if (round % 4 < 2) await act(settle)
        view.unmount()
        await expect(dispose()).resolves.toBeUndefined()
      }
      await settle()
    } finally { process.off('unhandledRejection', unhandled) }
    expect(unhandled).not.toHaveBeenCalled()
    for (const spy of told) expect(spy).not.toHaveBeenCalled()
  })
})
