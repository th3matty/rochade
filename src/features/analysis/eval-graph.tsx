import { useTranslation } from 'react-i18next'
import { Area, AreaChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { formatScore, whiteShare } from '@/features/engine/uci'
import { MARK_GLYPH, type Mark, type PlyEval } from './review'

export type GraphPoint = {
  /** Text for the move that led to this position, e.g. "12. Nf3"; missing for the starting position. */
  move?: string
  mark: Mark | null
}

type Props = {
  evals: PlyEval[]
  /** One entry per evaluation, in the same order. */
  points: GraphPoint[]
  /** Index of the position on the board, when it is on the main line. */
  current: number | null
  onSelect: (index: number) => void
}

// The same picture as the evaluation bar, laid out over the game: White's share is the light area.
const SURFACE = '#262626'
const WHITE_AREA = '#f5f5f5'
const GUIDE = '#a3a3a3'
// Status colours; each mark is also named in the tooltip and written as ?!, ? or ?? in the move list.
const MARK_COLOR: Record<Mark, string> = { inaccuracy: '#fbb315', mistake: '#f18a59', blunder: '#dc3c3d' }

type Row = GraphPoint & { index: number; share: number; score: string }

/** Evaluation over the game. Hovering shows the move and its evaluation; clicking jumps to it. */
export function EvalGraph({ evals, points, current, onSelect }: Props) {
  const { t } = useTranslation()
  const rows: Row[] = evals.map((entry, index) => ({
    ...points[index],
    index,
    share: whiteShare(entry.score) * 100,
    score: formatScore(entry.score),
  }))

  return (
    <div
      className="h-28 cursor-pointer overflow-hidden rounded-md"
      style={{ background: SURFACE }}
      role="img"
      aria-label={t('analysis.review.graphLabel')}
      data-testid="eval-graph"
      // The plot has no margins, so the pointer's share of the width is the position in the game.
      onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect()
        const index = Math.round(((event.clientX - box.left) / box.width) * (rows.length - 1))
        onSelect(Math.max(0, Math.min(rows.length - 1, index)))
      }}
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={rows}
          margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
        >
          <XAxis dataKey="index" type="number" domain={[0, Math.max(1, rows.length - 1)]} hide />
          <YAxis domain={[0, 100]} hide />
          <Area
            dataKey="share"
            type="linear"
            stroke="none"
            fill={WHITE_AREA}
            fillOpacity={1}
            isAnimationActive={false}
            activeDot={{ r: 4, fill: GUIDE, stroke: SURFACE, strokeWidth: 2 }}
            dot={({ cx, cy, payload, index }: { cx?: number; cy?: number; payload?: Row; index?: number }) =>
              payload?.mark && cx !== undefined && cy !== undefined ? (
                <circle key={index} cx={cx} cy={cy} r={5} fill={MARK_COLOR[payload.mark]} stroke={SURFACE} strokeWidth={2} />
              ) : (
                <g key={index} />
              )
            }
          />
          <ReferenceLine y={50} stroke={GUIDE} strokeWidth={1} />
          {current !== null && rows[current] ? <ReferenceLine x={current} stroke="#3b82f6" strokeWidth={2} /> : null}
          <Tooltip
            cursor={{ stroke: GUIDE, strokeWidth: 1 }}
            isAnimationActive={false}
            content={({ active, payload }) => {
              const row = active ? (payload?.[0]?.payload as Row | undefined) : undefined
              if (!row) return null
              return (
                <div className="rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm">
                  <span className="font-mono font-semibold">{row.score}</span>{' '}
                  <span className="text-muted-foreground">{row.move ?? t('analysis.review.startPosition')}</span>
                  {row.mark ? (
                    <div className="flex items-center gap-1">
                      <span className="inline-block size-2 rounded-full" style={{ background: MARK_COLOR[row.mark] }} />
                      {MARK_GLYPH[row.mark]} {t(`analysis.review.${row.mark}`, { count: 1 })}
                    </div>
                  ) : null}
                </div>
              )
            }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
