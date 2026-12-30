import type { SupabaseClient } from '@supabase/supabase-js'

type Recent = { id: string; title: string | null; created_at: string }
type Snapshot = {
  profile: { full_name: string | null } | null
  completedCount: number
  summaries: Recent[]
  quizzes: Recent[]
  chats: (Recent & { updated_at: string })[]
  notes: Recent[]
  completed: (Pick<Recent, 'id' | 'title'> & { score: number; total: number })[]
  weekly: number[]
}

export async function previewDashboard(client: SupabaseClient, start: Date, url: string, enabled: string | undefined) {
  if (enabled !== 'true' || url !== 'http://127.0.0.1:54321') return null
  const p_bounds = Array.from({ length: 8 }, (_, i) => {
    const day = new Date(start)
    day.setDate(day.getDate() + i)
    return day.toISOString()
  })
  try {
    const { data, error } = await client.rpc('dashboard_v1', { p_bounds })
    if (error || !data || !Array.isArray(data.weekly) || data.weekly.length !== 7 ||
        !data.weekly.every(Number.isSafeInteger) || !Number.isSafeInteger(data.completedCount) ||
        ![data.summaries, data.quizzes, data.chats, data.notes, data.completed].every(Array.isArray)) return null
    return data as Snapshot
  } catch {
    return null
  }
}
