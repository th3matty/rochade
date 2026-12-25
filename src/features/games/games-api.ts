import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Color } from '@/features/board/position'
import { requireSupabase } from '@/lib/supabase'
import { colorByName, parseNames, readPlayerNames } from './my-color'
import type { PlyEval, ReviewSummary } from '@/features/analysis/review'
import { readPgnGames, type ImportFailure, type ImportGame } from './pgn-import'

/** The games table: listing, opening one game, importing PGN. */

export type GameSource = 'paste' | 'file' | 'chesscom' | 'lichess'

export type GameListItem = {
  id: string
  white: string | null
  black: string | null
  result: string | null
  played_at: string | null
  eco: string | null
  opening: string | null
  ecoUrl: string | null
}

/** Which side of a game was yours. Null: not known yet, so it may be worked out from the player names. */
export type MySide = Color | 'neither'

/** `own_pgn` is the game with the variations added in the viewer; null while there are none. */
export type StoredGame = { id: string; pgn: string; white: string | null; black: string | null; my_color: MySide | null; own_pgn: string | null }

export type ImportOutcome = {
  imported: number
  /** Already in the library, or repeated within the input. */
  duplicates: number
  failures: ImportFailure[]
}

// Supabase returns at most 1000 rows per request by default.
const PAGE = 1000
const INSERT_BATCH = 200
const LIST_COLUMNS = 'id, white, black, result, played_at, eco, opening:headers->>Opening, ecoUrl:headers->>ECOUrl'

async function listGames(): Promise<GameListItem[]> {
  const games: GameListItem[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await requireSupabase()
      .from('games')
      .select(LIST_COLUMNS)
      .order('played_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw error
    games.push(...(data as unknown as GameListItem[]))
    if (data.length < PAGE) return games
  }
}

async function getGame(id: string): Promise<StoredGame | null> {
  const db = requireSupabase()
  const [game, own] = await Promise.all([
    db.from('games').select('id, pgn, white, black, my_color').eq('id', id).maybeSingle(),
    db.from('game_variations').select('pgn').eq('game_id', id).maybeSingle(),
  ])
  if (game.error) throw game.error
  if (!game.data) return null
  // The game opens without its variations rather than not at all.
  if (own.error) console.warn('The variations of the game could not be loaded.', own.error)
  return { ...(game.data as Omit<StoredGame, 'own_pgn'>), own_pgn: (own.data as { pgn: string } | null)?.pgn ?? null }
}

/** One save after the other, so that an earlier state never lands on top of a later one. */
let variationSaves: Promise<unknown> = Promise.resolve()

/** Keeps a library game with the variations added to it. */
export function useSaveVariations() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ gameId, pgn }: { gameId: string; pgn: string }) => {
      const save = variationSaves.then(async () => {
        const { error } = await requireSupabase().from('game_variations').upsert({ game_id: gameId, pgn, updated_at: new Date().toISOString() }, { onConflict: 'game_id' })
        if (error) throw error
      })
      variationSaves = save.catch(() => {})
      return save
    },
    // The viewer opens the game from here the next time.
    onSuccess: (_data, { gameId, pgn }) => queryClient.setQueryData<StoredGame | null>(['games', gameId], (game) => (game ? { ...game, own_pgn: pgn } : game)),
  })
}

/** Inserts the games and returns how many were new; games already stored are left untouched. */
async function insertGames(games: ImportGame[], source: GameSource): Promise<number> {
  let inserted = 0
  // Your side of each game, where one of the names from the Settings page is among the players.
  const names = parseNames(readPlayerNames())
  for (let from = 0; from < games.length; from += INSERT_BATCH) {
    const rows = games.slice(from, from + INSERT_BATCH).map((game) => ({
      source,
      my_color: colorByName(names, game.white, game.black),
      pgn: game.pgn,
      headers: game.headers,
      white: game.white,
      black: game.black,
      result: game.result,
      eco: game.eco,
      played_at: game.playedAt,
      pgn_hash: game.hash,
    }))
    const { data, error } = await requireSupabase()
      .from('games')
      .upsert(rows, { onConflict: 'user_id,pgn_hash', ignoreDuplicates: true })
      .select('id')
    if (error) throw error
    inserted += data.length
  }
  return inserted
}

async function importPgn({ text, source }: { text: string; source: GameSource }): Promise<ImportOutcome> {
  const read = await readPgnGames(text)
  const imported = await insertGames(read.games, source)
  return { imported, duplicates: read.duplicates + read.games.length - imported, failures: read.failures }
}

export function useGames() {
  return useQuery({ queryKey: ['games'], queryFn: listGames })
}

export function useStoredGame(id: string | undefined) {
  return useQuery({
    queryKey: ['games', id],
    queryFn: () => getGame(id!),
    enabled: id !== undefined,
    // A stored game does not change behind the viewer's back.
    staleTime: Infinity,
  })
}

export function useImportPgn() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: importPgn,
    onSuccess: (outcome) => {
      if (outcome.imported > 0) void queryClient.invalidateQueries({ queryKey: ['games'], exact: true })
    },
  })
}

export class NotAGame extends Error {}

/**
 * Stores one game read from a chess site like a game imported as PGN, with your side of it,
 * and returns its id in the library. A game already there is left as it is.
 */
async function keepGame({ pgn, source, myColor }: { pgn: string; source: GameSource; myColor: Color }): Promise<string> {
  const game = (await readPgnGames(pgn)).games.at(0)
  if (!game) throw new NotAGame()
  const db = requireSupabase()
  const row = { source, my_color: myColor, pgn: game.pgn, headers: game.headers, white: game.white, black: game.black, result: game.result, eco: game.eco, played_at: game.playedAt, pgn_hash: game.hash }
  const { error } = await db.from('games').upsert([row], { onConflict: 'user_id,pgn_hash', ignoreDuplicates: true })
  if (error) throw error
  const stored = await db.from('games').select('id').eq('pgn_hash', game.hash).limit(1).maybeSingle()
  if (stored.error) throw stored.error
  if (!stored.data) throw new Error('The game was not stored')
  return (stored.data as { id: string }).id
}

export function useKeepGame() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: keepGame,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['games'], exact: true }),
  })
}

export type StoredAnalysis = { engine: string; depth: number; evals: PlyEval[]; summary: ReviewSummary | null }

async function getAnalysis(gameId: string): Promise<StoredAnalysis | null> {
  const { data, error } = await requireSupabase()
    .from('game_analyses')
    .select('engine, depth, evals, summary')
    .eq('game_id', gameId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return data as StoredAnalysis | null
}

/** The latest stored review of a game; null when it has not been reviewed yet. */
export function useStoredAnalysis(gameId: string | undefined) {
  return useQuery({
    queryKey: ['games', gameId, 'analysis'],
    queryFn: () => getAnalysis(gameId!),
    enabled: gameId !== undefined,
    staleTime: Infinity,
  })
}

export function useSaveAnalysis() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ gameId, ...analysis }: StoredAnalysis & { gameId: string }) => {
      const { error } = await requireSupabase().from('game_analyses').insert({ game_id: gameId, ...analysis })
      if (error) throw error
    },
    onSuccess: (_data, { gameId, ...analysis }) => queryClient.setQueryData(['games', gameId, 'analysis'], analysis),
  })
}

/**
 * Removes a game from the library. The database removes what hangs on it: its review, and the
 * review cards made from its mistakes with their history.
 */
export function useDeleteGame() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await requireSupabase().from('games').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: (_data, id) => {
      queryClient.setQueryData<GameListItem[]>(['games'], (list) => list?.filter((game) => game.id !== id))
      // Null rather than removed: a viewer still showing the game does not ask for it again.
      queryClient.setQueryData<StoredGame | null>(['games', id], null)
      // The cards made from the game are gone with it.
      return queryClient.invalidateQueries({ queryKey: ['cards'] })
    },
  })
}

/** Postgres' code for a value that a check on the column refuses. */
const CHECK_VIOLATION = '23514'

/** Records which side of a game was yours, or that neither was. */
export function useSetMyColor() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, color }: { id: string; color: MySide }) => {
      let { error } = await requireSupabase().from('games').update({ my_color: color }).eq('id', id)
      // A database without the migration that allows "neither" refuses it; there it is stored
      // as empty, as it was before.
      if (error?.code === CHECK_VIOLATION && color === 'neither') {
        ;({ error } = await requireSupabase().from('games').update({ my_color: null }).eq('id', id))
      }
      if (error) throw error
    },
    onMutate: ({ id, color }) => {
      const before = queryClient.getQueryData<StoredGame | null>(['games', id])
      queryClient.setQueryData<StoredGame | null>(['games', id], (game) => (game ? { ...game, my_color: color } : game))
      return { before }
    },
    onError: (_error, { id }, context) => queryClient.setQueryData(['games', id], context?.before),
  })
}
