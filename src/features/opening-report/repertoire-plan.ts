import type { MoveRow, NewMove } from '@/features/repertoire/repertoire-tree'
import { epdOf, stepsOf } from './ground'

/** Pure logic of adding a move of the opening report to a repertoire. */

/** A move to store, with its id chosen up front so that the move after it can point at it. */
export type PlannedMove = NewMove & { id: string; parent_id: string | null }

export type Addition = {
  /** The moves to store, each after the move it follows. Empty when the repertoire has the move already. */
  rows: PlannedMove[]
  /** Whether the repertoire has the position already, by whatever move order. */
  direct: boolean
  /** How many moves of the path the repertoire has from the start. */
  followed: number
}

/**
 * What to store so that a repertoire has `san` in the position `path` leads to. Where the
 * repertoire has the position, by this or another move order, the move is added there; otherwise
 * the moves of the path that it lacks are added before it. Null when the moves cannot be played.
 */
export function planAddition(rows: MoveRow[], path: string, san: string, newId: () => string): Addition | null {
  const steps = stepsOf(path ? `${path} ${san}` : san)
  if (!steps) return null
  const children = new Map<string | null, MoveRow[]>()
  for (const row of rows) children.set(row.parent_id, [...(children.get(row.parent_id) ?? []), row])
  const child = (parent: string | null, name: string) => children.get(parent)?.find((row) => row.san === name)

  // As far as the repertoire has the path.
  let parent: string | null = null
  let followed = 0
  while (followed < steps.length) {
    const next = child(parent, steps[followed].san)
    if (!next) break
    parent = next.id
    followed += 1
  }
  if (followed === steps.length) return { rows: [], direct: true, followed: followed - 1 }

  // The position reached by another move order: the move goes there.
  const last = steps.length - 1
  const target = epdOf(steps[last].fen)
  const met = followed < last ? rows.find((row) => row.to_epd === target) : undefined
  let from = followed
  if (met) {
    if (child(met.id, steps[last].san)) return { rows: [], direct: true, followed }
    parent = met.id
    from = last
  }
  const planned: PlannedMove[] = []
  for (let index = from; index < steps.length; index += 1) {
    const id = newId()
    planned.push({ id, parent_id: parent, from_epd: epdOf(steps[index].fen), san: steps[index].san, uci: steps[index].uci, to_epd: epdOf(steps[index].after), sort: index === from ? (children.get(parent)?.length ?? 0) : 0 })
    parent = id
  }
  return { rows: planned, direct: Boolean(met) || followed === last, followed }
}

/** The repertoire a move fits best: one that has the position, else the one that follows the path the furthest, else the first. */
export function bestAddition<Plan extends { addition: Addition }>(plans: Plan[]): Plan | undefined {
  const rank = (plan: Plan) => (plan.addition.rows.length === 0 ? 2 : plan.addition.direct ? 1 : 0)
  return plans.toSorted((a, b) => rank(b) - rank(a) || b.addition.followed - a.addition.followed).at(0)
}
