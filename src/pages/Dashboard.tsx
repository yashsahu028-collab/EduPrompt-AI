import { Skeleton } from '../components/Skeleton'
import { previewDashboard } from '../lib/dashboard'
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
  NotebookPen,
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
  const { docs, add, uploading, loading: loadingDocs, error: uploadError } = useDocuments()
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

      const snapshot = await previewDashboard(client, weekStart, import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_ENABLE_DASHBOARD_RPC, currentUser.id)
      if (cancelled) return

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
      ] = snapshot ? [
        { data: snapshot.profile },
        { count: snapshot.completedCount },
        { data: snapshot.summaries },
        { data: snapshot.quizzes },
        { data: snapshot.notes },
        { data: snapshot.chats },
        { data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] },
        { data: snapshot.completed },
      ] as const : await Promise.all([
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

      setWeeklyActivity(days.map((day, i) => ({ ...day, count: snapshot?.weekly[i] ?? dayCounts.get(day.key) ?? 0 })))

      const performance: QuizPerformance[] = (completedQuizzesResult.data ?? [])
        .map((quiz) => {
          const total = 'total' in quiz ? quiz.total : Array.isArray(quiz.questions) ? quiz.questions.length : 0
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

  const activityIcons = { Summary: FileText, Quiz: ListChecks, 'Study notes': NotebookPen, 'AI chat': MessageCircle }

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
          <strong>{loadingDocs ? '…' : docs.length}</strong>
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
          <UploadPanel onAdd={add} uploading={uploading} />
          {uploadError && <p role="alert">{uploadError}</p>}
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
          {loadingDocs ? <Skeleton label="Loading documents" /> : docs.length ? docs.slice(0, 3).map((doc) => <DocumentRow key={doc.id} doc={doc} />) : (
            <div className="mini-empty">Your uploaded documents will appear here.</div>
          )}
        </Card>
        <Card>
          <div className="card-heading">
            <div><h3>Study activity</h3><p>Your learning timeline.</p></div>
            <TrendingUp className="muted-icon" />
          </div>
          {loadingStats ? <Skeleton label="Loading your learning activity…" /> : recentActivity.length ? (
            <div className="dashboard-activity-list">
              {recentActivity.map((item) => {
                const Icon = activityIcons[item.type]
                return (
                  <div className="dashboard-activity-item" key={item.id}>
                    <span className="activity-icon" aria-hidden="true"><Icon size={17} /></span>
                    <div className="activity-copy">
                      <b title={item.title}>{item.title}</b>
                      <small>{item.type} · {formatDate(item.created_at)}</small>
                    </div>
                  </div>
                )
              })}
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
          {loadingStats ? <Skeleton label="Loading weekly analytics…" /> : (
            <div className="weekly-chart" aria-label="Weekly study activity">
              {weeklyActivity.map((day) => {
                const maxCount = Math.max(1, ...weeklyActivity.map((item) => item.count))
                const barHeight = day.count === 0 ? 5 : Math.max(12, (day.count / maxCount) * 132)
                const today = day.key === new Date().toDateString()
                return (
                  <div key={day.key} className="weekly-column" aria-label={`${day.label}: ${day.count} activities`}>
                    <strong aria-hidden="true">{day.count || ''}</strong>
                    <div className={`weekly-bar ${day.count ? 'has-activity' : ''}`} aria-hidden="true" title={`${day.count} activities`} style={{ height: `${barHeight}px` }} />
                    <span className={`weekly-day ${today ? 'today' : ''}`}>{day.label}</span>
                  </div>
                )
              })}
            </div>
          )}
          <div className="chart-caption">
            Includes uploaded PDFs, summaries, quizzes, study notes and AI chat conversations.
          </div>
        </Card>

        <Card>
          <div className="card-heading">
            <div><h3>Quiz performance</h3><p>Your latest completed quizzes.</p></div>
            <Target className="muted-icon" />
          </div>
          {loadingStats ? <Skeleton label="Loading quiz performance…" /> : quizPerformance.length ? (
            <div className="quiz-performance-list">
              {quizPerformance.map((quiz) => (
                <div key={quiz.id}>
                  <div className="performance-heading">
                    <b title={quiz.title}>{quiz.title}</b>
                    <strong>{quiz.percentage}%</strong>
                  </div>
                  <div className="performance-track" role="progressbar" aria-label={quiz.title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.max(0, quiz.percentage))}>
                    <i style={{ width: `${Math.min(100, Math.max(0, quiz.percentage))}%` }} />
                  </div>
                  <small className="performance-count">{quiz.score} correct out of {quiz.total}</small>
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
