import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { requireSupabase } from '@/lib/supabase'
import { newCardState, review, type CardState, type Rating } from './scheduler'

/** The cards and review_logs tables. */

export type Card = CardState & {
  id: string
  ref_id: string
  /** The position to solve. */
  fen: string
  /** The move that solves it, in SAN. */
  answer: string
  /** The position before the opponent's last move, and that move in UCI. */
  lead_fen: string | null
  lead_uci: string | null
}

export type NewCard = Pick<Card, 'ref_id' | 'fen' | 'answer' | 'lead_fen' | 'lead_uci'>

const CARD_COLUMNS =
  'id, ref_id, fen, answer, lead_fen, lead_uci, due, stability, difficulty, scheduled_days, learning_steps, state, reps, lapses, last_review'
// Supabase returns at most 1000 rows per request by default.
const PAGE = 1000
/** More than one sitting needs; the rest is due again when the page is opened next. */
const SESSION_SIZE = 200

async function learnedRefs(): Promise<Set<string>> {
  const refs = new Set<string>()
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await requireSupabase()
      .from('cards')
      .select('ref_id')
      .eq('kind', 'repertoire')
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw error
    for (const row of data as { ref_id: string }[]) refs.add(row.ref_id)
    if (data.length < PAGE) return refs
  }
}

/** Ids of the repertoire moves that already have a card. */
export function useLearnedRefs() {
  return useQuery({ queryKey: ['cards', 'refs'], queryFn: learnedRefs })
}

export function useCreateCards() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (cards: NewCard[]) => {
      const now = new Date()
      const rows = cards.map((card) => ({ kind: 'repertoire', ...card, ...newCardState(now) }))
      const { error } = await requireSupabase().from('cards').upsert(rows, { onConflict: 'user_id,kind,ref_id', ignoreDuplicates: true })
      if (error) throw error
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['cards'] }),
  })
}

/** The cards that are due now, oldest first. */
export function useDueCards() {
  return useQuery({
    queryKey: ['cards', 'due'],
    queryFn: async () => {
      const { data, error } = await requireSupabase()
        .from('cards')
        .select(CARD_COLUMNS)
        .lte('due', new Date().toISOString())
        .order('due')
        .limit(SESSION_SIZE)
      if (error) throw error
      return data as Card[]
    },
    // A training session works on the cards it started with.
    staleTime: Infinity,
    gcTime: 0,
  })
}

export function useDueCount() {
  return useQuery({
    queryKey: ['cards', 'count'],
    queryFn: async () => {
      const { count, error } = await requireSupabase()
        .from('cards')
        .select('id', { count: 'exact', head: true })
        .lte('due', new Date().toISOString())
      if (error) throw error
      return count ?? 0
    },
  })
}

/** Reschedules a card after a review and writes the log entry. */
export function useReviewCard() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ card, rating }: { card: Card; rating: Rating }) => {
      const { id, ref_id: _ref, fen: _fen, answer: _answer, lead_fen: _leadFen, lead_uci: _leadUci, ...state } = card
      const next = review(state, rating, new Date())
      const supabase = requireSupabase()
      const updated = await supabase.from('cards').update(next.card).eq('id', id)
      if (updated.error) throw updated.error
      const logged = await supabase.from('review_logs').insert({ card_id: id, ...next.log })
      if (logged.error) throw logged.error
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['cards', 'count'] }),
  })
}
