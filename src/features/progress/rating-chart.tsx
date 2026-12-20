import { useTranslation } from 'react-i18next'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { chartRange, chartTicks, DWZ_GOAL, type Rating } from './rating'

type Row = { time: number; dwz: number; date: string }

/**
 * The rating over time: one line, the goal as a dashed reference line named at its end.
 * One series needs no legend; the entries below the chart are its table view.
 * The line colour is set for the light and for the dark surface; text and grid use the text and border inks.
 */
export function RatingChart({ ratings }: { ratings: Rating[] }) {
  const { t, i18n } = useTranslation()
  const rows: Row[] = ratings.map((rating) => ({ time: Date.parse(`${rating.date}T00:00:00Z`), dwz: rating.dwz, date: rating.date }))
  const [low, high] = chartRange(ratings)
  const short = new Intl.DateTimeFormat(i18n.language, { month: 'short', year: '2-digit', timeZone: 'UTC' })
  const long = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeZone: 'UTC' })
  const span = rows.length > 1 ? rows.at(-1)!.time - rows[0].time : 0
  // A single day has no span: give the axis a month on either side, so the point sits in the middle.
  const pad = span === 0 ? 30 * 86_400_000 : span * 0.04

  return (
    <div
      className="h-64 w-full [--series:#257de0] dark:[--series:#338ced]"
      role="img"
      aria-label={t('progress.dwz.chartLabel', { goal: DWZ_GOAL })}
      data-testid="rating-chart"
    >
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ top: 12, right: 16, bottom: 4, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeWidth={1} />
          <XAxis
            dataKey="time"
            type="number"
            scale="time"
            domain={[rows[0].time - pad, rows.at(-1)!.time + pad]}
            tickFormatter={(time: number) => short.format(new Date(time))}
            tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
            tickLine={false}
            axisLine={{ stroke: 'var(--border)' }}
            minTickGap={40}
          />
          <YAxis
            domain={[low, high]}
            ticks={chartTicks([low, high])}
            width={44}
            tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            allowDecimals={false}
          />
          <ReferenceLine
            y={DWZ_GOAL}
            stroke="var(--muted-foreground)"
            strokeWidth={1.5}
            strokeDasharray="6 4"
            label={{ value: t('progress.dwz.goalLabel', { goal: DWZ_GOAL }), position: 'insideTopRight', fill: 'var(--muted-foreground)', fontSize: 12 }}
          />
          <Tooltip
            cursor={{ stroke: 'var(--muted-foreground)', strokeWidth: 1 }}
            isAnimationActive={false}
            content={({ active, payload }) => {
              const row = active ? (payload?.[0]?.payload as Row | undefined) : undefined
              return row ? (
                <div className="rounded-md border bg-background px-2 py-1 text-xs shadow-sm">
                  <div className="text-muted-foreground">{long.format(new Date(row.time))}</div>
                  <div className="font-medium tabular-nums">{t('progress.dwz.value', { dwz: row.dwz })}</div>
                </div>
              ) : null
            }}
          />
          <Line
            dataKey="dwz"
            type="linear"
            stroke="var(--series)"
            strokeWidth={2}
            isAnimationActive={false}
            dot={{ r: 4, fill: 'var(--series)', stroke: 'var(--background)', strokeWidth: 2 }}
            activeDot={{ r: 6, fill: 'var(--series)', stroke: 'var(--background)', strokeWidth: 2 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
