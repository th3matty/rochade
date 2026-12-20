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

async function listRepertoires(): Promise<Repertoire[]> {
  const { data, error } = await requireSupabase().from('repertoires').select('id, color, name').order('created_at')
  if (error) throw error
  return data as Repertoire[]
}

async function listMoves(repertoireId: string): Promise<MoveRow[]> {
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

export function useAddRepertoireMove(repertoireId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (move: NewMove & { parent_id: string | null }) => {
      const { data, error } = await requireSupabase()
        .from('repertoire_moves')
        .insert({ repertoire_id: repertoireId, ...move })
        .select(MOVE_COLUMNS)
        .single()
      if (error) throw error
      return data as MoveRow
    },
    onSuccess: (row) => queryClient.setQueryData<MoveRow[]>(['repertoires', repertoireId, 'moves'], (rows) => [...(rows ?? []), row]),
  })
}

/** Deletes a move; the database removes every move that follows it. */
export function useDeleteRepertoireMove(repertoireId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await requireSupabase().from('repertoire_moves').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: (_data, id) =>
      queryClient.setQueryData<MoveRow[]>(['repertoires', repertoireId, 'moves'], (rows) => {
        if (!rows) return rows
        const gone = new Set([id])
        // Rows are ordered by creation, so a parent always comes before its children.
        for (const row of rows) if (row.parent_id && gone.has(row.parent_id)) gone.add(row.id)
        return rows.filter((row) => !gone.has(row.id))
      }),
  })
}

export type MovePatch = Partial<Pick<MoveRow, 'comment' | 'nags' | 'shapes'>>

/** Saves a move's comment, marks or drawn shapes; the page shows the change at once. */
export function useUpdateRepertoireMove(repertoireId: string) {
  const queryClient = useQueryClient()
  const key = ['repertoires', repertoireId, 'moves']
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: MovePatch }) => {
      const { error } = await requireSupabase().from('repertoire_moves').update(patch).eq('id', id)
      if (error) throw error
    },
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
    mutationFn: async (changes: { id: string; sort: number }[]) => {
      for (const { id, sort } of changes) {
        const { error } = await requireSupabase().from('repertoire_moves').update({ sort }).eq('id', id)
        if (error) throw error
      }
    },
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

/** Every move of the repertoires of one colour, by the position it is played from. */
export function useRepertoireBook(color: Color | null) {
  return useQuery({
    queryKey: ['repertoires', 'book', color],
    enabled: color !== null,
    queryFn: async (): Promise<RepertoireBook> => {
      const ids = (await listRepertoires()).filter((item) => item.color === color).map((item) => item.id)
      const rows: { repertoire_id: string; from_epd: string; san: string }[] = []
      for (let from = 0; ids.length > 0; from += PAGE) {
        const { data, error } = await requireSupabase()
          .from('repertoire_moves')
          .select('repertoire_id, from_epd, san')
          .in('repertoire_id', ids)
          .order('sort')
          .order('created_at')
          .order('id')
          .range(from, from + PAGE - 1)
        if (error) throw error
        rows.push(...(data as typeof rows))
        if (data.length < PAGE) break
      }
      return buildBook(rows)
    },
  })
}
