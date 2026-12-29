/** Valley refused because Graph is being switched off, replaced or put to sleep. Its views go away or come back: nothing failed. */
export function isLifecycleRefusal(error: unknown): boolean {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown }
  return code === 'PLUGIN_LIFECYCLE_CHANGE'
    || typeof message === 'string' && (message.includes('preparing its lifecycle change') || message === 'Plugin session is invalid or expired')
}
