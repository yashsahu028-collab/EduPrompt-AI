import { Skeleton } from '../components/Skeleton';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileText, ListChecks, MessageCircle, Clock3, ArrowUpRight, BookOpen, RefreshCw, AlertCircle } from 'lucide-react';
import { Card, EmptyState, PageHeader } from '../components/ui';
import { useAuth } from './AuthContext';
import { supabase } from '../lib/supabase';

type DocumentRecord = { id: string; file_name: string; processing_status: string; created_at: string; size_bytes: number | null };
type SummaryRecord = { id: string; title: string | null; content: string; created_at: string };
type QuizRecord = { id: string; title: string; questions: unknown[] | null; score: number | null; created_at: string };
type NotesRecord = { id: string; title: string; content: string | null; created_at: string };
type ChatMessage = { role?: string; content?: string };
type ChatRecord = { id: string; title: string | null; messages: ChatMessage[] | null; created_at: string | null; updated_at: string | null };

function formatDate(value: string | null | undefined) {
  if (!value) return 'Date unavailable';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleString();
}

function formatSize(bytes: number | null) {
  if (bytes === null || !Number.isFinite(bytes)) return 'PDF document';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function History() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [summaries, setSummaries] = useState<SummaryRecord[]>([]);
  const [quizzes, setQuizzes] = useState<QuizRecord[]>([]);
  const [notes, setNotes] = useState<NotesRecord[]>([]);
  const [chats, setChats] = useState<ChatRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadHistory = useCallback(async () => {
    if (!supabase || !user) {
      setDocuments([]); setSummaries([]); setQuizzes([]); setNotes([]); setChats([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');

    const results = await Promise.all([
      supabase.from('documents').select('id,file_name,processing_status,created_at,size_bytes').eq('user_id', user.id).order('created_at', { ascending: false }).limit(20),
      supabase.from('summaries').select('id,title,content,created_at').eq('user_id', user.id).order('created_at', { ascending: false }).limit(20),
      supabase.from('quizzes').select('id,title,questions,score,created_at').eq('user_id', user.id).order('created_at', { ascending: false }).limit(20),
      supabase.from('study_notes').select('id,title,content,created_at').eq('user_id', user.id).order('created_at', { ascending: false }).limit(20),
      supabase.from('chat_history').select('id,title,messages,created_at,updated_at').eq('user_id', user.id).order('updated_at', { ascending: false }).limit(20),
    ]);

    const firstError = results.find(result => result.error)?.error;
    if (firstError) {
      setError(firstError.message);
    } else {
      setDocuments((results[0].data ?? []) as DocumentRecord[]);
      setSummaries((results[1].data ?? []) as SummaryRecord[]);
      setQuizzes((results[2].data ?? []) as QuizRecord[]);
      setNotes((results[3].data ?? []) as NotesRecord[]);
      setChats((results[4].data ?? []) as ChatRecord[]);
    }
    setLoading(false);
  }, [user?.id]);

  useEffect(() => { void loadHistory(); }, [loadHistory]);

  const generatedCount = summaries.length + quizzes.length + notes.length;

  return (
    <>
      <PageHeader eyebrow="YOUR LEARNING TIMELINE" title="Activity history" description="Pick up where you left off and revisit your study resources." />
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 16 }}>
        <button type="button" onClick={() => void loadHistory()} disabled={loading} className="btn btn-secondary btn-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <RefreshCw size={15} />{loading ? 'Refreshing...' : 'Refresh history'}
        </button>
      </div>

      {error && <div role="alert" className="history-error"><AlertCircle size={18} /><span>Unable to load some history: {error}</span></div>}

      {!user ? (
        <Card><EmptyState icon={MessageCircle} title="Sign in to view your history" description="Your saved study resources are private to your account." action={<button className="text-button" onClick={() => nav('/login')}>Go to login <ArrowUpRight size={14} /></button>} /></Card>
      ) : loading && !documents.length && !generatedCount && !chats.length ? <Skeleton label="Loading history" rows={6}/> : (
        <>
          <div className="history-grid">
            <Card>
              <div className="card-heading"><div><h3>Uploaded documents <span className="count-badge">{documents.length}</span></h3><p>Your recent PDF uploads.</p></div><FileText className="muted-icon" /></div>
              {documents.length ? documents.map(document => (
                <div className="history-row" key={document.id}>
                  <span className="history-icon blue"><FileText size={18} /></span>
                  <div style={{ minWidth: 0, flex: 1 }}><b>{document.file_name}</b><small>{formatSize(document.size_bytes)} · {formatDate(document.created_at)}</small></div>
                  <span className={`doc-status ${document.processing_status.toLowerCase() === 'ready' ? 'ready' : 'processing'}`}>{document.processing_status}</span>
                </div>
              )) : <EmptyState icon={FileText} title={loading ? 'Loading documents...' : 'No uploads yet'} description="Your uploaded PDFs will appear here." action={<button className="text-button" onClick={() => nav('/documents')}>Upload a PDF <ArrowUpRight size={14} /></button>} />}
            </Card>

            <Card>
              <div className="card-heading"><div><h3>Generated content <span className="count-badge">{generatedCount}</span></h3><p>Your summaries, quizzes and study notes.</p></div><Clock3 className="muted-icon" /></div>
              {generatedCount === 0 ? <EmptyState icon={ListChecks} title={loading ? 'Loading generated content...' : 'No generated content'} description="Your saved AI study resources will appear here." action={<button className="text-button" onClick={() => nav('/summarizer')}>Create a summary <ArrowUpRight size={14} /></button>} /> : (
                <div style={{ display: 'grid', gap: 16 }}>
                  {summaries.map(item => <button type="button" key={`summary-${item.id}`} onClick={() => nav('/summarizer', { state: { historyItem: item } })} className="history-row" style={{ width: '100%', textAlign: 'left', border: 0, background: 'transparent', cursor: 'pointer', color: 'inherit' }}><span className="history-icon blue"><FileText size={18} /></span><span style={{ minWidth: 0, flex: 1 }}><b>{item.title || 'Saved summary'}</b><small>Summary · {formatDate(item.created_at)}</small></span><ArrowUpRight size={16} /></button>)}
                  {quizzes.map(item => <button type="button" key={`quiz-${item.id}`} onClick={() => nav('/quiz', { state: { quizId: item.id } })} className="history-row" style={{ width: '100%', textAlign: 'left', border: 0, background: 'transparent', cursor: 'pointer', color: 'inherit' }}><span className="history-icon blue"><ListChecks size={18} /></span><span style={{ minWidth: 0, flex: 1 }}><b>{item.title}</b><small>Quiz · {Array.isArray(item.questions) ? `${item.questions.length} questions` : 'Questions'} · {formatDate(item.created_at)}{typeof item.score === 'number' ? ` · Score ${item.score}` : ''}</small></span><ArrowUpRight size={16} /></button>)}
                  {notes.map(item => <button type="button" key={`notes-${item.id}`} onClick={() => nav('/study-notes', { state: { historyItem: item } })} className="history-row" style={{ width: '100%', textAlign: 'left', border: 0, background: 'transparent', cursor: 'pointer', color: 'inherit' }}><span className="history-icon blue"><BookOpen size={18} /></span><span style={{ minWidth: 0, flex: 1 }}><b>{item.title}</b><small>Study notes · {formatDate(item.created_at)}</small></span><ArrowUpRight size={16} /></button>)}
                </div>
              )}
            </Card>

            <Card>
              <div className="card-heading"><div><h3>Conversations <span className="count-badge">{chats.length}</span></h3><p>Your AI tutor sessions.</p></div><MessageCircle className="muted-icon" /></div>
              {chats.length ? chats.map(chat => (
                <button type="button" key={chat.id} onClick={() => nav('/chat', { state: { conversationId: chat.id } })} className="history-row" style={{ width: '100%', textAlign: 'left', border: 0, background: 'transparent', cursor: 'pointer', color: 'inherit' }}>
                  <span className="history-icon blue"><MessageCircle size={18} /></span>
                  <span style={{ minWidth: 0, flex: 1 }}><b>{chat.title || 'AI study conversation'}</b><small>{Array.isArray(chat.messages) ? chat.messages.length : 0} messages · {formatDate(chat.updated_at || chat.created_at)}</small></span>
                  <ArrowUpRight size={16} />
                </button>
              )) : <EmptyState icon={MessageCircle} title={loading ? 'Loading conversations...' : 'No conversations yet'} description="Start a chat to explore a topic with your AI study partner." action={<button className="text-button" onClick={() => nav('/chat')}>Start a conversation <ArrowUpRight size={14} /></button>} />}
            </Card>
          </div>
          {!loading && documents.length === 0 && generatedCount === 0 && chats.length === 0 && <p className="form-footnote" style={{ textAlign: 'center', marginTop: 16 }}>Your history will update when you upload documents or generate study resources.</p>}
        </>
      )}
    </>
  );
}
