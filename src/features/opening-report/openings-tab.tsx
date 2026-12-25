import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { readAccountText, useAccountVersion } from '@/features/account/account-sync'
import { SITE_NAME, type Site } from '@/features/online-games/chesscom'
import { toast } from '@/lib/feedback'
import { startReportBuild, stopReportBuild, useReportBuild, type BuildSource } from './build-report'
import { played, reached, score, type PositionRow, type ReportColor } from './report'
import { useOpeningReport, type OpeningReport } from './report-api'

const SITES = Object.keys(SITE_NAME) as Site[]
const COLORS: readonly ReportColor[] = ['white', 'black']
/** How many positions are shown at first, and how many more each time. */
const PAGE = 100

/** "e4 c5 Nf3" as "1. e4 c5 2. Nf3". */
export function numbered(path: string): string {
  return path
    .split(' ')
    .map((san, index) => (index % 2 === 0 ? `${index / 2 + 1}. ${san}` : san))
    .join(' ')
}

/** How far the build is, with the way to stop it; or why it ended. */
function BuildStatus({ sources }: { sources: BuildSource[] }) {
  const { t, i18n } = useTranslation()
  const build = useReportBuild()
  const monthFormat = useMemo(() => new Intl.DateTimeFormat(i18n.language, { month: 'long', year: 'numeric', timeZone: 'UTC' }), [i18n.language])
  const number = useMemo(() => new Intl.NumberFormat(i18n.language), [i18n.language])
  if (build.status === 'failed' && build.failure) {
    const source = sources.find((item) => item.site === build.site)
    return (
      <p role="alert" className="text-sm text-destructive">
        {build.failure === 'store' ? t('games.openings.storeFailed') : t(`settings.sites.error.${build.failure}`, { site: build.site ? SITE_NAME[build.site] : '', name: source?.username })}
      </p>
    )
  }
  if (build.status !== 'running' && build.status !== 'saving') return null
  const [year, month] = (build.month ?? '').split('/').map(Number)
  const from = build.site ? SITE_NAME[build.site] + (build.month ? `, ${monthFormat.format(Date.UTC(year, month - 1, 1))}` : '') : ''
  return (
    <div className="flex flex-col gap-1 text-sm" data-testid="report-build">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p role="status">{build.status === 'saving' ? t('games.openings.saving') : from ? t('games.openings.reading', { from, found: number.format(build.found) }) : t('settings.sites.dialog.starting')}</p>
        <Button size="sm" variant="outline" onClick={stopReportBuild}>{t('games.openings.stop')}</Button>
      </div>
      <p className="text-muted-foreground">{t('games.openings.wait')}</p>
    </div>
  )
}

function Position({ row }: { row: PositionRow }) {
  const { t } = useTranslation()
  const [path, moves] = row
  const times = reached(row)
  return (
    <li className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 py-2">
      <span className="w-14 shrink-0 font-medium tabular-nums" aria-label={t('games.openings.reachedLabel', { count: times })} title={t('games.openings.reachedLabel', { count: times })}>
        {t('games.openings.times', { count: times })}
      </span>
      <span className="min-w-0 flex-1 basis-64 font-mono text-xs break-words">{path ? numbered(path) : t('games.openings.start')}</span>
      <ul className="flex w-full flex-wrap gap-x-4 gap-y-0.5 sm:pl-[4.25rem]" aria-label={t('games.openings.movesLabel')}>
        {moves.map((move) => {
          const share = Math.round(score(move[1], move[2], move[3]) * 100)
          return (
            <li key={move[0]} title={t('games.openings.moveLabel', { wins: move[1], draws: move[2], losses: move[3] })}>
              <span className="font-medium">{move[0]}</span>{' '}
              <span className="text-muted-foreground">{t('games.openings.move', { count: played(move), score: share })}</span>
            </li>
          )
        })}
      </ul>
    </li>
  )
}

function Positions({ report }: { report: OpeningReport }) {
  const { t, i18n } = useTranslation()
  const [color, setColor] = useState<ReportColor>('white')
  const [shown, setShown] = useState(PAGE)
  const rows = report.report[color]
  const number = new Intl.NumberFormat(i18n.language)
  const total = report.games.chesscom + report.games.lichess
  const list = SITES.filter((site) => report.games[site] > 0).map((site) => t('games.openings.from', { games: number.format(report.games[site]), site: SITE_NAME[site] })).join(', ')
  return (
    <>
      <p className="text-sm text-muted-foreground" data-testid="report-built">
        {t('games.openings.built', { date: new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(report.builtAt)), games: number.format(total), list })}{' '}
        {report.least > 2 ? `${t('games.openings.least', { least: report.least })} ` : ''}
        {t('games.openings.scoreNote')}
      </p>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('games.openings.colorLabel')}>
        {COLORS.map((option) => (
          <Button
            key={option}
            type="button"
            role="radio"
            aria-checked={color === option}
            size="sm"
            variant={color === option ? 'default' : 'outline'}
            onClick={() => {
              setColor(option)
              setShown(PAGE)
            }}
          >
            {t(`games.openings.color.${option}`)}
          </Button>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('games.openings.none')}</p>
      ) : (
        <ul className="min-h-0 flex-1 divide-y overflow-y-auto rounded-lg border text-sm" data-testid="report-positions" aria-label={t(`games.openings.color.${color}`)}>
          {rows.slice(0, shown).map((row) => (
            <Position key={row[0]} row={row} />
          ))}
          {rows.length > shown ? (
            <li className="px-3 py-2">
              <Button size="sm" variant="outline" onClick={() => setShown(shown + PAGE)}>{t('games.openings.more', { left: number.format(rows.length - shown) })}</Button>
            </li>
          ) : null}
        </ul>
      )}
    </>
  )
}

/** The "Openings" tab: the opening report, and the way to build it from the whole history on the chess sites. */
export function OpeningsTab() {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const report = useOpeningReport()
  const build = useReportBuild()
  useAccountVersion()
  const sources: BuildSource[] = SITES.map((site) => ({ site, username: readAccountText(site).trim() })).filter((item) => item.username)
  const busy = build.status === 'running' || build.status === 'saving'

  const start = () => startReportBuild(queryClient, sources, (games) => toast(t('games.openings.done', { games: new Intl.NumberFormat(i18n.language).format(games) })))

  if (report.isPending) return <p className="text-sm text-muted-foreground">{t('games.loading')}</p>
  if (report.isError) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {t('games.loadError')} <span className="text-xs">({report.error.message})</span>
      </p>
    )
  }
  if (report.data === false) return <p className="text-sm text-muted-foreground">{t('games.openings.unavailable')}</p>

  return (
    <>
      {report.data === null ? <p className="text-sm text-muted-foreground">{t('games.openings.empty')} {t('games.openings.intro')}</p> : null}
      {sources.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="report-no-names">
          {t('games.openings.noNames')}{' '}
          <Link to="/settings" className="font-medium text-foreground hover:underline">{t('games.online.toSettings')} ›</Link>
        </p>
      ) : busy ? null : (
        <div>
          <Button size="sm" variant={report.data ? 'outline' : 'default'} onClick={start}>
            {t(report.data ? 'games.openings.again' : 'games.openings.build')}
          </Button>
        </div>
      )}
      <BuildStatus sources={sources} />
      {report.data ? <Positions report={report.data} /> : null}
    </>
  )
}
