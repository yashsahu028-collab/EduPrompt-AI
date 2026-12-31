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

async function fetchDashboard(client: SupabaseClient, start: Date, url: string, enabled: string | undefined) {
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

// Share only concurrent reads. Never retain results after settlement or across sessions.
const pending = new WeakMap<SupabaseClient, Map<string, ReturnType<typeof fetchDashboard>>>()
export function previewDashboard(client: SupabaseClient, start: Date, url: string, enabled: string | undefined, owner?: string) {
  if (!owner || enabled !== 'true' || url !== 'http://127.0.0.1:54321') return fetchDashboard(client,start,url,enabled)
  const key = owner + ':' + start.getTime()
  const requests = pending.get(client) ?? new Map<string, ReturnType<typeof fetchDashboard>>()
  pending.set(client,requests)
  const existing = requests.get(key)
  if (existing) return existing
  const request = fetchDashboard(client,start,url,enabled).finally(() => requests.delete(key))
  requests.set(key,request)
  return request
}
