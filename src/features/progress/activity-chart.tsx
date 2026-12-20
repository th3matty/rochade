import { useTranslation } from 'react-i18next'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { DayCount } from './activity'

/**
 * Reviews per day as thin bars: one series, so no legend; the hover names the day and its count.
 * The bar colour is set for the light and for the dark surface; text and grid use the text and border inks.
 */
export function ActivityChart({ days }: { days: DayCount[] }) {
  const { t, i18n } = useTranslation()
  const short = new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'short' })
  const long = new Intl.DateTimeFormat(i18n.language, { weekday: 'long', day: 'numeric', month: 'long' })
  const rows = days.map((item) => ({ ...item, label: short.format(item.date) }))
  // One tick a week, on the weekday of the first bar.
  const ticks = rows.filter((_, index) => index % 7 === 0).map((row) => row.day)

  return (
    <div className="h-40 w-full [--series:#257de0] dark:[--series:#338ced]" role="img" aria-label={t('progress.reviews.chartLabel', { count: days.length })} data-testid="activity-chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 4, left: 0 }} barCategoryGap={2}>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeWidth={1} />
          <XAxis
            dataKey="day"
            ticks={ticks}
            tickFormatter={(day: string) => rows.find((row) => row.day === day)?.label ?? ''}
            tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
            tickLine={false}
            axisLine={{ stroke: 'var(--border)' }}
            interval={0}
          />
          <YAxis width={36} allowDecimals={false} tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }} tickLine={false} axisLine={false} />
          <Tooltip
            cursor={{ fill: 'var(--muted)' }}
            isAnimationActive={false}
            content={({ active, payload }) => {
              const row = active ? (payload?.[0]?.payload as (typeof rows)[number] | undefined) : undefined
              return row ? (
                <div className="rounded-md border bg-background px-2 py-1 text-xs shadow-sm">
                  <div className="text-muted-foreground">{long.format(row.date)}</div>
                  <div className="font-medium tabular-nums">{t('progress.reviews.count', { count: row.count })}</div>
                </div>
              ) : null
            }}
          />
          <Bar dataKey="count" fill="var(--series)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
