import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Board, type Arrow } from '@/features/board/board'
import { playMove, viewPosition, type PositionView, type PromotionPiece } from '@/features/board/position'
import { useDueCards, useOutboxCount, useReviewCard, type Card } from '@/features/training/cards-api'

export const Route = createFileRoute('/_app/train')({ component: Train })

/** How long the opponent's move and your correct answer stay on the board. */
const LEAD_DELAY = 500
const ANSWER_DELAY = 700

/** How each kind of card asks for its move, and what it says after a wrong one. */
const ASK = { repertoire: 'train.yourMove', exercise: 'train.bestMove', game: 'train.gameMove' } as const
const WRONG = { repertoire: 'train.wrong', exercise: 'train.wrongSolution', game: 'train.wrongGame' } as const

type Item = { card: Card; /** Already rated in this session; it only has to be answered correctly once more. */ retry: boolean }
type Phase = 'lead' | 'ask' | 'solved'

/** For an account without cards: where cards come from, with the way to each place. */
function NoCards() {
  const { t } = useTranslation()
  const sources = [
    { key: 'repertoire', to: '/repertoire' },
    { key: 'book', to: '/course' },
    { key: 'games', to: '/games', search: { tab: 'library' } },
  ] as const
  return (
    <section className="flex max-w-prose flex-col gap-2 text-sm" data-testid="train-empty">
      <p>{t('train.noCards')}</p>
      <ul className="flex flex-col gap-2">
        {sources.map(({ key, to, ...rest }) => (
          <li key={key} className="rounded-lg border p-3">
            <p className="font-medium">{t(`train.source.${key}.title`)}</p>
            <p className="text-muted-foreground">{t(`train.source.${key}.how`)}</p>
            <Link to={to} search={'search' in rest ? rest.search : undefined} className="font-medium hover:underline">{t(`train.source.${key}.link`)} ›</Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Train() {
  const { t, i18n } = useTranslation()
  const due = useDueCards()
  const reviewCard = useReviewCard()
  /** The session's cards; the first one is on the board. Null until the due cards have arrived. */
  const [queue, setQueue] = useState<Item[] | null>(null)
  const [phase, setPhase] = useState<Phase>('lead')
  const [missed, setMissed] = useState(false)
  const [resetKey, setResetKey] = useState(0)
  const [stats, setStats] = useState({ known: 0, missed: 0 })

  if (queue === null && due.data) setQueue(due.data.cards.map((card) => ({ card, retry: false })))
  const waiting = useOutboxCount()
  const offline = due.data?.offline ?? false

  const item = queue?.at(0)
  const card = item?.card
  const shown = card ? (phase === 'lead' && card.lead_fen ? card.lead_fen : phase === 'solved' ? solvedFen(card) : card.fen) : null
  const view = useMemo(() => (shown ? (viewPosition(shown) as PositionView) : null), [shown])
  const answer = useMemo(() => (card ? findAnswer(card) : null), [card])
  const lastMove = useMemo<[string, string] | undefined>(() => {
    if (!card) return undefined
    if (phase === 'solved' && answer) return [answer.from, answer.to]
    if (phase === 'ask' && card.lead_uci) return [card.lead_uci.slice(0, 2), card.lead_uci.slice(2, 4)]
    return undefined
  }, [card, phase, answer])
  const arrows = useMemo<Arrow[]>(() => (missed && phase === 'ask' && answer ? [answer] : []), [missed, phase, answer])

  // The opponent's move is played out first; after your answer the next card follows.
  useEffect(() => {
    if (!card) return
    if (phase === 'lead') {
      const timer = setTimeout(() => setPhase('ask'), card.lead_fen ? LEAD_DELAY : 0)
      return () => clearTimeout(timer)
    }
    if (phase === 'solved') {
      const timer = setTimeout(() => {
        setQueue((items) => {
          if (!items) return items
          const [first, ...rest] = items
          // A missed card comes back at the end of the session until it has been answered once.
          return missed ? [...rest, { card: first.card, retry: true }] : rest
        })
        setMissed(false)
        setPhase('lead')
      }, ANSWER_DELAY)
      return () => clearTimeout(timer)
    }
  }, [card, phase, missed])

  function onMove(from: string, to: string, promotion?: PromotionPiece) {
    if (!item || !card || phase !== 'ask') return
    const correct = playMove(card.fen, from, to, promotion)?.san === card.answer
    if (!item.retry && !missed) {
      // Only the first attempt counts for the schedule.
      reviewCard.mutate({ card, rating: correct ? 'good' : 'again' })
      setStats((now) => (correct ? { ...now, known: now.known + 1 } : { ...now, missed: now.missed + 1 }))
    }
    if (correct) {
      setPhase('solved')
    } else {
      setMissed(true)
      setResetKey((key) => key + 1)
    }
  }

  if (due.isPending) return <p className="text-sm text-muted-foreground">{t('train.loading')}</p>
  if (due.isError) return <p role="alert" className="text-sm text-destructive">{t(navigator.onLine ? 'train.loadError' : 'train.noCopy')}</p>

  if (!card || !view) {
    const reviewed = stats.known + stats.missed
    return (
      <div className="mx-auto flex max-w-5xl flex-col gap-2" data-testid="train-done">
        <h1 className="text-xl font-semibold">{t('train.title')}</h1>
        {reviewed > 0 ? (
          <>
            <p className="text-sm">{t('train.done', { count: reviewed })}</p>
            <p className="text-sm text-muted-foreground">{t('train.result', stats)}</p>
          </>
        ) : due.data.hasCards === false ? (
          <NoCards />
        ) : (
          <p className="text-sm" data-testid="train-ahead">
            {t('train.nothingDue')}{' '}
            {due.data.next
              ? t('train.nextDue', { when: new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(due.data.next)) })
              : due.data.hasCards
                ? t('train.nothingSoon')
                : null}
          </p>
        )}
        {waiting > 0 ? <p className="text-sm text-muted-foreground" data-testid="train-waiting">{t('train.waiting', { count: waiting })}</p> : null}
        {due.data.hasCards === false ? null : <Link to="/repertoire" className="text-sm font-medium hover:underline">{t('train.toRepertoire')} ›</Link>}
      </div>
    )
  }

  // You are to move in the card's position, so that side sits at the bottom.
  const side = card.fen.split(' ')[1] === 'b' ? 'black' : 'white'
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4 lg:flex-row lg:gap-6">
      <div className="w-full max-w-[560px] self-center lg:self-start">
        <Board
          fen={view.fen}
          orientation={side}
          turn={view.turn}
          inCheck={view.inCheck}
          dests={phase === 'ask' ? view.dests : new Map()}
          lastMove={lastMove}
          arrows={arrows}
          resetKey={resetKey}
          onMove={onMove}
        />
      </div>
      <aside className="flex w-full min-w-0 flex-1 flex-col lg:min-w-64 gap-4">
        <h1 className="text-xl font-semibold">{t('train.title')}</h1>
        <section className="flex flex-col gap-2 rounded-lg border p-4 text-sm" data-testid="train">
          <p className="text-muted-foreground">{t('train.left', { count: queue?.length ?? 0 })}</p>
          <p className="font-medium" role="status">
            {phase === 'solved' ? t('train.correct') : t(`${ASK[card.kind]}.${side}`)}
          </p>
          {missed && phase === 'ask' ? <p role="alert" className="text-destructive">{t(WRONG[card.kind], { move: card.answer })}</p> : null}
          {offline ? <p className="text-muted-foreground" data-testid="train-offline">{t('train.offline')}</p> : null}
          {reviewCard.isError ? <p role="alert" className="text-destructive">{t('train.saveError')}</p> : null}
        </section>
      </aside>
    </div>
  )
}

/** The answer's squares, found by trying the legal moves of the position. */
function findAnswer(card: Card): Arrow | null {
  const view = viewPosition(card.fen)
  if (!view) return null
  for (const [from, targets] of view.dests) {
    for (const to of targets) {
      for (const promotion of ['queen', 'knight', 'rook', 'bishop'] as const) {
        if (playMove(card.fen, from, to, promotion)?.san === card.answer) return { from, to }
      }
    }
  }
  return null
}

function solvedFen(card: Card): string {
  const answer = findAnswer(card)
  if (!answer) return card.fen
  for (const promotion of ['queen', 'knight', 'rook', 'bishop'] as const) {
    const played = playMove(card.fen, answer.from, answer.to, promotion)
    if (played?.san === card.answer) return played.fen
  }
  return card.fen
}
