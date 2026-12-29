import type { SlotId } from '@valley/plugin-sdk/types'
import { React, api } from './runtime'
import type { GraphSection } from './GraphControls'

// `followsPath` is the active file the right sidebar's own centre was chosen on: with another file active, the local graph centres on that file again.
interface GraphView { centerId: string | null; followsPath: string | null; section: GraphSection | null; animationRun: number; search: string; focusId: string | null; focusRun: number }
interface SurfaceState { views: Map<SlotId, GraphView>; listeners: Set<() => void>; held: boolean }
function state(): SurfaceState { return api.runtime.getOrCreate('surfaces', () => ({ views: new Map(), listeners: new Set(), held: false })) }
export function view(surface: SlotId): GraphView {
  let value = state().views.get(surface)
  if (!value) { value = { centerId: null, followsPath: null, section: surface === 'left_sidebar' ? 'graphs' : null, animationRun: 0, search: '', focusId: null, focusRun: 0 }; state().views.set(surface, value) }
  return value
}
export function notify(): void {
  const { held, listeners } = state()
  if (!held) listeners.forEach((listener) => listener())
}
export function subscribe(listener: () => void): () => void {
  const listeners = state().listeners
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function patchGraphSurface(surface: SlotId, patch: Partial<GraphView>): void {
  const followsPath = surface === 'right_sidebar' && patch.centerId && !('followsPath' in patch) ? { followsPath: activeFile() } : {}
  Object.assign(view(surface), patch, followsPath)
  notify()
}
/** Changes a view together with the graph it shows, so nobody sees the new graph with the old centre. */
export function placeGraphSurface(surface: SlotId, patch: Partial<GraphView>, show: () => void): void {
  const current = state()
  current.held = true
  try {
    show()
    patchGraphSurface(surface, patch)
  } finally { current.held = false }
  notify()
}
function activeFile(): string | null {
  try { return api.getState().activePath ?? null } catch { return null }
}
/** The local graph's centre: its own choice while the file it was chosen on is still active, otherwise the active file. */
export function localCenter(activePath: string | null): string | null {
  const value = view('right_sidebar')
  return value.centerId && value.followsPath === activePath ? value.centerId : activePath
}
export function readGraphSurface(surface: SlotId): GraphView { return { ...view(surface) } }
export function animateGraph(surface: SlotId = 'main_workspace'): void {
  patchGraphSurface(surface, { animationRun: view(surface).animationRun + 1 })
}
export function useGraphSurface(surface: SlotId): GraphView {
  const [, update] = React.useReducer((n: number) => n + 1, 0)
  React.useEffect(() => subscribe(update), [])
  return view(surface)
}
