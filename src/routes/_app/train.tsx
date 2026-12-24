import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Board, type Arrow } from '@/features/board/board'
import { playMove, viewPosition, type PositionView, type PromotionPiece } from '@/features/board/position'
import { Button } from '@/components/ui/button'
import { SESSION_SIZE, useDueCards, useOutboxCount, useReviewCard, type Card } from '@/features/training/cards-api'

export const Route = createFileRoute('/_app/train')({ component: Train })

/** How long the opponent's move and your correct answer stay on the board. */
const LEAD_DELAY = 500
const ANSWER_DELAY = 700

/** How each kind of card asks for its move, and what it says after a wrong one. */
const ASK = { repertoire: 'train.yourMove', exercise: 'train.bestMove', game: 'train.gameMove' } as const
const WRONG = { repertoire: 'train.wrong', exercise: 'train.wrongSolution', game: 'train.wrongGame' } as const

/** Which cards a session takes. Missed book exercises are part of "all" only. */
const CHOICES = ['all', 'repertoire', 'game'] as const
type Choice = (typeof CHOICES)[number]
const CHOICE_KEY = 'rochade.train.choice'
const SITE = { chesscom: 'Chess.com', lichess: 'Lichess' } as const

function readChoice(): Choice {
  const stored = localStorage.getItem(CHOICE_KEY)
  return CHOICES.find((choice) => choice === stored) ?? 'all'
}

const takes = (choice: Choice, card: Card) => choice === 'all' || card.kind === choice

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
  /** The choice holds for the session and is remembered on this device. */
  const [choice, setChoice] = useState<Choice>(readChoice)
  /** Cards rated in this session; they do not come back when the choice changes. */
  const [rated, setRated] = useState<Set<string>>(() => new Set())
  /** The card answered last, when it came from a game: the line under the next card names that game. */
  const [last, setLast] = useState<Card | null>(null)
  /** The answer just given was not the engine's first choice but as good. */
  const [other, setOther] = useState(false)

  const session = (kind: Choice, cards: Card[]) => cards.filter((card) => takes(kind, card) && !rated.has(card.id)).slice(0, SESSION_SIZE).map((card) => ({ card, retry: false }))
  if (queue === null && due.data) setQueue(session(choice, due.data.cards))
  const open = (due.data?.cards ?? []).filter((card) => !rated.has(card.id))

  function choose(next: Choice) {
    localStorage.setItem(CHOICE_KEY, next)
    setChoice(next)
    setQueue(session(next, due.data?.cards ?? []))
    setMissed(false)
    setPhase('lead')
  }
  const chooser =
    open.length === 0 ? null : (
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('train.choice.label')}>
        {CHOICES.map((option) => (
          <Button key={option} type="button" role="radio" aria-checked={choice === option} size="sm" variant={choice === option ? 'default' : 'outline'} onClick={() => choose(option)}>
            {t(`train.choice.${option}`, { count: open.filter((card) => takes(option, card)).length })}
          </Button>
        ))}
      </div>
    )
  const origin = !last ? null : last.game ? (
    <p className="text-sm text-muted-foreground" data-testid="train-origin">
      <a href={last.game.url} target="_blank" rel="noopener noreferrer" className="hover:underline">
        {t('train.lastFrom', { date: new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(last.game.at)), site: SITE[last.game.site] })} ›
      </a>
    </p>
  ) : last.game_id ? (
    <p className="text-sm text-muted-foreground" data-testid="train-origin">
      <Link to="/analysis" search={{ game: last.game_id }} className="hover:underline">{t('train.lastFromLibrary')} ›</Link>
    </p>
  ) : null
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
    const san = playMove(card.fen, from, to, promotion)?.san
    // A card from a game also accepts the moves about as good as the engine's first choice.
    const correct = san !== undefined && (san === card.answer || (card.also ?? []).includes(san))
    setOther(correct && san !== card.answer)
    if (!item.retry && !missed) {
      // Only the first attempt counts for the schedule.
      reviewCard.mutate({ card, rating: correct ? 'good' : 'again' })
      setRated((ids) => new Set(ids).add(card.id))
      setStats((now) => (correct ? { ...now, known: now.known + 1 } : { ...now, missed: now.missed + 1 }))
    }
    if (correct) {
      setLast(card.kind === 'game' ? card : null)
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
        {chooser}
        {reviewed > 0 ? (
          <>
            <p className="text-sm">{t('train.done', { count: reviewed })}</p>
            <p className="text-sm text-muted-foreground">{t('train.result', stats)}</p>
          </>
        ) : chooser ? (
          <p className="text-sm" data-testid="train-none">{t('train.choice.none')}</p>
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
        {origin}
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
        {chooser}
        <section className="flex flex-col gap-2 rounded-lg border p-4 text-sm" data-testid="train">
          <p className="text-muted-foreground">{t('train.left', { count: queue?.length ?? 0 })}</p>
          <p className="font-medium" role="status">
            {phase === 'solved' ? (other ? t('train.alsoGood', { move: card.answer }) : t('train.correct')) : card.kind === 'game' && card.played ? t('train.playedHere', { move: card.played }) : t(`${ASK[card.kind]}.${side}`)}
          </p>
          {missed && phase === 'ask' ? <p role="alert" className="text-destructive">{t(WRONG[card.kind], { move: card.answer })}</p> : null}
          {offline ? <p className="text-muted-foreground" data-testid="train-offline">{t('train.offline')}</p> : null}
          {reviewCard.isError ? <p role="alert" className="text-destructive">{t('train.saveError')}</p> : null}
        </section>
        {origin}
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
