import type { QueryClient } from '@tanstack/react-query'
import { findAlsoGood } from '@/features/analysis/also-good'
import { positionRef } from '@/features/online-games/game-cards'
import { addGameCards } from '@/features/online-games/online-games-api'
import { listMoves, listRepertoires, type Repertoire } from '@/features/repertoire/repertoire-api'
import { requireSupabase } from '@/lib/supabase'
import { stepSan, stepsOf, type Ground } from './ground'
import { bestAddition, planAddition } from './repertoire-plan'

/** What one click does with a position where the usual move loses ground. */

/**
 * Adds the better move to a repertoire of the position's colour: the one that has the position,
 * else the one that follows the moves to it the furthest, with the moves it lacks; a first
 * repertoire of that colour is made as `name` when there is none. Returns the repertoire and
 * how many moves were added: none when it had the move.
 */
export async function addToRepertoire(queryClient: QueryClient, ground: Ground, name: string): Promise<{ repertoire: Repertoire; added: number }> {
  const supabase = requireSupabase()
  const mine = (await queryClient.fetchQuery({ queryKey: ['repertoires'], queryFn: listRepertoires })).filter((item) => item.color === ground.color)
  const plans = []
  for (const repertoire of mine) {
    const addition = planAddition(await queryClient.fetchQuery({ queryKey: ['repertoires', repertoire.id, 'moves'], queryFn: () => listMoves(repertoire.id) }), ground.row[0], ground.better, () => crypto.randomUUID())
    if (addition) plans.push({ repertoire, addition })
  }
  let plan = bestAddition(plans)
  if (!plan) {
    const addition = planAddition([], ground.row[0], ground.better, () => crypto.randomUUID())
    if (!addition) throw new Error('The move cannot be played')
    const { data, error } = await supabase.from('repertoires').insert({ name, color: ground.color }).select('id, color, name').single()
    if (error) throw error
    plan = { repertoire: data as Repertoire, addition }
  }
  const { repertoire, addition } = plan
  if (addition.rows.length > 0) {
    const { error } = await supabase.from('repertoire_moves').insert(addition.rows.map((row) => ({ repertoire_id: repertoire.id, ...row })))
    if (error) throw error
  }
  await queryClient.invalidateQueries({ queryKey: ['repertoires'] })
  return { repertoire, added: addition.rows.length }
}

/**
 * Makes a training card of the position: the better move is the answer, the usual move the one
 * played instead. It counts among the cards from online games. Returns false when the position
 * has a card already.
 */
export async function makeGroundCard(queryClient: QueryClient, ground: Ground): Promise<boolean> {
  const answer = stepSan(ground.fen, ground.better)?.san
  const played = stepSan(ground.fen, ground.usual[0])?.san
  if (!answer || !played) throw new Error('The move cannot be played')
  // The opponent's move before the position, so that training can play it out.
  const lead = stepsOf(ground.row[0])?.at(-1)
  // The moves about as good as the answer are accepted in training; without the engine the card is made without them.
  const also = await findAlsoGood(ground.fen, answer, played).catch(() => [])
  const { added } = await addGameCards([{ ref_id: await positionRef(ground.epd), fen: ground.fen, answer, played, ...(also.length > 0 ? { also } : {}), lead_fen: lead?.fen ?? null, lead_uci: lead?.uci ?? null }])
  if (added > 0) await queryClient.invalidateQueries({ queryKey: ['cards'] })
  return added > 0
}
