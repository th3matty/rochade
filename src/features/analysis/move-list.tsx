import { useEffect, useRef } from 'react'
import type { GameStep } from '@/features/board/position'

type Props = {
  steps: GameStep[]
  cursor: number
  /** True when Black makes the first move of the line (a position loaded with Black to move). */
  blackStarts: boolean
  onSelect: (cursor: number) => void
}

/** Numbered moves; the move that led to the current position is highlighted. */
export function MoveList({ steps, cursor, blackStarts, onSelect }: Props) {
  const currentRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: 'nearest' })
  }, [cursor])

  const offset = blackStarts ? 1 : 0
  return (
    <ol className="flex max-h-64 flex-wrap content-start gap-x-1 gap-y-0.5 overflow-y-auto text-sm" data-testid="moves">
      {steps.map((step, index) => {
        const ply = index + offset
        const number = Math.floor(ply / 2) + 1
        const showNumber = ply % 2 === 0 || index === 0
        const current = index + 1 === cursor
        return (
          <li key={index} className="flex items-baseline gap-1">
            {showNumber ? <span className="text-muted-foreground">{ply % 2 === 0 ? `${number}.` : `${number}…`}</span> : null}
            <button
              ref={current ? currentRef : undefined}
              type="button"
              aria-current={current ? 'step' : undefined}
              onClick={() => onSelect(index + 1)}
              className="rounded px-1 hover:bg-muted aria-[current=step]:bg-primary aria-[current=step]:text-primary-foreground"
            >
              {step.san}
            </button>
          </li>
        )
      })}
    </ol>
  )
}
