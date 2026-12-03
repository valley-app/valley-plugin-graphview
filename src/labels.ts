const LABEL_COLLISION_PAD = 3

export interface LabelCandidate {
  id: string
  x: number
  y: number
  /** Read only once the label is considered, so it may be measured on demand. */
  readonly width: number
  height: number
  priority: number
}

interface LabelBox {
  left: number
  top: number
  right: number
  bottom: number
}

const overlaps = (a: LabelBox, b: LabelBox): boolean =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

const before = (a: LabelCandidate, b: LabelCandidate): boolean =>
  a.priority !== b.priority ? a.priority > b.priority : a.id.localeCompare(b.id) < 0

/** Takes the labels from the highest priority down until `limit` are placed, without those that overlap a placed one. */
export function selectVisibleLabels(candidates: readonly LabelCandidate[], limit: number): Set<string> {
  const visible = new Set<string>()
  const boxes: LabelBox[] = []
  // A heap instead of a sort: only the labels considered here are ever put in order.
  const heap = [...candidates]
  const sink = (at: number, size: number): void => {
    const item = heap[at]
    for (;;) {
      let child = at * 2 + 1
      if (child >= size) break
      if (child + 1 < size && before(heap[child + 1], heap[child])) child++
      if (!before(heap[child], item)) break
      heap[at] = heap[child]
      at = child
    }
    heap[at] = item
  }
  for (let at = (heap.length >> 1) - 1; at >= 0; at--) sink(at, heap.length)
  for (let size = heap.length; size > 0 && visible.size < limit; size--) {
    const candidate = heap[0]
    heap[0] = heap[size - 1]
    sink(0, size - 1)
    const box = {
      left: candidate.x - candidate.width / 2 - LABEL_COLLISION_PAD,
      top: candidate.y - LABEL_COLLISION_PAD,
      right: candidate.x + candidate.width / 2 + LABEL_COLLISION_PAD,
      bottom: candidate.y + candidate.height + LABEL_COLLISION_PAD
    }
    if (boxes.some((placed) => overlaps(box, placed))) continue
    visible.add(candidate.id)
    boxes.push(box)
  }
  return visible
}
