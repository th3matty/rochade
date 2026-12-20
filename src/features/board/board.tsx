import { Chessground } from '@lichess-org/chessground'
import type { Api } from '@lichess-org/chessground/api'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import { useEffect, useRef } from 'react'
import '@lichess-org/chessground/assets/chessground.base.css'
import '@lichess-org/chessground/assets/chessground.brown.css'
import '@lichess-org/chessground/assets/chessground.cburnett.css'
import type { Color } from './position'

export type Arrow = { from: string; to: string }

export type BoardProps = {
  fen: string
  orientation: Color
  turn: Color
  inCheck: boolean
  /** Legal destinations per origin square. An empty map makes the board read-only. */
  dests: Map<string, string[]>
  lastMove?: [string, string]
  /** Arrows drawn by the app, e.g. the engine's best move. */
  arrows?: Arrow[]
  onMove: (from: string, to: string) => void
}

/**
 * The only place that touches chessground. The board shows what the props say and reports
 * attempted moves; it never changes the position itself, so the caller stays the source of truth.
 */
export function Board({ fen, orientation, turn, inCheck, dests, lastMove, arrows, onMove }: BoardProps) {
  const elementRef = useRef<HTMLDivElement>(null)
  const apiRef = useRef<Api | null>(null)
  const onMoveRef = useRef(onMove)
  useEffect(() => {
    onMoveRef.current = onMove
  }, [onMove])

  useEffect(() => {
    if (!elementRef.current) return
    const api = Chessground(elementRef.current, {
      animation: { duration: 150 },
      movable: { free: false, showDests: true },
      premovable: { enabled: false },
      draggable: { showGhost: true },
      events: { move: (from, to) => onMoveRef.current(from, to) },
    })
    apiRef.current = api
    // The board caches its pixel size; keep it in step when the layout changes.
    const observer = new ResizeObserver(() => api.redrawAll())
    observer.observe(elementRef.current)
    return () => {
      observer.disconnect()
      api.destroy()
      apiRef.current = null
    }
  }, [])

  useEffect(() => {
    apiRef.current?.set({
      fen,
      orientation,
      turnColor: turn,
      check: inCheck,
      lastMove: lastMove as Key[] | undefined,
      movable: { color: turn, dests: dests as Map<Key, Key[]> },
    })
  }, [fen, orientation, turn, inCheck, dests, lastMove])

  useEffect(() => {
    const shapes: DrawShape[] = (arrows ?? []).map((arrow) => ({
      orig: arrow.from as Key,
      dest: arrow.to as Key,
      brush: 'paleBlue',
    }))
    apiRef.current?.setAutoShapes(shapes)
  }, [arrows])

  return (
    <div className="aspect-square w-full">
      <div ref={elementRef} className="size-full" />
    </div>
  )
}
