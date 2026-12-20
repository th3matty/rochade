import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { requireSupabase } from '@/lib/supabase'
import type { Rating, RatingInput } from './rating'

/** The rating_history table. */

const KEY = ['ratings']

export function useRatings() {
  return useQuery({
    queryKey: KEY,
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('rating_history').select('id, date, dwz').order('date')
      if (error) throw error
      return data as Rating[]
    },
  })
}

/** Saves the rating of a day; a day that already has one gets the new value. */
export function useSaveRating() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: RatingInput) => {
      const { data, error } = await requireSupabase().from('rating_history').upsert(input, { onConflict: 'user_id,date' }).select('id, date, dwz').single()
      if (error) throw error
      return data as Rating
    },
    onSuccess: (saved) =>
      queryClient.setQueryData<Rating[]>(KEY, (list) => [...(list ?? []).filter((item) => item.date !== saved.date), saved].sort((a, b) => a.date.localeCompare(b.date))),
  })
}

export function useDeleteRating() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await requireSupabase().from('rating_history').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: (_data, id) => queryClient.setQueryData<Rating[]>(KEY, (list) => list?.filter((item) => item.id !== id)),
  })
}
