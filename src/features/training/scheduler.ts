import { createEmptyCard, fsrs, Rating as FsrsRating, type Card, type Grade } from 'ts-fsrs'

/** Spaced repetition with FSRS. Card state travels as plain values that fit the cards table. */

export type CardState = {
  /** ISO timestamp. */
  due: string
  stability: number
  difficulty: number
  scheduled_days: number
  learning_steps: number
  /** 0 new, 1 learning, 2 review, 3 relearning. */
  state: number
  reps: number
  lapses: number
  last_review: string | null
}

export type Rating = 'again' | 'hard' | 'good' | 'easy'

export type ReviewLog = { rating: number; reviewed_at: string; elapsed_days: number }

const GRADES: Record<Rating, Grade> = {
  again: FsrsRating.Again,
  hard: FsrsRating.Hard,
  good: FsrsRating.Good,
  easy: FsrsRating.Easy,
}

/**
 * Without the short steps of minutes: a card that was answered goes away for days at once. A
 * training session itself asks a missed card again until it is answered.
 */
const scheduler = fsrs({ enable_short_term: false })
const DAY = 24 * 60 * 60 * 1000

function toState(card: Card): CardState {
  return {
    due: new Date(card.due).toISOString(),
    stability: card.stability,
    difficulty: card.difficulty,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps,
    state: card.state,
    reps: card.reps,
    lapses: card.lapses,
    last_review: card.last_review ? new Date(card.last_review).toISOString() : null,
  }
}

/** A card that has never been reviewed; it is due at once. */
export function newCardState(now: Date): CardState {
  return toState(createEmptyCard(now))
}

/** The card after a review at `now`, and the log entry for it. */
export function review(card: CardState, rating: Rating, now: Date): { card: CardState; log: ReviewLog } {
  const current = {
    ...card,
    due: new Date(card.due),
    last_review: card.last_review ? new Date(card.last_review) : undefined,
  } as Card
  const next = scheduler.next(current, now, GRADES[rating])
  const elapsed = card.last_review ? (now.getTime() - new Date(card.last_review).getTime()) / DAY : 0
  return {
    card: toState(next.card),
    log: { rating: GRADES[rating], reviewed_at: now.toISOString(), elapsed_days: Math.max(0, elapsed) },
  }
}
