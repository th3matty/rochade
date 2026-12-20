import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Color } from '@/features/board/position'
import { requireSupabase } from '@/lib/supabase'
import type { MoveRow, NewMove } from './repertoire-tree'

/** The repertoires and repertoire_moves tables. */

export type Repertoire = { id: string; color: Color; name: string }

const MOVE_COLUMNS = 'id, parent_id, san, uci, from_epd, to_epd, comment, nags, sort, created_at'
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
