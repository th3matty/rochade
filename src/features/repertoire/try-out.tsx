import { useBlocker } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { addMove, emptyTree, ROOT, stepFrom } from '@/features/analysis/game-tree'
import { MoveList } from '@/features/analysis/move-list'
import { useTreeKeys } from '@/features/analysis/use-tree-keys'
import { Board } from '@/features/board/board'
import { lineToSan, viewPosition, type Color, type PositionView, type PromotionPiece } from '@/features/board/position'
import { formatScore, scoreForWhite } from '@/features/engine/uci'
import { useAnalysis } from '@/features/engine/use-analysis'
import { confirmAction, toast } from '@/lib/feedback'
import { useImportRepertoireMoves } from './repertoire-api'
import { lineText, planTriedLine, type RepertoireTree } from './repertoire-tree'

/** How many moves of the engine's line are shown. */
const LINE_LENGTH = 6

type Props = {
  repertoireId: string
  color: Color
  built: RepertoireTree
  /** The repertoire's node the trying out starts from. */
  from: number
  onClose: () => void
}

/**
 * Trying moves out beside a repertoire: they live on this page only and nothing is saved until
 * a line is applied. Applying adds the line that leads to the move shown as a branch of the
 * repertoire; the other moves tried stay here, so another line can be applied after it.
 */
export function TryOut({ repertoireId, color, built, from, onClose }: Props) {
  const { t } = useTranslation()
  const importMoves = useImportRepertoireMoves(repertoireId)
  // The position is taken once: the repertoire is read again after a line is applied.
  const [start] = useState(() => built.tree.nodes[from].fen)
  const [{ tree, cursor }, setTried] = useState(() => ({ tree: emptyTree(start), cursor: ROOT }))
  /** Moves were played that no applied line holds. */
  const [unapplied, setUnapplied] = useState(false)
  const [engineOn, setEngineOn] = useState(false)

  const node = tree.nodes[cursor]
  const view = useMemo(() => viewPosition(node.fen) as PositionView, [node.fen])
  const lastMove = useMemo<[string, string] | undefined>(() => (node.from && node.to ? [node.from, node.to] : undefined), [node.from, node.to])
  const goTo = (id: number) => setTried((now) => ({ ...now, cursor: id }))
  useTreeKeys((to) => goTo(stepFrom(tree, cursor, to)))
  const analysis = useAnalysis(view.fen, engineOn)
  const score = analysis.info ? scoreForWhite(analysis.info.score, view.turn) : null
  const best = analysis.info ? lineToSan(view.fen, analysis.info.pv.slice(0, LINE_LENGTH)) : []

  const leave = () => confirmAction({ title: t('repertoire.tryOut.leaveTitle'), description: t('repertoire.tryOut.leaveText'), confirm: t('repertoire.tryOut.leaveGo'), destructive: true })
  // Leaving the page asks first too, as long as something tried is not applied.
  useBlocker({ shouldBlockFn: async () => unapplied && !(await leave()), enableBeforeUnload: () => unapplied })

  function onMove(from: string, to: string, promotion?: PromotionPiece) {
    const next = addMove(tree, cursor, from, to, promotion)
    if (!next) return
    if (next.tree !== tree) setUnapplied(true)
    setTried(next)
  }

  function onApply() {
    const plan = planTriedLine(built, from, tree, cursor, () => crypto.randomUUID())
    if (plan.rows.length === 0) {
      setUnapplied(false)
      return toast(t('repertoire.tryOut.known'))
    }
    importMoves.mutate(plan.rows, {
      onSuccess: () => {
        setUnapplied(false)
        toast(t('repertoire.tryOut.applied', { count: plan.rows.length }))
      },
    })
  }

  async function onEnd() {
    if (unapplied && !(await leave())) return
    onClose()
  }

  const atStart = node.parent === null
  const atEnd = node.children.length === 0
  const before = lineText(built.tree, from)
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4 lg:flex-row lg:gap-6" data-testid="try-out">
      <div className="w-full max-w-[560px] self-center lg:self-start">
        <Board fen={view.fen} orientation={color} turn={view.turn} inCheck={view.inCheck} dests={view.dests} lastMove={lastMove} onMove={onMove} />
      </div>

      <aside className="flex w-full min-w-0 flex-1 flex-col gap-4 lg:min-w-64">
        <div className="rounded-lg border border-amber-500/60 bg-amber-500/10 p-3 text-sm" role="status">
          <h1 className="font-semibold">{t('repertoire.tryOut.title')}</h1>
          <p>{t('repertoire.tryOut.banner')}</p>
          <p className="mt-1 text-muted-foreground">{before ? t('repertoire.tryOut.from', { line: before }) : t('repertoire.tryOut.fromStart')}</p>
        </div>

        <section className="rounded-lg border p-4">
          {tree.nodes.length > 1 ? <MoveList tree={tree} cursor={cursor} onSelect={goTo} /> : <p className="text-sm text-muted-foreground">{t('repertoire.tryOut.noMoves')}</p>}
          <div className="mt-3 flex gap-1">
            <Button variant="outline" size="sm" aria-label={t('analysis.first')} disabled={atStart} onClick={() => goTo(ROOT)}>«</Button>
            <Button variant="outline" size="sm" aria-label={t('analysis.previous')} disabled={atStart} onClick={() => goTo(stepFrom(tree, cursor, 'previous'))}>‹</Button>
            <Button variant="outline" size="sm" aria-label={t('analysis.next')} disabled={atEnd} onClick={() => goTo(stepFrom(tree, cursor, 'next'))}>›</Button>
            <Button variant="outline" size="sm" aria-label={t('analysis.last')} disabled={atEnd} onClick={() => goTo(stepFrom(tree, cursor, 'last'))}>»</Button>
          </div>
        </section>

        <section className="flex flex-col items-start gap-2 rounded-lg border p-4 text-sm">
          <p className="text-muted-foreground">{atStart ? t('repertoire.tryOut.applyNothing') : t('repertoire.tryOut.applyHint', { line: lineText(tree, cursor) })}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={atStart || importMoves.isPending} onClick={onApply}>{t('repertoire.tryOut.apply')}</Button>
            <Button size="sm" variant="outline" onClick={() => void onEnd()}>{t('repertoire.tryOut.end')}</Button>
          </div>
          {importMoves.isError ? <p role="alert" className="text-destructive">{t('repertoire.saveError')}</p> : null}
        </section>

        <section className="rounded-lg border p-4 text-sm" data-testid="try-out-engine">
          <div className="flex items-center justify-between gap-2">
            <Button variant="outline" size="sm" onClick={() => setEngineOn((on) => !on)}>{engineOn ? t('analysis.engineOff') : t('analysis.engineOn')}</Button>
            {engineOn ? (
              <span className="text-xs text-muted-foreground">{analysis.status === 'running' && analysis.info ? t('analysis.depth', { depth: analysis.info.depth }) : t(`analysis.status.${analysis.status}`)}</span>
            ) : null}
          </div>
          {engineOn ? (
            <>
              <p className="mt-2 font-mono text-xl font-semibold" data-testid="try-out-score">{score ? formatScore(score) : '–'}</p>
              <p className="min-h-5" data-testid="try-out-line">{best.join(' ')}</p>
            </>
          ) : null}
        </section>
      </aside>
    </div>
  )
}
