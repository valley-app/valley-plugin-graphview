const REFUSED = /preparing its lifecycle change|^Plugin session is (invalid or expired|no longer active)$|: no such surface of |^Plugin UI channel (is )?closed$/
/** Valley refused because Graph is being switched off, replaced or put to sleep. Its views go away or come back: nothing failed. */
export function isLifecycleRefusal(error: unknown): boolean {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown }
  return code === 'PLUGIN_LIFECYCLE_CHANGE' || typeof message === 'string' && REFUSED.test(message)
}
