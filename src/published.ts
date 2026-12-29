import { isLifecycleRefusal } from './lifecycle'
import { api } from './runtime'

/** Sends one value `config.json` declares in `ui.published`, each time it changed; what Valley refused is sent again with the next change. */
export function publisher(key: string, surfaceId?: string): (value: unknown) => void {
  const { published } = api
  let sent = ''
  return (value) => {
    const text = JSON.stringify(value)
    if (sent === text) return
    sent = text
    const failed = (reason: unknown): void => {
      if (sent === text) sent = ''
      if (!isLifecycleRefusal(typeof reason === 'string' ? { message: reason } : reason)) console.warn(`[graph] "${key}" could not be published`, reason)
    }
    void (surfaceId === undefined ? published.set(key, value) : published.set(key, value, surfaceId))
      .then((result) => { if (!result.ok) failed(result.reason) }, failed)
  }
}
