import type { SlotId } from '@valley/plugin-sdk/types'
import { React, api } from './runtime'
import type { GraphSection } from './GraphControls'

interface GraphView { centerId: string | null; section: GraphSection | null; animationRun: number; search: string; focusId: string | null; focusRun: number }
interface SurfaceState { views: Map<SlotId, GraphView>; listeners: Set<() => void> }
function state(): SurfaceState { return api.runtime.getOrCreate('graphView.surfaces', () => ({ views: new Map(), listeners: new Set() })) }
export function view(surface: SlotId): GraphView {
  let value = state().views.get(surface)
  if (!value) { value = { centerId: null, section: surface === 'left_sidebar' ? 'graphs' : null, animationRun: 0, search: '', focusId: null, focusRun: 0 }; state().views.set(surface, value) }
  return value
}
export function notify(): void { state().listeners.forEach((listener) => listener()) }
export function subscribe(listener: () => void): () => void {
  const listeners = state().listeners
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function patchGraphSurface(surface: SlotId, patch: Partial<GraphView>): void { Object.assign(view(surface), patch); notify() }
export function readGraphSurface(surface: SlotId): GraphView { return { ...view(surface) } }
export function animateGraph(surface: SlotId = 'main_workspace'): void {
  patchGraphSurface(surface, { animationRun: view(surface).animationRun + 1 })
}
export function useGraphSurface(surface: SlotId): GraphView {
  const [, update] = React.useReducer((n: number) => n + 1, 0)
  React.useEffect(() => subscribe(update), [])
  return view(surface)
}
