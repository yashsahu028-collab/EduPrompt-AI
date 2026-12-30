import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  CircleHelp,
  Clock3,
  RotateCcw,
  Trophy,
  XCircle,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button, Card, PageHeader } from '../components/ui';
import { useAuth } from './AuthContext';
import { supabase } from '../lib/supabase';

type MCQ = {
  question: string;
  options: string[];
  correctAnswer: number;
  explanation: string;
};

type SavedQuiz = {
  id: string;
  title: string;
  questions: MCQ[] | unknown;
  score: number | null;
  created_at: string;
};

function normalizeQuestions(value: unknown): MCQ[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((item: any) => {
    if (!item || typeof item.question !== 'string' || !Array.isArray(item.options)) {
      return [];
    }

    const options = item.options.map((option: unknown) => String(option));
    const answer = Number(item.correctAnswer);

    if (options.length !== 4 || !Number.isInteger(answer) || answer < 0 || answer > 3) {
      return [];
    }

    return [{
      question: item.question,
      options,
      correctAnswer: answer,
      explanation: String(item.explanation ?? 'No explanation was provided.'),
    }];
  });
}

export default function Quiz() {
  const nav = useNavigate();
  const location = useLocation();
  const { user } = useAuth();

  const [savedQuizzes, setSavedQuizzes] = useState<SavedQuiz[]>([]);
  const [activeQuiz, setActiveQuiz] = useState<SavedQuiz | null>(null);
  const [questions, setQuestions] = useState<MCQ[]>([]);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [savingScore, setSavingScore] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function loadQuizzes() {
    if (!supabase || !user) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');

    const { data, error: loadError } = await supabase
      .from('quizzes')
      .select('id,title,questions,score,created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(30);

    if (loadError) {
      setError(`Could not load your saved quizzes: ${loadError.message}`);
      setSavedQuizzes([]);
    } else {
      setSavedQuizzes((data ?? []) as SavedQuiz[]);
    }

    setLoading(false);
  }

  useEffect(() => {
    void loadQuizzes();
  }, [user?.id]);

  useEffect(() => {
    const quizId = (location.state as { quizId?: string } | null)?.quizId;
    if (!quizId || loading) return;
    const selectedQuiz = savedQuizzes.find(item => item.id === quizId);
    if (selectedQuiz && activeQuiz?.id !== selectedQuiz.id) {
      startQuiz(selectedQuiz);
    }
  }, [location.state, loading, savedQuizzes, activeQuiz?.id]);

  const currentQuestion = questions[index];
  const score = useMemo(
    () => questions.reduce(
      (total, question, questionIndex) =>
        total + (answers[questionIndex] === question.correctAnswer ? 1 : 0),
      0,
    ),
    [questions, answers],
  );

  const percentage = questions.length ? Math.round((score / questions.length) * 100) : 0;
  const answeredCount = Object.keys(answers).length;
  const missedCount = questions.length - score;

  function startQuiz(record: SavedQuiz) {
    const parsedQuestions = normalizeQuestions(record.questions);

    if (parsedQuestions.length === 0) {
      setError('This saved quiz does not contain valid questions. Please generate a new quiz.');
      return;
    }

    setActiveQuiz(record);
    setQuestions(parsedQuestions);
    setIndex(0);
    setAnswers({});
    setSubmitted(false);
    setError('');
    setNotice('');
  }

  function backToLibrary() {
    setActiveQuiz(null);
    setQuestions([]);
    setIndex(0);
    setAnswers({});
    setSubmitted(false);
    setError('');
    setNotice('');
  }

  async function submitQuiz() {
    if (!activeQuiz || answeredCount !== questions.length || submitted) return;

    setSubmitted(true);
    setSavingScore(true);
    setError('');

    if (!supabase || !user) {
      setError('Your result is displayed, but you must sign in again to save your score.');
      setSavingScore(false);
      return;
    }

    const { error: updateError } = await supabase
      .from('quizzes')
      .update({ score })
      .eq('id', activeQuiz.id)
      .eq('user_id', user.id);

    if (updateError) {
      setError(`Your score is displayed, but could not be saved: ${updateError.message}`);
    } else {
      setNotice(`Your score (${score}/${questions.length}) was saved.`);
      await loadQuizzes();
    }

    setSavingScore(false);
  }

  function retryQuiz() {
    setIndex(0);
    setAnswers({});
    setSubmitted(false);
    setError('');
    setNotice('');
  }

  const allAnswered = questions.length > 0 && answeredCount === questions.length;

  return (
    <>
      <style>{`
        .quiz-card.quiz-card-wide { max-width: 1120px; width: 100%; }
        .quiz-result-polished { display: block; text-align: left; min-height: 0; }
        .quiz-result-header { display:flex; align-items:center; gap:24px; padding:10px 0 24px; border-bottom:1px solid var(--line); }
        .quiz-score-ring { width:116px; height:116px; flex:0 0 116px; border-radius:50%; display:grid; place-items:center; background:conic-gradient(var(--chart-fill) var(--score-angle), var(--chart-track) 0); position:relative; }
        .quiz-score-ring:before { content:''; position:absolute; inset:9px; border-radius:50%; background:var(--surface); }
        .quiz-score-ring-inner { position:relative; z-index:1; text-align:center; }
        .quiz-score-ring-inner strong { display:block; font-size:27px; line-height:1.1; color:var(--ink); }
        .quiz-score-ring-inner span { font-size:11px; color:var(--muted); }
        .quiz-result-heading h2 { margin:0 0 6px; font-size:24px; color:var(--ink); }
        .quiz-result-heading p { margin:0; color:var(--muted); font-size:13px; }
        .quiz-result-stats { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:12px; margin:20px 0 26px; }
        .quiz-result-stat { border:1px solid var(--line); border-radius:13px; padding:15px 17px; background:var(--surface-raised); }
        .quiz-result-stat span { display:block; color:var(--muted); font-size:11px; margin-bottom:6px; }
        .quiz-result-stat strong { display:block; color:var(--ink); font-size:20px; }
        .quiz-review-heading { display:flex; align-items:center; justify-content:space-between; gap:12px; margin:8px 0 14px; }
        .quiz-review-heading h3 { margin:0; font-size:17px; color:var(--ink); }
        .quiz-review-heading span { color:var(--muted); font-size:11px; }
        .quiz-review-list-polished { display:grid; gap:13px; }
        .quiz-review-item-polished { border:1px solid var(--line); border-radius:14px; padding:18px; background:var(--surface); }
        .quiz-review-item-polished.is-correct { border-left:4px solid var(--success); }
        .quiz-review-item-polished.is-wrong { border-left:4px solid var(--danger); }
        .quiz-review-item-top { display:flex; align-items:flex-start; justify-content:space-between; gap:14px; margin-bottom:12px; }
        .quiz-review-item-top strong { color:var(--ink); font-size:14px; line-height:1.6; }
        .quiz-review-status { display:inline-flex; align-items:center; gap:5px; flex:0 0 auto; border-radius:20px; padding:5px 9px; font-size:10px; font-weight:700; white-space:nowrap; }
        .quiz-review-status.correct { color:var(--success); background:var(--success-bg); }
        .quiz-review-status.wrong { color:var(--danger); background:var(--danger-bg); }
        .quiz-review-answer { display:grid; gap:7px; color:var(--muted); font-size:12px; line-height:1.6; }
        .quiz-review-answer p { margin:0; }
        .quiz-review-answer b { color:var(--ink); }
        .quiz-explanation { margin-top:12px !important; padding:11px 13px; border-radius:9px; background:var(--surface-raised); color:var(--muted); }
        .quiz-result-actions-polished { display:flex; justify-content:flex-end; flex-wrap:wrap; gap:10px; margin-top:22px; padding-top:18px; border-top:1px solid var(--line); }
        .quiz-library-list { display:grid; gap:12px; }
        .quiz-library-item { display:flex; align-items:center; justify-content:space-between; gap:18px; padding:17px; border:1px solid var(--line); border-radius:13px; }
        .quiz-library-item strong { display:block; color:var(--ink); font-size:14px; margin-bottom:7px; }
        .quiz-library-meta { display:flex; flex-wrap:wrap; align-items:center; gap:9px; color:var(--muted); font-size:11px; }
        .quiz-library-meta span { display:inline-flex; align-items:center; gap:5px; }
        .quiz-library-score { display:block; margin-top:7px; color:var(--blue); font-size:11px; }
        @media (max-width:650px) {
          .quiz-result-header { align-items:flex-start; flex-direction:column; gap:14px; }
          .quiz-result-stats { grid-template-columns:1fr; }
          .quiz-review-item-top { flex-direction:column; }
          .quiz-library-item { align-items:flex-start; flex-direction:column; }
          .quiz-result-actions-polished { justify-content:stretch; }
          .quiz-result-actions-polished > * { flex:1; }
        }
      `}</style>

      <PageHeader
        eyebrow="CHECK YOUR UNDERSTANDING"
        title="Practice quiz"
        description="Choose a saved quiz, test what you know, and review your answers."
        action={
          <Button variant="secondary" onClick={() => nav('/quiz-generator')}>
            <ArrowLeft size={15} /> Back to generator
          </Button>
        }
      />

      {error && <div className="notice" role="alert">{error}</div>}
      {notice && <div className="notice" role="status">{notice}</div>}

      {!activeQuiz ? (
        <Card className="quiz-card quiz-card-wide">
          <div className="card-heading">
            <div>
              <h3>Your saved quizzes</h3>
              <p>Select a quiz generated from your uploaded study material.</p>
            </div>
            <BookOpen className="muted-icon" />
          </div>

          {loading ? (
            <div className="output-placeholder"><span>Loading your saved quizzes...</span></div>
          ) : savedQuizzes.length === 0 ? (
            <div className="output-placeholder">
              <div className="output-empty-icon"><CircleHelp size={25} /></div>
              <b>No saved quizzes yet</b>
              <span>Generate an MCQ quiz first. It will appear here automatically.</span>
              <Button onClick={() => nav('/quiz-generator')}>Generate a quiz <ArrowRight size={15} /></Button>
            </div>
          ) : (
            <div className="quiz-library-list">
              {savedQuizzes.map(record => {
                const questionCount = normalizeQuestions(record.questions).length;
                return (
                  <div className="quiz-library-item" key={record.id}>
                    <div>
                      <strong>{record.title || 'Practice quiz'}</strong>
                      <div className="quiz-library-meta">
                        <span><BookOpen size={14} /> {questionCount} questions</span>
                        <span><Clock3 size={14} /> {new Date(record.created_at).toLocaleDateString()}</span>
                      </div>
                      {record.score !== null && record.score !== undefined && (
                        <small className="quiz-library-score">Last saved score: {record.score}/{questionCount}</small>
                      )}
                    </div>
                    <Button disabled={questionCount === 0} onClick={() => startQuiz(record)}>
                      Start quiz <ArrowRight size={15} />
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      ) : (
        <Card className={`quiz-card ${submitted ? 'quiz-card-wide' : ''}`}>
          <div className="quiz-top">
            <span className="quiz-tag"><CircleHelp size={14} /> PRACTICE SESSION</span>
            <span className="quiz-counter">Question {index + 1} of {questions.length}</span>
          </div>

          <div className="progress-track">
            <i style={{ width: `${((index + 1) / questions.length) * 100}%` }} />
          </div>

          {submitted ? (
            <div className="quiz-result quiz-result-polished">
              <div className="quiz-result-header">
                <div
                  className="quiz-score-ring"
                  style={{ '--score-angle': `${percentage * 3.6}deg` } as React.CSSProperties}
                >
                  <div className="quiz-score-ring-inner">
                    <strong>{percentage}%</strong>
                    <span>Score</span>
                  </div>
                </div>
                <div className="quiz-result-heading">
                  <h2>{percentage >= 80 ? 'Excellent work!' : percentage >= 50 ? 'Good effort!' : 'Keep practising!'}</h2>
                  <p>You scored <b>{score} out of {questions.length}</b> in “{activeQuiz.title}”.</p>
                  <p style={{ marginTop: 6 }}>Review the answers and explanations below to strengthen your understanding.</p>
                </div>
              </div>

              <div className="quiz-result-stats">
                <div className="quiz-result-stat">
                  <span>Correct answers</span>
                  <strong style={{ color: 'var(--success)' }}>{score}</strong>
                </div>
                <div className="quiz-result-stat">
                  <span>Incorrect answers</span>
                  <strong style={{ color: 'var(--danger)' }}>{missedCount}</strong>
                </div>
                <div className="quiz-result-stat">
                  <span>Total questions</span>
                  <strong>{questions.length}</strong>
                </div>
              </div>

              <div className="quiz-review-heading">
                <h3>Answer review</h3>
                <span>{questions.length} questions reviewed</span>
              </div>

              <div className="quiz-review-list-polished">
                {questions.map((question, questionIndex) => {
                  const selectedAnswer = answers[questionIndex];
                  const isCorrect = selectedAnswer === question.correctAnswer;
                  return (
                    <div
                      className={`quiz-review-item-polished ${isCorrect ? 'is-correct' : 'is-wrong'}`}
                      key={questionIndex}
                    >
                      <div className="quiz-review-item-top">
                        <strong>{questionIndex + 1}. {question.question}</strong>
                        <span className={`quiz-review-status ${isCorrect ? 'correct' : 'wrong'}`}>
                          {isCorrect ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                          {isCorrect ? 'Correct' : 'Incorrect'}
                        </span>
                      </div>
                      <div className="quiz-review-answer">
                        <p>
                          <b>Your answer:</b>{' '}
                          {question.options[selectedAnswer] ?? 'Not answered'}
                        </p>
                        {!isCorrect && (
                          <p>
                            <b>Correct answer:</b>{' '}
                            {String.fromCharCode(65 + question.correctAnswer)}. {question.options[question.correctAnswer]}
                          </p>
                        )}
                        {isCorrect && (
                          <p>
                            <b>Answer:</b>{' '}
                            {String.fromCharCode(65 + question.correctAnswer)}. {question.options[question.correctAnswer]}
                          </p>
                        )}
                        <p className="quiz-explanation"><b>Explanation:</b> {question.explanation}</p>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="quiz-result-actions-polished">
                <Button variant="secondary" onClick={backToLibrary}>Back to quizzes</Button>
                <Button onClick={retryQuiz}><RotateCcw size={16} /> Retry quiz</Button>
              </div>
              {savingScore && <p className="form-footnote">Saving your score...</p>}
            </div>
          ) : (
            <>
              <div className="quiz-question">
                <div className="question-number">QUESTION {index + 1}</div>
                <h2>{currentQuestion.question}</h2>
                <p>{activeQuiz.title}</p>
              </div>

              <div className="quiz-options">
                {currentQuestion.options.map((option, optionIndex) => (
                  <button
                    type="button"
                    key={optionIndex}
                    className={`quiz-option ${answers[index] === optionIndex ? 'chosen' : ''}`}
                    onClick={() => setAnswers(current => ({ ...current, [index]: optionIndex }))}
                  >
                    <span className="option-letter">{String.fromCharCode(65 + optionIndex)}</span>
                    <span>{option}</span>
                    {answers[index] === optionIndex && <CheckCircle2 size={18} />}
                  </button>
                ))}
              </div>

              <div className="quiz-footer">
                <span>{answeredCount} of {questions.length} answered</span>
                <div>
                  <Button
                    variant="secondary"
                    disabled={index === 0}
                    onClick={() => setIndex(current => current - 1)}
                  >
                    Previous
                  </Button>
                  {index < questions.length - 1 ? (
                    <Button
                      disabled={answers[index] === undefined}
                      onClick={() => setIndex(current => current + 1)}
                    >
                      Next <ArrowRight size={15} />
                    </Button>
                  ) : (
                    <Button disabled={!allAnswered} onClick={submitQuiz}>
                      Submit quiz <CheckCircle2 size={15} />
                    </Button>
                  )}
                </div>
              </div>
            </>
          )}
        </Card>
      )}
    </>
  );
}
