import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import type { Color } from '@/features/board/position'
import { savePart } from '@/features/training/part'
import { openingsOf, type Line, type Opening } from './lines'
import { loadOpeningNames } from './opening-names'
import { useAllRepertoireMoves, useRepertoires, type Repertoire } from './repertoire-api'
import { buildRepertoireTree } from './repertoire-tree'

const COLORS: Color[] = ['white', 'black']
const SMALL = 'inline-flex items-center rounded-md border px-2 py-1 text-xs font-medium hover:bg-muted'

type Entry = { repertoire: Repertoire; opening: Opening }

/**
 * The learned repertoires on the Today page, by colour and opening: what is learned and due in
 * each opening and each of its lines, with the ways into it. `dues` says when each learned move
 * is due. Shown once a repertoire move has a card.
 */
export function RepertoireToday({ dues }: { dues: ReadonlyMap<string, string> }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const repertoires = useRepertoires()
  const moves = useAllRepertoireMoves(dues.size > 0)
  // Without the names the openings are called by their first move; the page does not wait for them.
  const names = useQuery({ queryKey: ['opening-names'], queryFn: loadOpeningNames, staleTime: Infinity, enabled: dues.size > 0 })

  const byColor = useMemo(() => {
    const now = new Date()
    const entries = new Map<Color, Entry[]>()
    for (const repertoire of repertoires.data ?? []) {
      const built = buildRepertoireTree(moves.data?.get(repertoire.id) ?? [])
      for (const opening of openingsOf(built, repertoire.color, dues, names.data ?? {}, now)) {
        // An opening nothing is learned of yet is found in the repertoire itself.
        if (opening.learned > 0) entries.set(repertoire.color, [...(entries.get(repertoire.color) ?? []), { repertoire, opening }])
      }
    }
    return entries
  }, [repertoires.data, moves.data, names.data, dues])

  if (dues.size === 0) return null
  if (repertoires.isError || moves.isError) return <p role="alert" className="text-sm text-destructive lg:col-span-2">{t('home.loadError')}</p>
  if (repertoires.isPending || moves.isPending || names.isPending) return null

  const train = (label: string, refs: string[]) => void navigate({ to: '/train', search: { part: savePart({ label, refs }) } })
  const several = (repertoires.data ?? []).length > 1

  const line = (repertoire: Repertoire, opening: Opening, item: Line) => {
    // Under its opening a line is called by what it adds to the name, or by its moves.
    const variation = item.name && item.name !== opening.name ? item.name.slice(item.name.indexOf(':') + 1).trim() : null
    return (
      <li key={item.id} className="flex flex-col gap-1 border-t py-2 first:border-t-0" data-testid="today-line">
        <div className="min-w-0">
          {variation ? <p className="font-medium">{variation}</p> : null}
          <p className="truncate text-muted-foreground" title={item.moves}>{item.moves}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">
            {t('home.repertoire.learned', { learned: item.learned, total: item.own.length })}
            {item.due > 0 ? ` · ${t('home.repertoire.due', { count: item.due })}` : ''}
          </span>
          {item.due > 0 ? <button type="button" className={SMALL} onClick={() => train(variation ? `${opening.name}: ${variation}` : opening.name, item.own)}>{t('home.repertoire.review')}</button> : null}
          {item.learned > 0 ? <Link to="/repertoire/$id/practice" params={{ id: repertoire.id }} search={{ line: item.id }} className={SMALL}>{t('home.repertoire.practice')}</Link> : null}
          {item.learned < item.own.length ? <Link to="/repertoire/$id/learn" params={{ id: repertoire.id }} search={{ line: item.id }} className={SMALL}>{t('home.repertoire.learn')}</Link> : null}
        </div>
      </li>
    )
  }

  return (
    <section className="flex flex-col gap-3 rounded-lg border p-4 lg:col-span-2" data-testid="repertoire-today">
      <h2 className="text-sm font-medium">{t('home.repertoire.title')}</h2>
      {COLORS.filter((color) => byColor.has(color)).map((color) => (
        <div key={color} className="flex flex-col gap-2" data-testid={`today-${color}`}>
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t(`repertoire.${color}`)}</h3>
          {byColor.get(color)!.map(({ repertoire, opening }) => {
            const unlearned = opening.lines.find((item) => item.learned < item.own.length)
            return (
              <details key={`${repertoire.id}|${opening.name}`} className="group rounded-lg border px-3 py-2 text-sm" data-testid="today-opening">
                <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-2 gap-y-0.5 [&::-webkit-details-marker]:hidden">
                  <span className="text-muted-foreground transition-transform group-open:rotate-90" aria-hidden>▸</span>
                  <span className="font-medium">{opening.name}</span>
                  {several ? <span className="text-muted-foreground">{repertoire.name}</span> : null}
                  <span className="ml-auto text-xs text-muted-foreground">
                    {t('home.repertoire.learned', { learned: opening.learned, total: opening.own.length })}
                    {opening.due > 0 ? ` · ${t('home.repertoire.due', { count: opening.due })}` : ''}
                    {' · '}
                    {t('home.repertoire.lines', { count: opening.lines.length })}
                  </span>
                </summary>
                <div className="mt-2 flex flex-wrap gap-2">
                  {opening.due > 0 ? <Button size="sm" onClick={() => train(opening.name, opening.own)}>{t('home.repertoire.reviewDue', { count: opening.due })}</Button> : null}
                  {unlearned ? (
                    <Link to="/repertoire/$id/learn" params={{ id: repertoire.id }} search={{ line: unlearned.id }} className="inline-flex items-center rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted">
                      {t('repertoire.learn')}
                    </Link>
                  ) : null}
                </div>
                <ul className="mt-2">{opening.lines.map((item) => line(repertoire, opening, item))}</ul>
              </details>
            )
          })}
        </div>
      ))}
    </section>
  )
}
