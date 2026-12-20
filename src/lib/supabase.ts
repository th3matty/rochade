import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
// Supabase calls this the publishable key; older projects call it the anon key.
const anonKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined

/** False until `.env.local` holds the project URL and publishable key. */
export const isSupabaseConfigured = Boolean(url && anonKey)

/** Null when the app is not configured; the root route then shows setup instructions. */
export const supabase: SupabaseClient | null =
  url && anonKey ? createClient(url, anonKey) : null

/** Use inside code that only runs once configuration has been checked. */
export function requireSupabase(): SupabaseClient {
  if (!supabase) {
    throw new Error('Supabase is not configured: set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY')
  }
  return supabase
}
