import type { PresetStore, StoreState } from './presets'

/** A refusal raised before a command's first effect: the bus settles it as not-applied, never as an unknown outcome. */
export const refuse = (code: string, message: string): Error => Object.assign(new Error(message), { code, outcome: 'not-applied' as const })
const notApplied = (cause: unknown): unknown => (cause as { outcome?: unknown })?.outcome === 'not-applied' ? cause : Object.assign(refuse('GRAPH_UNAVAILABLE', cause instanceof Error ? cause.message : String(cause)), { cause })
/** Runs the checks that precede a command's first effect, so any failure in them is a known no-effect refusal. */
export function beforeEffect<T>(check: () => T): T {
  try {
    const result = check()
    return (result instanceof Promise ? result.catch((cause: unknown) => { throw notApplied(cause) }) : result) as T
  } catch (cause) { throw notApplied(cause) }
}
/**
 * Rolls the store (and any view change via `rollback`) back to `prior` after an
 * edit failed past its first effect, and returns the error to throw. The outcome
 * stays unknown, because some settings writes may already have landed; the
 * error says whether the rollback itself landed, so a double failure is diagnosable.
 */
export async function abandonGraphEdit(store: PresetStore, prior: StoreState, cause: unknown, rollback: () => void = () => {}): Promise<Error> {
  const message = cause instanceof Error ? cause.message : String(cause)
  let restored = false
  let rollbackError: unknown
  try { await store.restore(prior); restored = true } catch (error) { rollbackError = error } finally { rollback() }
  if (restored) return Object.assign(new Error(message), { cause, outcome: 'unknown' as const, rollback: 'restored' as const })
  const rollbackMessage = rollbackError instanceof Error ? rollbackError.message : String(rollbackError)
  return Object.assign(new Error(`${message} Restoring the previous graph settings also failed: ${rollbackMessage}`), { cause, outcome: 'unknown' as const, rollback: 'failed' as const, rollbackError })
}
/**
 * Applies a graph edit and commits it. A failed commit rolls the store (and any
 * view change via `rollback`) back to `prior` and reports the outcome as unknown.
 */
export async function commitGraphEdit(store: PresetStore, prior: StoreState, effect: () => void, rollback: () => void = () => {}): Promise<void> {
  try {
    effect()
    await store.commit()
  } catch (cause) {
    throw await abandonGraphEdit(store, prior, cause, rollback)
  }
}
