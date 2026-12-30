import { createFileRoute, Link } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { LightbulbIcon } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Board, type Arrow } from '@/features/board/board'
import { playMove, viewPosition, type PositionView, type PromotionPiece, type Shape } from '@/features/board/position'
import { Button } from '@/components/ui/button'
import { readPart, type TrainingPart } from '@/features/training/part'
import { fetchCardWithGame, SESSION_SIZE, useDueCards, useOutboxCount, useReviewCard, type Card } from '@/features/training/cards-api'

export const Route = createFileRoute('/_app/train')({
  // ?card=<id> trains one card on its own, as the game lines link to it.
  // ?part=<key> trains the due cards of one opening or line, as the Today page links to it.
  validateSearch: (search: Record<string, unknown>): { card?: string; part?: string } => ({
    ...(typeof search.card === 'string' && search.card ? { card: search.card } : {}),
    ...(typeof search.part === 'string' && search.part ? { part: search.part } : {}),
  }),
  component: Train,
})

/** How long the opponent's move stays on the board before it is your turn. */
const LEAD_DELAY = 500
/** After so many wrong tries the light bulb offers help: first the piece, then the move. */
const TRIES_BEFORE_HINT = 2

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

type Item = { card: Card; /** Already rated in this session; it only has to be answered correctly once more. */ retry: boolean; /** Not due: trained without touching its schedule. */ practice?: boolean }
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
  const { card, part } = Route.useSearch()
  // A part this tab no longer holds (the address was opened elsewhere) trains everything.
  const held = useMemo(() => readPart(part), [part])
  return <Session key={`${card ?? ''}|${part ?? ''}`} cardId={card} part={card === undefined ? held : null} />
}

function Session({ cardId, part }: { cardId?: string; part: TrainingPart | null }) {
  const { t, i18n } = useTranslation()
  const due = useDueCards()
  /** The card asked for by its id and the other cards of its game; a session of its own. */
  const single = useQuery({ queryKey: ['cards', 'one', cardId], queryFn: () => fetchCardWithGame(cardId!), enabled: cardId !== undefined, staleTime: Infinity, gcTime: 0 })
  const reviewCard = useReviewCard()
  const queryClient = useQueryClient()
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
  /** Wrong tries on the card on the board, and how much help was asked for: 1 marks the piece, 2 shows the move. */
  const [tries, setTries] = useState(0)
  const [hint, setHint] = useState<0 | 1 | 2>(0)

  /** With a part, only the cards of its repertoire moves count; the choice of kinds is not offered then. */
  const only = useMemo(() => (part ? new Set(part.refs) : null), [part])
  const within = (card: Card) => only === null || (card.kind === 'repertoire' && only.has(card.ref_id))
  const session = (kind: Choice, cards: Card[]) => cards.filter((card) => within(card) && (only !== null || takes(kind, card)) && !rated.has(card.id)).slice(0, SESSION_SIZE).map((card) => ({ card, retry: false }))
  if (queue === null && cardId !== undefined) {
    // A card that is not due is only practised: its schedule stays as it is.
    if (single.data !== undefined) setQueue(single.data.map(({ card, due }) => ({ card, retry: !due, practice: !due })))
  } else if (queue === null && due.data) setQueue(session(choice, due.data.cards))
  const open = cardId !== undefined ? [] : (due.data?.cards ?? []).filter((card) => within(card) && !rated.has(card.id))

  function choose(next: Choice) {
    localStorage.setItem(CHOICE_KEY, next)
    setChoice(next)
    setQueue(session(next, due.data?.cards ?? []))
    setMissed(false)
    setTries(0)
    setHint(0)
    setPhase('lead')
  }
  const chooser = part ? (
    <p className="text-sm" data-testid="train-part">
      {t('train.part', { label: part.label })}{' '}
      {/* The cards are read again: the ones just reviewed are no longer due. */}
      <Link to="/train" className="font-medium hover:underline" onClick={() => queryClient.removeQueries({ queryKey: ['cards', 'due'] })}>{t('train.partAll')} ›</Link>
    </p>
  ) : open.length === 0 ? null : (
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
  const arrows = useMemo<Arrow[]>(() => (hint === 2 && phase === 'ask' && answer ? [answer] : []), [hint, phase, answer])
  const shapes = useMemo<Shape[]>(() => (hint === 1 && phase === 'ask' && answer ? [{ orig: answer.from, brush: 'green' }] : []), [hint, phase, answer])

  // The opponent's move is played out first.
  useEffect(() => {
    if (!card || phase !== 'lead') return
    const timer = setTimeout(() => setPhase('ask'), card.lead_fen ? LEAD_DELAY : 0)
    return () => clearTimeout(timer)
  }, [card, phase])

  /** The next card comes when it is asked for, after the answer or after the solution was shown. */
  function next() {
    setQueue((items) => {
      if (!items) return items
      const [first, ...rest] = items
      // A missed card comes back at the end of the session until it has been answered once.
      return missed ? [...rest, { card: first.card, retry: true }] : rest
    })
    setMissed(false)
    setTries(0)
    setHint(0)
    setPhase('lead')
  }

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
      setTries((count) => count + 1)
      setResetKey((key) => key + 1)
    }
  }

  if (due.isPending || (cardId !== undefined && single.isPending)) return <p className="text-sm text-muted-foreground">{t('train.loading')}</p>
  if (due.isError || single.isError) return <p role="alert" className="text-sm text-destructive">{t(navigator.onLine ? 'train.loadError' : 'train.noCopy')}</p>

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
        ) : cardId !== undefined ? null : chooser ? (
          <p className="text-sm" data-testid="train-none">{t(part ? 'train.partNone' : 'train.choice.none')}</p>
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
        {cardId !== undefined ? <Link to="/games" className="text-sm font-medium hover:underline">{t('settings.sites.toGames')} ›</Link> : due.data.hasCards === false ? null : <Link to="/repertoire" className="text-sm font-medium hover:underline">{t('train.toRepertoire')} ›</Link>}
      </div>
    )
  }

  // Two numbers, by the rule of the choice above: the cards not yet answered in this session,
  // and the missed ones that come back until they have been answered once.
  const left = (queue ?? []).filter((entry) => !rated.has(entry.card.id)).length
  const again = (queue ?? []).filter((entry, index) => rated.has(entry.card.id) && (entry.retry || (index === 0 && missed))).length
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
          shapes={shapes}
          resetKey={resetKey}
          onMove={onMove}
        />
      </div>
      <aside className="flex w-full min-w-0 flex-1 flex-col lg:min-w-64 gap-4">
        <h1 className="text-xl font-semibold">{t('train.title')}</h1>
        {chooser}
        <section className="flex flex-col gap-2 rounded-lg border p-4 text-sm" data-testid="train">
          <p className="text-muted-foreground" data-testid="train-left">
            {left === 0 && again > 0 ? t('train.againOnly', { count: again }) : again > 0 ? `${t('train.left', { count: left })}, ${t('train.again', { count: again })}` : t('train.left', { count: left })}
          </p>
          <p className="font-medium" role="status">
            {phase === 'solved' ? (other ? t('train.alsoGood', { move: card.answer }) : t('train.correct')) : t(`${ASK[card.kind]}.${side}`)}
          </p>
          {tries > 0 && phase === 'ask' ? <p role="alert" className="text-destructive">{hint === 2 ? t(WRONG[card.kind], { move: card.answer }) : t('train.tryAgain')}</p> : null}
          {item?.practice ? <p className="text-muted-foreground">{t('train.practice')}</p> : null}
          <div className="flex flex-wrap items-center gap-2 empty:hidden">
            {phase === 'ask' && tries >= TRIES_BEFORE_HINT && hint < 2 ? (
              <Button variant="outline" size="sm" aria-label={t(hint === 0 ? 'train.hintPiece' : 'train.hintSolution')} title={t(hint === 0 ? 'train.hintPiece' : 'train.hintSolution')} onClick={() => setHint(hint === 0 ? 1 : 2)}>
                <LightbulbIcon className="size-4" aria-hidden />
              </Button>
            ) : null}
            {phase === 'solved' || hint === 2 ? (
              <Button size="sm" autoFocus onClick={next}>{t('train.next')}</Button>
            ) : null}
          </div>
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
