import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { ROOT } from '@/features/analysis/game-tree'
import { Board, type Arrow } from '@/features/board/board'
import { playMove, viewPosition, type PositionView, type PromotionPiece } from '@/features/board/position'
import { pathTo } from '@/features/repertoire/lines'
import { useRepertoireMoves, useRepertoires } from '@/features/repertoire/repertoire-api'
import { buildRepertoireTree, isOwnMove, lineText } from '@/features/repertoire/repertoire-tree'
import { useLearnedRefs } from '@/features/training/cards-api'

export const Route = createFileRoute('/_app/repertoire/$id_/practice')({
  // `line` is the last move of the line to walk through, as the Today page links to it.
  validateSearch: (search: Record<string, unknown>): { line?: string } => (typeof search.line === 'string' && search.line ? { line: search.line } : {}),
  component: Practice,
})

const NO_ROWS: never[] = []
/** Pause before the opponent's move is played, so it can be followed. */
const REPLY_DELAY = 600

/**
 * Walks through one line of a repertoire from the first move: the opponent's moves are played,
 * the own ones are asked for. Practice only: no card is made and no card's schedule changes.
 */
function Practice() {
  const { t } = useTranslation()
  const { id } = Route.useParams()
  const { line } = Route.useSearch()
  const repertoires = useRepertoires()
  const repertoire = repertoires.data?.find((item) => item.id === id)
  const moves = useRepertoireMoves(id)
  const learned = useLearnedRefs()
  const built = useMemo(() => buildRepertoireTree(moves.data ?? NO_ROWS), [moves.data])
  const { tree, rowIds } = built
  const path = useMemo(() => (line ? pathTo(built, line) : null), [built, line])

  /** How many moves of the line are on the board. */
  const [step, setStep] = useState(0)
  /** Wrong tries at the move asked for, and in the whole walk. */
  const [tries, setTries] = useState(0)
  const [missed, setMissed] = useState(0)
  const [resetKey, setResetKey] = useState(0)

  const color = repertoire?.color ?? 'white'
  const at = path && step > 0 ? path[step - 1] : ROOT
  const node = tree.nodes[at] ?? tree.nodes[ROOT]
  const next = path && step < path.length ? tree.nodes[path[step]] : null
  const yourTurn = next !== null && isOwnMove(next, color)
  const finished = path !== null && next === null
  const view = useMemo(() => viewPosition(node.fen) as PositionView, [node.fen])
  const lastMove = useMemo<[string, string] | undefined>(() => (node.from && node.to ? [node.from, node.to] : undefined), [node.from, node.to])
  // A move that was never learned is shown at once; a learned one after a wrong try.
  const known = next !== null && learned.data?.has(rowIds[next.id]!) === true
  const arrows = useMemo<Arrow[]>(() => (yourTurn && next?.from && next.to && (!known || tries > 0) ? [{ from: next.from, to: next.to }] : []), [yourTurn, next, known, tries])

  // The opponent's moves are played for you.
  useEffect(() => {
    if (!next || yourTurn) return
    const timer = setTimeout(() => setStep((now) => now + 1), REPLY_DELAY)
    return () => clearTimeout(timer)
  }, [next, yourTurn])

  function onMove(from: string, to: string, promotion?: PromotionPiece) {
    if (!next || !yourTurn) return
    if (playMove(node.fen, from, to, promotion)?.san === next.san) {
      setTries(0)
      setStep(step + 1)
    } else {
      if (tries === 0) setMissed(missed + 1)
      setTries(tries + 1)
      setResetKey((key) => key + 1)
    }
  }

  function again() {
    setStep(0)
    setTries(0)
    setMissed(0)
  }

  if (repertoires.isPending || moves.isPending || learned.isPending) return <p className="text-sm text-muted-foreground">{t('repertoire.loading')}</p>
  if (repertoires.isError || moves.isError || learned.isError) return <p role="alert" className="text-sm text-destructive">{t('repertoire.loadError')}</p>
  if (!repertoire) return <p role="alert" className="text-sm text-destructive">{t('repertoire.notFound')}</p>
  if (!path || path.length === 0) {
    return (
      <div className="mx-auto flex max-w-5xl flex-col gap-2 text-sm">
        <p role="alert" className="text-destructive">{t('practice.gone')}</p>
        <Link to="/repertoire/$id" params={{ id }} className="font-medium hover:underline">‹ {repertoire.name}</Link>
      </div>
    )
  }

  const own = path.filter((nodeId) => isOwnMove(tree.nodes[nodeId], color)).length
  const comment = yourTurn ? '' : node.comments.join(' ')
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4 lg:flex-row lg:gap-6">
      <div className="w-full max-w-[560px] self-center lg:self-start">
        <Board fen={view.fen} orientation={color} turn={view.turn} inCheck={view.inCheck} dests={yourTurn ? view.dests : new Map()} lastMove={lastMove} arrows={arrows} shapes={built.rows[at]?.shapes} resetKey={resetKey} onMove={onMove} />
      </div>

      <aside className="flex w-full min-w-0 flex-1 flex-col gap-4 lg:min-w-64">
        <div>
          <Link to="/" className="text-xs text-muted-foreground hover:underline">‹ {t('nav.home')}</Link>
          <h1 className="text-xl font-semibold">{t('practice.title')}</h1>
          <p className="text-sm text-muted-foreground">{repertoire.name} · {t(`repertoire.${repertoire.color}`)}</p>
        </div>

        <section className="flex flex-col gap-2 rounded-lg border p-4 text-sm" data-testid="practice">
          {finished ? (
            <>
              <p className="font-medium" role="status">{t('practice.done')}</p>
              <p className="text-muted-foreground">{lineText(tree, path.at(-1)!)}</p>
              <p>{t('practice.result', { known: own - missed, count: own })}</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={again}>{t('practice.again')}</Button>
                <Link to="/" className="inline-flex items-center rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted">{t('practice.back')}</Link>
              </div>
            </>
          ) : (
            <>
              <p className="text-muted-foreground">{step > 0 ? lineText(tree, at) : t('learn.startPosition')}</p>
              <p className="font-medium" role="status">{yourTurn ? t('practice.yourMove') : t('learn.opponent')}</p>
              {comment ? <p className="italic text-muted-foreground">{comment}</p> : null}
              {tries > 0 ? <p role="alert" className="text-destructive">{t('learn.wrong')}</p> : null}
            </>
          )}
          <p className="text-muted-foreground">{t('practice.note')}</p>
        </section>
      </aside>
    </div>
  )
}
