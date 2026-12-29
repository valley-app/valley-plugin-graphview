import { parseNoteDocumentId } from '@valley/plugin-sdk'
import type { SlotId } from '@valley/plugin-sdk/types'
import { GLOBAL_KEYS, LOCAL_KEYS, type PresetKeys } from './settings'
import { refuse } from './edits'
import { uiText } from './localization'
import type { GraphIndex } from './indexOwner'

export const keysFor = (surface: SlotId): PresetKeys => surface === 'right_sidebar' ? LOCAL_KEYS : GLOBAL_KEYS

/** Tags and links to notes that do not exist yet are nodes without a file. */
const TAG = 'tag:', UNRESOLVED = '??:'

/** The node a graph is to be centred on: a file, a tag, a missing note or a plugin's document that is there, or none. */
export async function validateCenter(value: unknown, index: GraphIndex): Promise<string | null> {
  index.assertCurrent()
  if (value === undefined || value === null || value === '') return null
  if (typeof value === 'string') {
    const ref = parseNoteDocumentId(value)
    if (ref) {
      if (!(await index.api.documents.read(ref))) throw refuse('GRAPH_NODE_UNAVAILABLE', uiText('surface.unavailable'))
      index.assertCurrent()
      return value
    }
  }
  await index.ready()
  index.assertCurrent()
  if (typeof value !== 'string' || (!value.startsWith(TAG) && !value.startsWith(UNRESOLVED) && !index.entry(value))) throw refuse('GRAPH_NODE_UNAVAILABLE', uiText('surface.unavailable'))
  return value
}

/** What a centred node is called: the title of its file or document, the tag, or the missing note's name. */
export function centerTitle(id: string, index: GraphIndex): string {
  if (id.startsWith(TAG)) return `#${id.slice(TAG.length)}`
  if (id.startsWith(UNRESOLVED)) return id.slice(UNRESOLVED.length)
  return index.entry(id)?.title || index.getDocuments().documents.find((document) => document.id === id)?.title || id
}
