import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { ROOT } from '@/features/analysis/game-tree'
import { Board, type Arrow } from '@/features/board/board'
import { playMove, viewPosition, type PositionView, type PromotionPiece } from '@/features/board/position'
import { pathTo } from '@/features/repertoire/lines'
import { useRepertoireMoves, useRepertoires } from '@/features/repertoire/repertoire-api'
import { buildRepertoireTree, isOwnMove, lineText, nextLesson } from '@/features/repertoire/repertoire-tree'
import { useCreateCards, useLearnedRefs, type NewCard } from '@/features/training/cards-api'

export const Route = createFileRoute('/_app/repertoire/$id_/learn')({
  // `line` is the last move of the line to learn first, as the Today page links to it.
  validateSearch: (search: Record<string, unknown>): { line?: string } => (typeof search.line === 'string' && search.line ? { line: search.line } : {}),
  component: Learn,
})

const NO_ROWS: never[] = []
/** Pause before the opponent's move is played, so it can be followed. */
const REPLY_DELAY = 600

function Learn() {
  const { t } = useTranslation()
  const { id } = Route.useParams()
  const { line } = Route.useSearch()
  const repertoires = useRepertoires()
  const repertoire = repertoires.data?.find((item) => item.id === id)
  const moves = useRepertoireMoves(id)
  const learned = useLearnedRefs()
  const createCards = useCreateCards()
  const built = useMemo(() => buildRepertoireTree(moves.data ?? NO_ROWS), [moves.data])
  const { tree, rowIds } = built

  /** The line being walked and how many of its moves are on the board; null between lines. */
  const [lesson, setLesson] = useState<{ path: number[]; step: number } | null>(null)
  const [wrong, setWrong] = useState(false)
  const [resetKey, setResetKey] = useState(0)
  const [added, setAdded] = useState<number | null>(null)

  const color = repertoire?.color ?? 'white'
  const upcoming = useMemo(() => {
    if (!learned.data) return null
    // The line asked for comes first, as long as it holds an own move without a card.
    const asked = line ? pathTo(built, line) : null
    if (asked?.some((nodeId) => isOwnMove(tree.nodes[nodeId], color) && !learned.data.has(rowIds[nodeId]!))) return asked
    return nextLesson(built, color, learned.data)
  }, [built, tree, rowIds, color, learned.data, line])
  const remaining = useMemo(() => {
    if (!learned.data) return 0
    return tree.nodes.filter((node) => isOwnMove(node, color) && !learned.data.has(rowIds[node.id]!)).length
  }, [tree, rowIds, color, learned.data])

  const at = lesson && lesson.step > 0 ? lesson.path[lesson.step - 1] : ROOT
  const node = tree.nodes[at] ?? tree.nodes[ROOT]
  const next = lesson && lesson.step < lesson.path.length ? tree.nodes[lesson.path[lesson.step]] : null
  // Moves you already have a card for are played for you, like the opponent's; only new ones are asked.
  const yourTurn = next !== null && isOwnMove(next, color) && !learned.data?.has(rowIds[next.id]!)
  const finished = lesson !== null && next === null
  const view = useMemo(() => viewPosition(node.fen) as PositionView, [node.fen])
  const lastMove = useMemo<[string, string] | undefined>(
    () => (node.from && node.to ? [node.from, node.to] : undefined),
    [node.from, node.to],
  )
  const arrows = useMemo<Arrow[]>(() => (yourTurn && next?.from && next.to ? [{ from: next.from, to: next.to }] : []), [yourTurn, next])

  // The opponent's moves and your known ones are played for you.
  useEffect(() => {
    if (!lesson || !next || yourTurn) return
    const timer = setTimeout(() => setLesson({ path: lesson.path, step: lesson.step + 1 }), REPLY_DELAY)
    return () => clearTimeout(timer)
  }, [lesson, next, yourTurn])

  // At the end of the line, each of your moves in it that has no card yet gets one.
  useEffect(() => {
    if (!finished || !lesson || !learned.data || added !== null || createCards.isPending || createCards.isError) return
    const cards: NewCard[] = []
    for (const nodeId of lesson.path) {
      const move = tree.nodes[nodeId]
      const ref = rowIds[nodeId]!
      if (!isOwnMove(move, color) || learned.data.has(ref)) continue
      const before = tree.nodes[move.parent ?? ROOT]
      const lead = before.parent !== null ? tree.nodes[before.parent] : null
      cards.push({
        ref_id: ref,
        fen: before.fen,
        answer: move.san!,
        lead_fen: lead ? lead.fen : null,
        lead_uci: lead && before.from && before.to ? `${before.from}${before.to}` : null,
      })
    }
    createCards.mutate(cards, { onSuccess: () => setAdded(cards.length) })
  }, [finished, lesson, learned.data, added, createCards, tree, rowIds, color])

  function onMove(from: string, to: string, promotion?: PromotionPiece) {
    if (!lesson || !next || !yourTurn) return
    if (playMove(node.fen, from, to, promotion)?.san === next.san) {
      setWrong(false)
      setLesson({ path: lesson.path, step: lesson.step + 1 })
    } else {
      setWrong(true)
      setResetKey((key) => key + 1)
    }
  }

  function start() {
    if (!upcoming) return
    setAdded(null)
    setWrong(false)
    createCards.reset()
    setLesson({ path: upcoming, step: 0 })
  }

  if (repertoires.isPending || moves.isPending || learned.isPending) return <p className="text-sm text-muted-foreground">{t('repertoire.loading')}</p>
  if (repertoires.isError || moves.isError || learned.isError) return <p role="alert" className="text-sm text-destructive">{t('repertoire.loadError')}</p>
  if (!repertoire) return <p role="alert" className="text-sm text-destructive">{t('repertoire.notFound')}</p>

  const comment = yourTurn ? next?.comments.join(' ') : node.comments.join(' ')

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4 lg:flex-row lg:gap-6">
      <div className="w-full max-w-[560px] self-center lg:self-start">
        <Board
          fen={view.fen}
          orientation={color}
          turn={view.turn}
          inCheck={view.inCheck}
          dests={yourTurn ? view.dests : new Map()}
          lastMove={lastMove}
          arrows={arrows}
          shapes={built.rows[at]?.shapes}
          resetKey={resetKey}
          onMove={onMove}
        />
      </div>

      <aside className="flex w-full min-w-0 flex-1 flex-col lg:min-w-64 gap-4">
        <div>
          <Link to="/repertoire/$id" params={{ id }} className="text-xs text-muted-foreground hover:underline">‹ {repertoire.name}</Link>
          <h1 className="text-xl font-semibold">{t('learn.title')}</h1>
        </div>

        <section className="flex flex-col gap-2 rounded-lg border p-4 text-sm" data-testid="learn">
          {lesson === null ? (
            upcoming ? (
              <>
                <p>{t('learn.remaining', { count: remaining })}</p>
                <p className="text-muted-foreground">{lineText(tree, upcoming.at(-1)!)}</p>
                <Button size="sm" className="self-start" onClick={start}>{t('learn.start')}</Button>
              </>
            ) : (
              <>
                <p>{tree.nodes.length > 1 ? t('learn.allLearned') : t('learn.empty')}</p>
                <Link to="/train" className="font-medium hover:underline">{t('learn.toTraining')} ›</Link>
              </>
            )
          ) : finished ? (
            <>
              <p className="font-medium">{t('learn.lineDone')}</p>
              <p className="text-muted-foreground">{lineText(tree, lesson.path.at(-1)!)}</p>
              {createCards.isError ? <p role="alert" className="text-destructive">{t('repertoire.saveError')}</p> : null}
              {added !== null ? <p>{t('learn.cardsAdded', { count: added })}</p> : null}
              {added !== null && upcoming ? (
                // Waits for the new cards to be known, so the same line is not offered again.
                <Button size="sm" className="self-start" disabled={learned.isFetching} onClick={start}>{t('learn.nextLine')}</Button>
              ) : added !== null ? (
                <>
                  <p>{t('learn.allLearned')}</p>
                  <Link to="/train" className="font-medium hover:underline">{t('learn.toTraining')} ›</Link>
                </>
              ) : null}
            </>
          ) : (
            <>
              <p className="text-muted-foreground">{lesson.step > 0 ? lineText(tree, at) : t('learn.startPosition')}</p>
              <p className="font-medium" role="status">
                {yourTurn ? t('learn.play', { move: next?.san }) : t('learn.opponent')}
              </p>
              {comment ? <p className="italic text-muted-foreground">{comment}</p> : null}
              {wrong ? <p role="alert" className="text-destructive">{t('learn.wrong')}</p> : null}
            </>
          )}
        </section>
      </aside>
    </div>
  )
}
