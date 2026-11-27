import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowUpRight,
  BookOpen,
  BrainCircuit,
  FileText,
  Flame,
  ListChecks,
  MessageCircle,
  Sparkles,
  Target,
  TrendingUp,
  UploadCloud,
} from 'lucide-react'
import { Card, PageHeader } from '../components/ui'
import { DocumentRow, UploadPanel } from '../components/Upload'
import { useDocuments } from './Documents'
import { useAuth } from './AuthContext'
import { supabase } from '../lib/supabase'

type ActivityItem = {
  id: string
  title: string
  type: 'Summary' | 'Quiz' | 'Study notes' | 'AI chat'
  created_at: string
}

type DailyActivity = {
  key: string
  label: string
  count: number
}

type QuizPerformance = {
  id: string
  title: string
  score: number
  total: number
  percentage: number
}

export default function Dashboard() {
  const nav = useNavigate()
  const { docs, add } = useDocuments()
  const { user } = useAuth()

  const [studentName, setStudentName] = useState('Student')
  const [quizCount, setQuizCount] = useState(0)
  const [activityCount, setActivityCount] = useState(0)
  const [studyStreak, setStudyStreak] = useState(0)
  const [recentActivity, setRecentActivity] = useState<ActivityItem[]>([])
  const [weeklyActivity, setWeeklyActivity] = useState<DailyActivity[]>([])
  const [quizPerformance, setQuizPerformance] = useState<QuizPerformance[]>([])
  const [loadingStats, setLoadingStats] = useState(true)

  const greeting = useMemo(() => {
    const hour = new Date().getHours()
    if (hour < 12) return 'Good morning'
    if (hour < 17) return 'Good afternoon'
    return 'Good evening'
  }, [])

  useEffect(() => {
    if (!user || !supabase) {
      setLoadingStats(false)
      return
    }

    const currentUser = user
    const client = supabase
    let cancelled = false

    async function loadDashboard() {
      setLoadingStats(true)

      const weekStart = new Date()
      weekStart.setHours(0, 0, 0, 0)
      weekStart.setDate(weekStart.getDate() - 6)
      const weekStartISO = weekStart.toISOString()

      const [
        profileResult,
        quizCountResult,
        summariesResult,
        quizzesResult,
        notesResult,
        chatsResult,
        weeklyDocumentsResult,
        weeklySummariesResult,
        weeklyQuizzesResult,
        weeklyNotesResult,
        weeklyChatsResult,
        completedQuizzesResult,
      ] = await Promise.all([
        client.from('profiles').select('full_name').eq('user_id', currentUser.id).maybeSingle(),
        client.from('quizzes').select('id', { count: 'exact', head: true }).eq('user_id', currentUser.id).not('score', 'is', null),
        client.from('summaries').select('id,title,created_at').eq('user_id', currentUser.id).order('created_at', { ascending: false }).limit(10),
        client.from('quizzes').select('id,title,created_at,score').eq('user_id', currentUser.id).order('created_at', { ascending: false }).limit(10),
        client.from('study_notes').select('id,title,created_at').eq('user_id', currentUser.id).order('created_at', { ascending: false }).limit(10),
        client.from('chat_history').select('id,title,created_at,updated_at').eq('user_id', currentUser.id).order('updated_at', { ascending: false }).limit(10),
        client.from('documents').select('id,created_at').eq('user_id', currentUser.id).gte('created_at', weekStartISO),
        client.from('summaries').select('id,created_at').eq('user_id', currentUser.id).gte('created_at', weekStartISO),
        client.from('quizzes').select('id,created_at').eq('user_id', currentUser.id).gte('created_at', weekStartISO),
        client.from('study_notes').select('id,created_at').eq('user_id', currentUser.id).gte('created_at', weekStartISO),
        client.from('chat_history').select('id,updated_at,created_at').eq('user_id', currentUser.id).gte('updated_at', weekStartISO),
        client.from('quizzes').select('id,title,questions,score,created_at').eq('user_id', currentUser.id).not('score', 'is', null).order('created_at', { ascending: false }).limit(5),
      ])

      if (cancelled) return

      const profileName = profileResult.data?.full_name?.trim()
      const metadataName =
        typeof currentUser.user_metadata?.full_name === 'string'
          ? currentUser.user_metadata.full_name.trim()
          : ''

      setStudentName(profileName || metadataName || 'Student')
      setQuizCount(quizCountResult.count ?? 0)

      const activities: ActivityItem[] = [
        ...(summariesResult.data ?? []).map((item) => ({
          id: `summary-${item.id}`,
          title: item.title || 'Untitled summary',
          type: 'Summary' as const,
          created_at: item.created_at,
        })),
        ...(quizzesResult.data ?? []).map((item) => ({
          id: `quiz-${item.id}`,
          title: item.title || 'Untitled quiz',
          type: 'Quiz' as const,
          created_at: item.created_at,
        })),
        ...(notesResult.data ?? []).map((item) => ({
          id: `notes-${item.id}`,
          title: item.title || 'Untitled study notes',
          type: 'Study notes' as const,
          created_at: item.created_at,
        })),
        ...(chatsResult.data ?? []).map((item) => ({
          id: `chat-${item.id}`,
          title: item.title || 'AI tutor conversation',
          type: 'AI chat' as const,
          created_at: item.updated_at || item.created_at,
        })),
      ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())

      setActivityCount(activities.length)
      setRecentActivity(activities.slice(0, 5))

      // Count each saved learning record on its calendar day for the last 7 days.
      const days: DailyActivity[] = []
      const dayCounts = new Map<string, number>()
      const cursor = new Date(weekStart)
      for (let i = 0; i < 7; i += 1) {
        const key = cursor.toDateString()
        days.push({
          key,
          label: cursor.toLocaleDateString(undefined, { weekday: 'short' }),
          count: 0,
        })
        dayCounts.set(key, 0)
        cursor.setDate(cursor.getDate() + 1)
      }

      const weeklyDates = [
        ...(weeklyDocumentsResult.data ?? []).map((row) => row.created_at),
        ...(weeklySummariesResult.data ?? []).map((row) => row.created_at),
        ...(weeklyQuizzesResult.data ?? []).map((row) => row.created_at),
        ...(weeklyNotesResult.data ?? []).map((row) => row.created_at),
        ...(weeklyChatsResult.data ?? []).map((row) => row.updated_at || row.created_at),
      ]

      weeklyDates.forEach((dateValue) => {
        const key = new Date(dateValue).toDateString()
        if (dayCounts.has(key)) {
          dayCounts.set(key, (dayCounts.get(key) ?? 0) + 1)
        }
      })

      setWeeklyActivity(days.map((day) => ({ ...day, count: dayCounts.get(day.key) ?? 0 })))

      const performance: QuizPerformance[] = (completedQuizzesResult.data ?? [])
        .map((quiz) => {
          const questions = Array.isArray(quiz.questions) ? quiz.questions : []
          const total = questions.length
          const score = typeof quiz.score === 'number' ? quiz.score : 0
          return {
            id: quiz.id,
            title: quiz.title || 'Untitled quiz',
            score,
            total,
            percentage: total > 0 ? Math.round((score / total) * 100) : 0,
          }
        })
        .filter((quiz) => quiz.total > 0)

      setQuizPerformance(performance)

      // Consecutive active calendar days, allowing today or yesterday as the start.
      const activeDays = new Set(activities.map((item) => new Date(item.created_at).toDateString()))
      let streak = 0
      const start = new Date()
      start.setHours(0, 0, 0, 0)
      if (!activeDays.has(start.toDateString())) start.setDate(start.getDate() - 1)
      while (activeDays.has(start.toDateString())) {
        streak += 1
        start.setDate(start.getDate() - 1)
      }
      setStudyStreak(streak)
      setLoadingStats(false)
    }

    loadDashboard().catch((error) => {
      console.error('Failed to load dashboard analytics:', error)
      if (!cancelled) setLoadingStats(false)
    })

    return () => {
      cancelled = true
    }
  }, [user])

  const formatDate = (value: string) =>
    new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

  return (
    <>
      <PageHeader
        eyebrow="YOUR LEARNING OVERVIEW"
        title={`${greeting}, ${studentName} 👋`}
        description="A little progress each day adds up. Ready for your next study session?"
      />

      <div className="welcome-banner">
        <div>
          <div className="banner-tag"><Sparkles size={14} /> YOUR PERSONAL STUDY SPACE</div>
          <h2>Turn curiosity into <span>understanding.</span></h2>
          <p>Pick up where you left off or start something new today.</p>
          <button className="banner-link" onClick={() => nav('/chat')}>
            Ask your AI tutor <ArrowUpRight size={16} />
          </button>
        </div>
        <div className="banner-art">
          <div className="banner-ring ring1" />
          <div className="banner-ring ring2" />
          <BrainCircuit size={76} />
          <Sparkles className="banner-spark" />
        </div>
      </div>

      <div className="stats-grid">
        <Card>
          <div className="stat-top"><span className="stat-icon blue"><FileText /></span><span className="stat-trend">Your library</span></div>
          <strong>{docs.length}</strong>
          <span className="stat-label">Total documents</span>
        </Card>
        <Card>
          <div className="stat-top"><span className="stat-icon violet"><ListChecks /></span><span className="stat-trend">Keep going</span></div>
          <strong>{loadingStats ? '…' : quizCount}</strong>
          <span className="stat-label">Quizzes completed</span>
        </Card>
        <Card>
          <div className="stat-top"><span className="stat-icon orange"><Flame /></span><span className="stat-trend">Build a habit</span></div>
          <strong>{loadingStats ? '…' : studyStreak}</strong>
          <span className="stat-label">Day study streak</span>
        </Card>
        <Card>
          <div className="stat-top"><span className="stat-icon green"><Target /></span><span className="stat-trend">Your progress</span></div>
          <strong>{loadingStats ? '…' : activityCount}</strong>
          <span className="stat-label">Learning activities</span>
        </Card>
      </div>

      <div className="dashboard-grid">
        <Card className="upload-card">
          <div className="card-heading">
            <div><h3>Upload study material</h3><p>Start with a PDF from your course.</p></div>
            <span className="subtle-icon"><UploadCloud /></span>
          </div>
          <UploadPanel onAdd={add} />
        </Card>
        <Card>
          <div className="card-heading"><div><h3>Quick actions</h3><p>Choose how you want to learn.</p></div></div>
          <div className="quick-actions">
            <button onClick={() => nav('/chat')}><span className="quick-icon purple"><MessageCircle /></span><span><b>Ask AI tutor</b><small>Explore a topic</small></span><ArrowUpRight /></button>
            <button onClick={() => nav('/summarizer')}><span className="quick-icon blue"><FileText /></span><span><b>Summarize PDF</b><small>Review key ideas</small></span><ArrowUpRight /></button>
            <button onClick={() => nav('/quiz-generator')}><span className="quick-icon green"><ListChecks /></span><span><b>Create a quiz</b><small>Test your knowledge</small></span><ArrowUpRight /></button>
            <button onClick={() => nav('/study-notes')}><span className="quick-icon orange"><BookOpen /></span><span><b>Make study notes</b><small>Organize concepts</small></span><ArrowUpRight /></button>
          </div>
        </Card>
      </div>

      <div className="lower-grid">
        <Card>
          <div className="card-heading">
            <div><h3>Recent documents</h3><p>Your latest study materials.</p></div>
            <button className="text-button" onClick={() => nav('/documents')}>View all <ArrowUpRight size={14} /></button>
          </div>
          {docs.length ? docs.slice(0, 3).map((doc) => <DocumentRow key={doc.id} doc={doc} />) : (
            <div className="mini-empty">Your uploaded documents will appear here.</div>
          )}
        </Card>
        <Card>
          <div className="card-heading">
            <div><h3>Study activity</h3><p>Your learning timeline.</p></div>
            <TrendingUp className="muted-icon" />
          </div>
          {loadingStats ? <div className="mini-empty">Loading your learning activity…</div> : recentActivity.length ? (
            <div className="dashboard-activity-list">
              {recentActivity.map((item) => (
                <div className="dashboard-activity-item" key={item.id}>
                  <span className="activity-dot" />
                  <div><b>{item.title}</b><small>{item.type} · {formatDate(item.created_at)}</small></div>
                </div>
              ))}
            </div>
          ) : (
            <div className="activity-empty">
              <div className="activity-bars"><i /><i /><i /><i /><i /><i /><i /></div>
              <b>Your activity starts here</b>
              <span>Complete a study session to see your progress.</span>
            </div>
          )}
        </Card>
      </div>

      <div className="dashboard-grid dashboard-analytics-grid">
        <Card>
          <div className="card-heading">
            <div><h3>Weekly study activity</h3><p>Your saved learning actions over the last 7 days.</p></div>
            <TrendingUp className="muted-icon" />
          </div>
          {loadingStats ? <div className="mini-empty">Loading weekly analytics…</div> : (
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12, height: 190, padding: '18px 8px 4px' }}>
              {weeklyActivity.map((day) => {
                const maxCount = Math.max(1, ...weeklyActivity.map((item) => item.count))
                const barHeight = day.count === 0 ? 5 : Math.max(12, (day.count / maxCount) * 132)
                const today = day.key === new Date().toDateString()
                return (
                  <div key={day.key} style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%', gap: 8 }}>
                    <strong style={{ fontSize: 12 }}>{day.count || ''}</strong>
                    <div title={`${day.count} activities`} style={{ width: '100%', maxWidth: 34, height: `${barHeight}px`, borderRadius: '8px 8px 3px 3px', background: day.count ? 'linear-gradient(180deg, #8b7cf6, #6555d9)' : '#e8e7f0' }} />
                    <span style={{ fontSize: 11, color: today ? '#6555d9' : '#85849a', fontWeight: today ? 700 : 500 }}>{day.label}</span>
                  </div>
                )
              })}
            </div>
          )}
          <div style={{ fontSize: 12, color: '#85849a', marginTop: 8 }}>
            Includes uploaded PDFs, summaries, quizzes, study notes and AI chat conversations.
          </div>
        </Card>

        <Card>
          <div className="card-heading">
            <div><h3>Quiz performance</h3><p>Your latest completed quizzes.</p></div>
            <Target className="muted-icon" />
          </div>
          {loadingStats ? <div className="mini-empty">Loading quiz performance…</div> : quizPerformance.length ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18, paddingTop: 12 }}>
              {quizPerformance.map((quiz) => (
                <div key={quiz.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 7 }}>
                    <b title={quiz.title} style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{quiz.title}</b>
                    <strong style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{quiz.percentage}%</strong>
                  </div>
                  <div style={{ height: 9, borderRadius: 99, background: '#ecebf3', overflow: 'hidden' }}>
                    <div style={{ width: `${Math.min(100, Math.max(0, quiz.percentage))}%`, height: '100%', borderRadius: 99, background: 'linear-gradient(90deg, #36b88a, #219b76)' }} />
                  </div>
                  <small style={{ display: 'block', marginTop: 5, color: '#85849a', fontSize: 11 }}>{quiz.score} correct out of {quiz.total}</small>
                </div>
              ))}
            </div>
          ) : (
            <div className="activity-empty">
              <div className="activity-bars"><i /><i /><i /><i /><i /><i /><i /></div>
              <b>No completed quizzes yet</b>
              <span>Complete a quiz to see your performance here.</span>
            </div>
          )}
        </Card>
      </div>
    </>
  )
}
