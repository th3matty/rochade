import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Color } from '@/features/board/position'
import { requireSupabase } from '@/lib/supabase'
import { buildBook, type RepertoireBook } from './repertoire-check'
import type { ImportRow, MoveRow, NewMove } from './repertoire-tree'

/** The repertoires and repertoire_moves tables. */

export type Repertoire = { id: string; color: Color; name: string }

const MOVE_COLUMNS = 'id, parent_id, san, uci, from_epd, to_epd, comment, nags, shapes, sort, created_at'
const INSERT_BATCH = 500
// Supabase returns at most 1000 rows per request by default.
const PAGE = 1000

export async function listRepertoires(): Promise<Repertoire[]> {
  const { data, error } = await requireSupabase().from('repertoires').select('id, color, name').order('created_at')
  if (error) throw error
  return data as Repertoire[]
}

export async function listMoves(repertoireId: string): Promise<MoveRow[]> {
  const rows: MoveRow[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await requireSupabase()
      .from('repertoire_moves')
      .select(MOVE_COLUMNS)
      .eq('repertoire_id', repertoireId)
      .order('created_at')
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...(data as MoveRow[]))
    if (data.length < PAGE) return rows
  }
}

/**
 * The moves of every repertoire of the account, by repertoire, with only what building the
 * trees needs: comments and drawings stay on the server. About 150 bytes a move on the way.
 */
export async function listAllMoves(): Promise<Map<string, MoveRow[]>> {
  const byRepertoire = new Map<string, MoveRow[]>()
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await requireSupabase().from('repertoire_moves').select('id, repertoire_id, parent_id, san, uci, sort, created_at').order('created_at').order('id').range(from, from + PAGE - 1)
    if (error) throw error
    for (const { repertoire_id, ...row } of data as (Pick<MoveRow, 'id' | 'parent_id' | 'san' | 'uci' | 'sort' | 'created_at'> & { repertoire_id: string })[]) {
      byRepertoire.set(repertoire_id, [...(byRepertoire.get(repertoire_id) ?? []), { ...row, from_epd: '', to_epd: '', comment: null, nags: [], shapes: [] }])
    }
    if (data.length < PAGE) return byRepertoire
  }
}

/** Every repertoire's moves, for the overview on the Today page. */
export function useAllRepertoireMoves(enabled: boolean) {
  return useQuery({ queryKey: ['repertoires', 'all-moves'], queryFn: listAllMoves, enabled })
}

export function useRepertoires() {
  return useQuery({ queryKey: ['repertoires'], queryFn: listRepertoires })
}

export function useRepertoireMoves(repertoireId: string) {
  return useQuery({ queryKey: ['repertoires', repertoireId, 'moves'], queryFn: () => listMoves(repertoireId) })
}

export function useCreateRepertoire() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { name: string; color: Color }) => {
      const { data, error } = await requireSupabase().from('repertoires').insert(input).select('id, color, name').single()
      if (error) throw error
      return data as Repertoire
    },
    onSuccess: (created) => queryClient.setQueryData<Repertoire[]>(['repertoires'], (list) => [...(list ?? []), created]),
  })
}

export function useRenameRepertoire() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, name }: { id: string; name: string }) => {
      const { error } = await requireSupabase().from('repertoires').update({ name }).eq('id', id)
      if (error) throw error
    },
    onSuccess: (_data, { id, name }) =>
      queryClient.setQueryData<Repertoire[]>(['repertoires'], (list) => list?.map((item) => (item.id === id ? { ...item, name } : item))),
  })
}

export function useDeleteRepertoire() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await requireSupabase().from('repertoires').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: (_data, id) => {
      queryClient.setQueryData<Repertoire[]>(['repertoires'], (list) => list?.filter((item) => item.id !== id))
      queryClient.removeQueries({ queryKey: ['repertoires', id] })
    },
  })
}

/** How many moves a repertoire has. */
export async function countRepertoireMoves(repertoireId: string): Promise<number> {
  const { count, error } = await requireSupabase().from('repertoire_moves').select('id', { count: 'exact', head: true }).eq('repertoire_id', repertoireId)
  if (error) throw error
  return count ?? 0
}

/**
 * Joins one repertoire into another of the same colour and deletes it. The database does it in
 * one step (see the migration that adds merge_repertoire): moves the target lacks move over with
 * their review cards, moves both have stay the target's. Resolves to how many moves moved over.
 */
export function useMergeRepertoire() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ source, target }: { source: string; target: string }) => {
      const { data, error } = await requireSupabase().rpc('merge_repertoire', { source, target })
      if (error) throw error
      return data as number
    },
    onSuccess: (_moved, { source }) => {
      queryClient.setQueryData<Repertoire[]>(['repertoires'], (list) => list?.filter((item) => item.id !== source))
      queryClient.removeQueries({ queryKey: ['repertoires', source] })
      // The target has new moves, and cards point at other moves than before.
      void queryClient.invalidateQueries({ queryKey: ['repertoires'] })
      void queryClient.invalidateQueries({ queryKey: ['cards'] })
    },
  })
}

/**
 * Writes to the moves of a repertoire run one after the other. A move is shown before it is
 * saved, so the next write may already build on it: a move played from it, a comment, a deletion.
 * In order, each finds what it builds on stored.
 */
let writes: Promise<unknown> = Promise.resolve()

function inOrder<Result>(write: () => Promise<Result>): Promise<Result> {
  const run = writes.then(write)
  writes = run.catch(() => {})
  return run
}

/** A new move with the id the page gave it, so the page can show and build on it before it is saved. */
export type AddedMove = NewMove & { id: string; parent_id: string | null }

/**
 * Adds a move. `add` shows it at once and saves it behind the scenes; if saving fails, the move
 * and whatever was played from it meanwhile disappear again and `isError` is set.
 */
export function useAddRepertoireMove(repertoireId: string) {
  const queryClient = useQueryClient()
  const key = ['repertoires', repertoireId, 'moves']
  const mutation = useMutation({
    mutationFn: (move: AddedMove) =>
      inOrder(async () => {
        const { data, error } = await requireSupabase()
          .from('repertoire_moves')
          .insert({ repertoire_id: repertoireId, ...move })
          .select(MOVE_COLUMNS)
          .single()
        if (error) throw error
        return data as MoveRow
      }),
    // The stored row takes the place of the one shown so far.
    onSuccess: (row) =>
      queryClient.setQueryData<MoveRow[]>(key, (rows) => (rows?.some((other) => other.id === row.id) ? rows.map((other) => (other.id === row.id ? row : other)) : [...(rows ?? []), row])),
    onError: (_error, move) => queryClient.setQueryData<MoveRow[]>(key, (rows) => rows && withoutLine(rows, move.id)),
  })
  const { mutate } = mutation
  return {
    isError: mutation.isError,
    add: (move: AddedMove) => {
      // A reload of the moves under way would not know the new one yet.
      void queryClient.cancelQueries({ queryKey: key })
      queryClient.setQueryData<MoveRow[]>(key, (rows) => [...(rows ?? []), { ...move, comment: null, nags: [], shapes: [], created_at: new Date().toISOString() }])
      mutate(move)
    },
  }
}

/** The rows without one move and every move that follows it. Rows are ordered by creation, so a parent always comes before its children. */
function withoutLine(rows: MoveRow[], id: string): MoveRow[] {
  const gone = new Set([id])
  for (const row of rows) if (row.parent_id && gone.has(row.parent_id)) gone.add(row.id)
  return rows.filter((row) => !gone.has(row.id))
}

/** Deletes a move; the database removes every move that follows it. */
export function useDeleteRepertoireMove(repertoireId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      inOrder(async () => {
        const { error } = await requireSupabase().from('repertoire_moves').delete().eq('id', id)
        if (error) throw error
      }),
    onSuccess: (_data, id) => queryClient.setQueryData<MoveRow[]>(['repertoires', repertoireId, 'moves'], (rows) => rows && withoutLine(rows, id)),
  })
}

export type MovePatch = Partial<Pick<MoveRow, 'comment' | 'nags' | 'shapes'>>

/** Saves a move's comment, marks or drawn shapes; the page shows the change at once. */
export function useUpdateRepertoireMove(repertoireId: string) {
  const queryClient = useQueryClient()
  const key = ['repertoires', repertoireId, 'moves']
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: MovePatch }) =>
      inOrder(async () => {
        const { error } = await requireSupabase().from('repertoire_moves').update(patch).eq('id', id)
        if (error) throw error
      }),
    onMutate: ({ id, patch }) => {
      const before = queryClient.getQueryData<MoveRow[]>(key)
      queryClient.setQueryData<MoveRow[]>(key, (rows) => rows?.map((row) => (row.id === id ? { ...row, ...patch } : row)))
      return { before }
    },
    onError: (_error, _input, context) => queryClient.setQueryData(key, context?.before),
  })
}

/** Stores planned import rows in order, so every move is saved after the move it follows. */
export function useImportRepertoireMoves(repertoireId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (rows: ImportRow[]) => {
      const stored: MoveRow[] = []
      for (let from = 0; from < rows.length; from += INSERT_BATCH) {
        const batch = rows.slice(from, from + INSERT_BATCH).map((row) => ({ repertoire_id: repertoireId, ...row }))
        const { data, error } = await requireSupabase().from('repertoire_moves').insert(batch).select(MOVE_COLUMNS)
        if (error) throw error
        stored.push(...(data as MoveRow[]))
      }
      return stored
    },
    // Also after a failure: some batches may have been stored.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['repertoires', repertoireId, 'moves'] }),
  })
}

/** Saves a new order among the moves from one position; the page shows it at once. */
export function useReorderRepertoireMoves(repertoireId: string) {
  const queryClient = useQueryClient()
  const key = ['repertoires', repertoireId, 'moves']
  return useMutation({
    mutationFn: (changes: { id: string; sort: number }[]) =>
      inOrder(async () => {
        for (const { id, sort } of changes) {
          const { error } = await requireSupabase().from('repertoire_moves').update({ sort }).eq('id', id)
          if (error) throw error
        }
      }),
    onMutate: (changes) => {
      const before = queryClient.getQueryData<MoveRow[]>(key)
      const sorts = new Map(changes.map((change) => [change.id, change.sort]))
      queryClient.setQueryData<MoveRow[]>(key, (rows) => rows?.map((row) => (sorts.has(row.id) ? { ...row, sort: sorts.get(row.id)! } : row)))
      return { before }
    },
    // Some rows may have been saved before the failure, so the stored order is read again.
    onError: (_error, _input, context) => {
      queryClient.setQueryData(key, context?.before)
      void queryClient.invalidateQueries({ queryKey: key })
    },
  })
}

/** A move of a repertoire as the book and the opening report need it. */
export type BookRow = { repertoire_id: string; from_epd: string; san: string; to_epd: string }

/** Every move of the repertoires of one colour, the main choice of a position first. */
export async function listBookRows(color: Color): Promise<BookRow[]> {
  const ids = (await listRepertoires()).filter((item) => item.color === color).map((item) => item.id)
  const rows: BookRow[] = []
  for (let from = 0; ids.length > 0; from += PAGE) {
    const { data, error } = await requireSupabase()
      .from('repertoire_moves')
      .select('repertoire_id, from_epd, san, to_epd')
      .in('repertoire_id', ids)
      .order('sort')
      .order('created_at')
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...(data as BookRow[]))
    if (data.length < PAGE) break
  }
  return rows
}

/** Every move of the repertoires of one colour, by the position it is played from. */
export function useRepertoireBook(color: Color | null) {
  return useQuery({
    queryKey: ['repertoires', 'book', color],
    enabled: color !== null,
    queryFn: async (): Promise<RepertoireBook> => buildBook(await listBookRows(color!)),
  })
}
