import { Chessground } from '@lichess-org/chessground'
import type { Api } from '@lichess-org/chessground/api'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import '@lichess-org/chessground/assets/chessground.base.css'
import '@lichess-org/chessground/assets/chessground.brown.css'
import '@lichess-org/chessground/assets/chessground.cburnett.css'
import type { Color, PromotionPiece, Shape } from './position'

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
  /** Arrows and circles that belong to the position, e.g. stored with a repertoire move. */
  shapes?: Shape[]
  /** Called when the player draws or erases a shape (right-click and drag). */
  onShapesChange?: (shapes: Shape[]) => void
  /** Change this to put the pieces back after a move that the caller did not accept. */
  resetKey?: number
  /** `promotion` is set when a pawn reached the last rank and the player chose a piece. */
  onMove: (from: string, to: string, promotion?: PromotionPiece) => void
}

const PROMOTION_PIECES: { piece: PromotionPiece; white: string; black: string }[] = [
  { piece: 'queen', white: '♕', black: '♛' },
  { piece: 'rook', white: '♖', black: '♜' },
  { piece: 'bishop', white: '♗', black: '♝' },
  { piece: 'knight', white: '♘', black: '♞' },
]

/**
 * The only place that touches chessground. The board shows what the props say and reports
 * attempted moves; it never changes the position itself, so the caller stays the source of truth.
 */
const BRUSHES = ['green', 'red', 'blue', 'yellow']

export function Board({ fen, orientation, turn, inCheck, dests, lastMove, arrows, shapes, onShapesChange, resetKey, onMove }: BoardProps) {
  const elementRef = useRef<HTMLDivElement>(null)
  const apiRef = useRef<Api | null>(null)
  const { t } = useTranslation()
  /** A pawn move to the last rank that waits for the player to choose a piece. */
  const [promoting, setPromoting] = useState<{ from: string; to: string } | null>(null)
  const onMoveRef = useRef(onMove)
  const onShapesRef = useRef(onShapesChange)
  useEffect(() => {
    onMoveRef.current = onMove
    onShapesRef.current = onShapesChange
  }, [onMove, onShapesChange])

  useEffect(() => {
    if (!elementRef.current) return
    const api = Chessground(elementRef.current, {
      animation: { duration: 150 },
      movable: { free: false, showDests: true },
      premovable: { enabled: false },
      draggable: { showGhost: true },
      drawable: {
        onChange: (drawn) =>
          onShapesRef.current?.(
            drawn
              .filter((shape) => BRUSHES.includes(shape.brush ?? ''))
              .map((shape) => ({ orig: shape.orig, dest: shape.dest, brush: shape.brush as Shape['brush'] })),
          ),
      },
      events: {
        move: (from, to) => {
          const piece = api.state.pieces.get(to)
          if (piece?.role === 'pawn' && (to[1] === '8' || to[1] === '1')) setPromoting({ from, to })
          else onMoveRef.current(from, to)
        },
      },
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
    // `promoting` is listed so that cancelling the choice puts the pawn back.
  }, [fen, orientation, turn, inCheck, dests, lastMove, promoting, resetKey])

  // Drawn shapes belong to one position: they are replaced whenever the position changes.
  useEffect(() => {
    apiRef.current?.setShapes((shapes ?? []).map((shape) => ({ orig: shape.orig as Key, dest: shape.dest as Key | undefined, brush: shape.brush })))
  }, [shapes, fen])

  useEffect(() => {
    if (!promoting) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setPromoting(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [promoting])

  function promote(piece: PromotionPiece) {
    if (!promoting) return
    setPromoting(null)
    onMoveRef.current(promoting.from, promoting.to, piece)
  }

  useEffect(() => {
    const shapes: DrawShape[] = (arrows ?? []).map((arrow) => ({
      orig: arrow.from as Key,
      dest: arrow.to as Key,
      brush: 'paleBlue',
    }))
    apiRef.current?.setAutoShapes(shapes)
  }, [arrows])

  return (
    <div className="relative aspect-square w-full">
      <div ref={elementRef} className="size-full" />
      {promoting ? (
        // Clicking beside the choices cancels the move.
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/40" onClick={() => setPromoting(null)}>
          <div
            role="dialog"
            aria-label={t('board.promotion.title')}
            className="flex gap-1 rounded-lg border bg-background p-2 shadow-lg"
            onClick={(event) => event.stopPropagation()}
          >
            {PROMOTION_PIECES.map(({ piece, white, black }, index) => (
              <button
                key={piece}
                type="button"
                autoFocus={index === 0}
                aria-label={t(`board.promotion.${piece}`)}
                title={t(`board.promotion.${piece}`)}
                onClick={() => promote(piece)}
                className="size-14 rounded-md text-4xl leading-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {turn === 'white' ? white : black}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
