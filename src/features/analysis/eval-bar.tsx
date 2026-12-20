import { whiteShare, type Score } from '@/features/engine/uci'
import type { Color } from '@/features/board/position'

/** Vertical bar: White's share grows from the side White sits on. */
export function EvalBar({ score, orientation }: { score: Score | null; orientation: Color }) {
  const share = score ? whiteShare(score) : 0.5
  return (
    <div
      className={`flex w-4 overflow-hidden rounded-sm border bg-neutral-800 ${orientation === 'white' ? 'flex-col-reverse' : 'flex-col'}`}
      aria-hidden
    >
      <div className="bg-neutral-100 transition-[height] duration-300" style={{ height: `${share * 100}%` }} />
    </div>
  )
}
