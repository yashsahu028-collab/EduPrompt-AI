import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import {
  BookOpen,
  FileText,
  ListChecks,
  Sparkles,
  Copy,
  Download,
  CircleHelp,
  CheckCircle2,
  History,
} from 'lucide-react';

import { Button, Card, Field, Notice, PageHeader } from '../components/ui';
import { useDocuments } from './Documents';
import { useAuth } from './AuthContext';
import { supabase } from '../lib/supabase';
import { askGemini } from '../lib/ai';

type SavedRecord = {
  id: string;
  title: string | null;
  content?: string;
  questions?: MCQ[];
  score?: number | null;
  created_at: string;
};

function renderInline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*.*?\*\*|\*[^*]+\*|`[^`]+`)/g);
  return parts.map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*')) {
      return <em key={index}>{part.slice(1, -1)}</em>;
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return <code key={index}>{part.slice(1, -1)}</code>;
    }
    return <Fragment key={index}>{part}</Fragment>;
  });
}

function MarkdownContent({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index].trim();
    if (!line) {
      index += 1;
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      blocks.push(<hr key={`hr-${index}`} />);
      index += 1;
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      const style = { margin: '18px 0 8px', lineHeight: 1.35 };
      if (level === 1) blocks.push(<h1 key={`h-${index}`} style={style}>{renderInline(heading[2])}</h1>);
      else if (level === 2) blocks.push(<h2 key={`h-${index}`} style={style}>{renderInline(heading[2])}</h2>);
      else blocks.push(<h3 key={`h-${index}`} style={style}>{renderInline(heading[2])}</h3>);
      index += 1;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index].trim())) {
        quoteLines.push(lines[index].trim().replace(/^>\s?/, ''));
        index += 1;
      }
      blocks.push(
        <blockquote key={`quote-${index}`} style={{ margin: '12px 0', paddingLeft: 14, borderLeft: '3px solid #c7c9ff' }}>
          {quoteLines.map((item, i) => <p key={i}>{renderInline(item)}</p>)}
        </blockquote>,
      );
      continue;
    }

    if (/^[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^[-*•]\s+/.test(lines[index].trim())) {
        items.push(lines[index].trim().replace(/^[-*•]\s+/, ''));
        index += 1;
      }
      blocks.push(
        <ul key={`ul-${index}`} style={{ paddingLeft: 24, margin: '8px 0 14px' }}>
          {items.map((item, i) => <li key={i} style={{ marginBottom: 6 }}>{renderInline(item)}</li>)}
        </ul>,
      );
      continue;
    }

    if (/^\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\d+[.)]\s+/.test(lines[index].trim())) {
        items.push(lines[index].trim().replace(/^\d+[.)]\s+/, ''));
        index += 1;
      }
      blocks.push(
        <ol key={`ol-${index}`} style={{ paddingLeft: 24, margin: '8px 0 14px' }}>
          {items.map((item, i) => <li key={i} style={{ marginBottom: 6 }}>{renderInline(item)}</li>)}
        </ol>,
      );
      continue;
    }

    const paragraphLines = [line];
    index += 1;
    while (
      index < lines.length &&
      lines[index].trim() &&
      !/^(#{1,6}\s+|[-*•]\s+|\d+[.)]\s+|>\s?)/.test(lines[index].trim()) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[index].trim())
    ) {
      paragraphLines.push(lines[index].trim());
      index += 1;
    }
    blocks.push(<p key={`p-${index}`} style={{ margin: '8px 0 14px' }}>{renderInline(paragraphLines.join(' '))}</p>);
  }

  return <div className="summary-markdown">{blocks}</div>;
}

function useTool() {
  const { docs } = useDocuments();
  const { user } = useAuth();
  const [doc, setDoc] = useState('');
  const [difficulty, setDifficulty] = useState('Medium');
  const [kind, setKind] = useState('');
  const [loading, setLoading] = useState(false);

  return { docs, user, doc, setDoc, difficulty, setDifficulty, kind, setKind, loading, setLoading };
}

function SavedList({
  records,
  onSelect,
  label,
}: {
  records: SavedRecord[];
  onSelect: (record: SavedRecord) => void;
  label: string;
}) {
  return (
    <div style={{ marginTop: 18, borderTop: '1px solid #e8e8f0', paddingTop: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <History size={16} />
        <strong>Previously saved {label}</strong>
      </div>
      {records.length === 0 ? (
        <p className="form-footnote">Your saved {label} will appear here after generation.</p>
      ) : (
        <div style={{ display: 'grid', gap: 8 }}>
          {records.map(record => (
            <button
              type="button"
              key={record.id}
              onClick={() => onSelect(record)}
              style={{
                textAlign: 'left',
                border: '1px solid #e5e5ef',
                borderRadius: 10,
                padding: '10px 12px',
                background: '#fff',
                color: 'inherit',
                cursor: 'pointer',
              }}
            >
              <strong>{record.title || `Saved ${label}`}</strong>
              <span style={{ display: 'block', fontSize: 12, opacity: 0.65, marginTop: 4 }}>
                {new Date(record.created_at).toLocaleString()}
                {typeof record.score === 'number' ? ` · Score: ${record.score}` : ''}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function saveErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Could not save this item to your account.';
}

// ==========================================
// PDF SUMMARIZER - GEMINI + SUPABASE SAVE
// ==========================================

export function Summarizer() {
  const t = useTool();
  const location = useLocation();
  const [summary, setSummary] = useState('');
  const [error, setError] = useState('');
  const [saveMessage, setSaveMessage] = useState('');
  const [includeChapter, setIncludeChapter] = useState(false);
  const [saved, setSaved] = useState<SavedRecord[]>([]);

  async function loadSaved() {
    if (!supabase || !t.user) return;
    const { data, error: loadError } = await supabase
      .from('summaries')
      .select('id,title,content,created_at')
      .eq('user_id', t.user.id)
      .order('created_at', { ascending: false })
      .limit(10);
    if (loadError) {
      setError(`Could not load saved summaries: ${loadError.message}`);
      return;
    }
    setSaved((data ?? []) as SavedRecord[]);
  }

  useEffect(() => { void loadSaved(); }, [t.user?.id]);

  useEffect(() => {
    const item = (location.state as { historyItem?: SavedRecord } | null)?.historyItem;
    if (item && typeof item.content === 'string') {
      setSummary(item.content);
      setSaveMessage(`Opened saved summary: ${item.title || 'Saved summary'}`);
    }
  }, [location.state]);

  async function generateSummary() {
    if (!t.doc || !t.kind || t.loading) return;
    if (!supabase || !t.user) {
      setError('Please sign in again before saving your summary.');
      return;
    }

    t.setLoading(true);
    setError('');
    setSaveMessage('');
    setSummary('');

    const selectedDoc = t.docs.find(item => item.id === t.doc);
    const prompt = `
You are an AI study assistant.
Read the selected PDF and generate a summary.

Summary type: ${t.kind}
Difficulty level: ${t.difficulty}
Chapter-wise breakdown: ${includeChapter ? 'Yes' : 'No'}

Instructions:
1. Use the uploaded PDF as your primary source.
2. Explain concepts clearly.
3. Include important topics and definitions.
4. Include key points useful for university exams.
5. Do not invent information absent from the PDF.
6. If requested, organize the summary chapter by chapter.
7. Use clear Markdown headings, bold labels, bullet points and numbered lists.
8. Make the language appropriate for the selected difficulty.
9. Do not include raw Markdown code fences around the complete response.
Generate the summary now.`;

    try {
      const result = await askGemini(prompt, t.doc);
      setSummary(result);

      const { data, error: saveError } = await supabase
        .from('summaries')
        .insert({
          user_id: t.user.id,
          document_id: t.doc,
          title: `${selectedDoc?.name ?? 'PDF'} · ${t.kind}`,
          content: result,
        })
        .select('id,title,content,created_at')
        .single();

      if (saveError) throw saveError;
      setSaved(current => [data as SavedRecord, ...current.filter(item => item.id !== data.id)]);
      setSaveMessage('Summary generated and saved to your account.');
    } catch (err) {
      setError(saveErrorMessage(err));
    } finally {
      t.setLoading(false);
    }
  }

  async function copySummary() {
    if (!summary) return;
    try { await navigator.clipboard.writeText(summary); }
    catch { setError('Unable to copy summary. Please try again.'); }
  }

  function downloadSummary() {
    if (!summary) return;
    const blob = new Blob([summary], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'EduPrompt-AI-Summary.txt';
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <PageHeader eyebrow="UNDERSTAND THE BIG PICTURE" title="PDF summarizer" description="Turn dense study material into a clear overview you can revise with confidence." />
      <div className="tool-layout">
        <Card>
          <div className="card-heading"><div><h3>Customize your summary</h3><p>Choose the source and format that fits your goal.</p></div><FileText className="muted-icon" /></div>
          <Field label="Select document">
            <select value={t.doc} onChange={e => t.setDoc(e.target.value)}>
              <option value="">Choose an uploaded PDF</option>
              {t.docs.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
          <Field label="Summary type">
            <select value={t.kind} onChange={e => t.setKind(e.target.value)}>
              <option value="">Select summary format</option>
              <option>Quick overview</option><option>Detailed summary</option><option>Chapter-wise summary</option><option>Exam revision</option>
            </select>
          </Field>
          <Field label="Difficulty level">
            <select value={t.difficulty} onChange={e => t.setDifficulty(e.target.value)}>
              <option>Beginner</option><option>Medium</option><option>Advanced</option>
            </select>
          </Field>
          <label className="check-option">
            <input type="checkbox" checked={includeChapter} onChange={e => setIncludeChapter(e.target.checked)} />
            Include chapter-wise breakdown
          </label>
          <Button disabled={!t.doc || !t.kind || t.loading} onClick={generateSummary}>
            <Sparkles size={16} />{t.loading ? 'Generating summary...' : 'Generate summary'}
          </Button>
          <p className="form-footnote">Powered by Gemini AI and your private Supabase PDF storage.</p>
          {error && <Notice>{error}</Notice>}
          {saveMessage && <Notice>{saveMessage}</Notice>}
          <SavedList records={saved} label="summaries" onSelect={record => setSummary(record.content ?? '')} />
        </Card>
        <Card className="output-card">
          <div className="output-heading">
            <div><span className="output-icon"><Sparkles size={17} /></span><div><h3>Summary workspace</h3><p>Your generated content will appear here.</p></div></div>
            <div className="output-tools">
              <button className="icon-btn" title="Copy summary" onClick={copySummary} disabled={!summary}><Copy size={16} /></button>
              <button className="icon-btn" title="Download summary" onClick={downloadSummary} disabled={!summary}><Download size={16} /></button>
            </div>
          </div>
          {t.loading ? (
            <div className="output-placeholder"><Sparkles size={28} /><b>Gemini is reading your PDF...</b><span>Please wait while your summary is generated.</span></div>
          ) : summary ? (
            <div className="summary-content" style={{ lineHeight: 1.8, padding: 16, overflowWrap: 'anywhere' }}><MarkdownContent content={summary} /></div>
          ) : (
            <div className="output-placeholder"><div className="output-empty-icon"><FileText size={25} /></div><b>Your summary starts here</b><span>Select a document and summary format, then generate your overview.</span></div>
          )}
        </Card>
      </div>
    </>
  );
}

// ==========================================
// MCQ GENERATOR - GEMINI + SUPABASE SAVE
// ==========================================

type MCQ = {
  question: string;
  options: string[];
  correctAnswer: number;
  explanation: string;
};

function parseMCQs(raw: string): MCQ[] {
  const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
  const firstArray = cleaned.indexOf('[');
  const lastArray = cleaned.lastIndexOf(']');
  if (firstArray < 0 || lastArray < firstArray) {
    throw new Error('Gemini did not return quiz data in the expected format. Please generate again.');
  }
  const parsed: unknown = JSON.parse(cleaned.slice(firstArray, lastArray + 1));
  if (!Array.isArray(parsed)) throw new Error('The quiz response format was invalid.');

  const questions = parsed.map((rawItem: unknown, index: number): MCQ => {
    const item = rawItem as Record<string, unknown>;
    const rawOptions = Array.isArray(item.options)
      ? item.options
      : item.options && typeof item.options === 'object'
        ? Object.values(item.options as Record<string, unknown>)
        : [];
    const options = rawOptions.map((option: unknown) => String(option));
    let answer: string | number = (item.correctAnswer ?? item.answer ?? item.correct_answer ?? 0) as string | number;

    if (typeof answer === 'string') {
      const letter = answer.trim().toUpperCase().match(/^[A-D]$/);
      if (letter) answer = letter[0].charCodeAt(0) - 65;
      else answer = options.findIndex((option: string) => option.trim().toLowerCase() === String(answer).trim().toLowerCase());
    }

    const correctAnswer = Number(answer);
    if (
      typeof item.question !== 'string' ||
      options.length !== 4 ||
      !Number.isInteger(correctAnswer) ||
      correctAnswer < 0 ||
      correctAnswer > 3
    ) {
      throw new Error(`Question ${index + 1} was incomplete. Please generate the quiz again.`);
    }

    return {
      question: item.question,
      options,
      correctAnswer,
      explanation: String(item.explanation ?? 'No explanation was provided.'),
    };
  });

  if (!questions.length) throw new Error('No questions were returned. Please try again.');
  return questions;
}

export function QuizGenerator() {
  const t = useTool();
  const location = useLocation();
  const [count, setCount] = useState('10');
  const [questions, setQuestions] = useState<MCQ[]>([]);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [showResults, setShowResults] = useState(false);
  const [error, setError] = useState('');
  const [saveMessage, setSaveMessage] = useState('');
  const [saved, setSaved] = useState<SavedRecord[]>([]);
  const [quizId, setQuizId] = useState<string | null>(null);

  async function loadSaved() {
    if (!supabase || !t.user) return;
    const { data, error: loadError } = await supabase
      .from('quizzes')
      .select('id,title,questions,score,created_at')
      .eq('user_id', t.user.id)
      .order('created_at', { ascending: false })
      .limit(10);
    if (loadError) { setError(`Could not load saved quizzes: ${loadError.message}`); return; }
    setSaved((data ?? []) as SavedRecord[]);
  }

  useEffect(() => { void loadSaved(); }, [t.user?.id]);

  useEffect(() => {
    const item = (location.state as { historyItem?: SavedRecord } | null)?.historyItem;
    if (item && Array.isArray(item.questions)) {
      setQuestions(item.questions as MCQ[]);
      setAnswers({});
      setShowResults(false);
      setQuizId(item.id);
      setSaveMessage(`Opened saved quiz: ${item.title || 'Saved quiz'}`);
    }
  }, [location.state]);


  async function generateQuiz() {
    if (!t.doc || t.loading) return;
    if (!supabase || !t.user) { setError('Please sign in again before saving your quiz.'); return; }

    t.setLoading(true);
    setError('');
    setSaveMessage('');
    setQuestions([]);
    setAnswers({});
    setShowResults(false);
    setQuizId(null);

    const selectedDoc = t.docs.find(item => item.id === t.doc);
    const prompt = `
You are an expert university-level exam question setter.
Read the selected PDF and create exactly ${count} multiple-choice questions.
Difficulty: ${t.difficulty}
Rules:
1. Every question must be based on the selected PDF.
2. Each question must have exactly four answer options.
3. Only one option must be correct.
4. Avoid duplicate or ambiguous questions.
5. Cover different important concepts from the PDF.
6. Write clear questions suitable for university exam practice.
7. Include a short explanation for the correct answer.
8. Do not invent facts that are not supported by the PDF.
9. Return ONLY a valid JSON array, without Markdown fences or surrounding text.
Use this exact structure:
[
  {
    "question": "Question text",
    "options": ["Option A", "Option B", "Option C", "Option D"],
    "correctAnswer": 0,
    "explanation": "Short explanation based on the PDF."
  }
]
correctAnswer must be a zero-based number from 0 to 3.`;

    try {
      const result = await askGemini(prompt, t.doc);
      const generatedQuestions = parseMCQs(result);
      setQuestions(generatedQuestions);

      const { data, error: saveError } = await supabase
        .from('quizzes')
        .insert({
          user_id: t.user.id,
          title: `${selectedDoc?.name ?? 'PDF'} · ${count} ${t.difficulty} MCQs`,
          description: `Generated from ${selectedDoc?.name ?? 'selected PDF'}`,
          questions: generatedQuestions,
        })
        .select('id,title,questions,score,created_at')
        .single();

      if (saveError) throw saveError;
      setQuizId(data.id);
      setSaved(current => [data as SavedRecord, ...current.filter(item => item.id !== data.id)]);
      setSaveMessage('Quiz generated and saved to your account.');
    } catch (err) {
      setError(saveErrorMessage(err));
    } finally {
      t.setLoading(false);
    }
  }

  const score = questions.reduce(
    (total, question, index) => total + (answers[index] === question.correctAnswer ? 1 : 0),
    0,
  );

  async function submitQuiz() {
    if (Object.keys(answers).length !== questions.length) return;
    setShowResults(true);
    if (!supabase || !quizId) return;
    const { error: updateError } = await supabase
      .from('quizzes')
      .update({ score })
      .eq('id', quizId)
      .eq('user_id', t.user?.id ?? '');
    if (updateError) setError(`Your score is shown, but could not be saved: ${updateError.message}`);
    else setSaveMessage(`Your score (${score}/${questions.length}) was saved.`);
    await loadSaved();
  }

  function loadQuiz(record: SavedRecord) {
    const loadedQuestions = Array.isArray(record.questions) ? record.questions : [];
    setQuestions(loadedQuestions);
    setAnswers({});
    setShowResults(false);
    setQuizId(record.id);
    setError('');
    setSaveMessage('Loaded a previously saved quiz.');
  }

  function downloadQuiz() {
    if (!questions.length) return;
    const content = questions.map((question, index) => {
      const options = question.options.map((option, i) => `   ${String.fromCharCode(65 + i)}. ${option}`).join('\n');
      return `${index + 1}. ${question.question}\n${options}\nCorrect answer: ${String.fromCharCode(65 + question.correctAnswer)}. ${question.options[question.correctAnswer]}\nExplanation: ${question.explanation}`;
    }).join('\n\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'EduPrompt-AI-Practice-Quiz.txt';
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <PageHeader eyebrow="PRACTICE WITH PURPOSE" title="MCQ generator" description="Create focused multiple-choice practice from your study materials." />
      <div className="tool-layout">
        <Card>
          <div className="card-heading"><div><h3>Quiz configuration</h3><p>Set up a practice session for your topic.</p></div><ListChecks className="muted-icon" /></div>
          <Field label="Source document">
            <select value={t.doc} onChange={e => t.setDoc(e.target.value)}>
              <option value="">Choose an uploaded PDF</option>
              {t.docs.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
          <Field label="Number of questions">
            <div className="choice-row">
              {['5', '10', '15', '20'].map(n => (
                <button type="button" key={n} className={`choice ${count === n ? 'selected' : ''}`} onClick={() => setCount(n)}>{n}</button>
              ))}
            </div>
          </Field>
          <Field label="Difficulty">
            <div className="choice-row">
              {['Easy', 'Medium', 'Hard'].map(n => (
                <button type="button" key={n} className={`choice ${t.difficulty === n ? 'selected' : ''}`} onClick={() => t.setDifficulty(n)}>{n}</button>
              ))}
            </div>
          </Field>
          <Button disabled={!t.doc || t.loading} onClick={generateQuiz}><Sparkles size={16} />{t.loading ? 'Generating questions...' : 'Generate MCQs'}</Button>
          <p className="form-footnote">Questions and explanations are generated from your selected PDF using Gemini AI.</p>
          {error && <Notice>{error}</Notice>}
          {saveMessage && <Notice>{saveMessage}</Notice>}
          <SavedList records={saved} label="quizzes" onSelect={loadQuiz} />
        </Card>
        <Card className="output-card">
          <div className="output-heading">
            <div><span className="output-icon"><ListChecks size={17} /></span><div><h3>Practice quiz</h3><p>{questions.length ? `${questions.length} questions · ${t.difficulty} level` : `${count} questions · ${t.difficulty} level`}</p></div></div>
            {questions.length > 0 && <div className="output-tools"><button className="icon-btn" title="Download quiz" onClick={downloadQuiz}><Download size={16} /></button></div>}
          </div>
          {t.loading ? (
            <div className="output-placeholder"><Sparkles size={28} /><b>Gemini is preparing your questions...</b><span>Reading your selected PDF and creating exam practice questions.</span></div>
          ) : questions.length === 0 ? (
            <div className="output-placeholder"><div className="output-empty-icon"><CircleHelp size={25} /></div><b>Your questions will appear here</b><span>Select a PDF and quiz settings, then click Generate MCQs.</span></div>
          ) : (
            <div style={{ padding: '12px 4px' }}>
              {showResults && <div style={{ padding: 16, marginBottom: 18, borderRadius: 12, background: '#f1efff' }}><h3 style={{ margin: '0 0 6px' }}>Your score: {score} / {questions.length}</h3><p style={{ margin: 0 }}>{Math.round((score / questions.length) * 100)}% correct</p></div>}
              {questions.map((question, questionIndex) => (
                <div key={questionIndex} style={{ padding: '18px 4px', borderBottom: '1px solid #e8e8f0' }}>
                  <h3 style={{ margin: '0 0 14px', lineHeight: 1.5 }}>{questionIndex + 1}. {question.question}</h3>
                  <div style={{ display: 'grid', gap: 9 }}>
                    {question.options.map((option, optionIndex) => {
                      const selected = answers[questionIndex] === optionIndex;
                      const correct = question.correctAnswer === optionIndex;
                      const showCorrect = showResults && correct;
                      const showWrong = showResults && selected && !correct;
                      return (
                        <button
                          type="button"
                          key={optionIndex}
                          disabled={showResults}
                          onClick={() => setAnswers(current => ({ ...current, [questionIndex]: optionIndex }))}
                          style={{
                            display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left',
                            padding: '12px 14px', borderRadius: 10,
                            border: showCorrect ? '1px solid #22a06b' : showWrong ? '1px solid #dc5555' : selected ? '1px solid #7770ed' : '1px solid #e3e4ee',
                            background: showCorrect ? '#effaf4' : showWrong ? '#fff2f2' : selected ? '#f3f1ff' : '#ffffff',
                            color: 'inherit', cursor: showResults ? 'default' : 'pointer',
                          }}
                        >
                          <strong>{String.fromCharCode(65 + optionIndex)}.</strong><span>{option}</span>
                          {showCorrect && <CheckCircle2 size={17} />}
                        </button>
                      );
                    })}
                  </div>
                  {showResults && (
                    <div style={{ marginTop: 12, padding: 12, borderRadius: 10, background: '#f7f7fb' }}>
                      <strong>{answers[questionIndex] === question.correctAnswer ? 'Correct!' : `Correct answer: ${String.fromCharCode(65 + question.correctAnswer)}. ${question.options[question.correctAnswer]}`}</strong>
                      <p style={{ margin: '6px 0 0', lineHeight: 1.6 }}>{question.explanation}</p>
                    </div>
                  )}
                </div>
              ))}
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 20 }}>
                {!showResults ? (
                  <Button disabled={Object.keys(answers).length !== questions.length} onClick={submitQuiz}><CheckCircle2 size={16} />Submit answers</Button>
                ) : (
                  <Button variant="secondary" onClick={() => { setAnswers({}); setShowResults(false); }}>Try again</Button>
                )}
                <Button variant="secondary" onClick={generateQuiz} disabled={t.loading}><Sparkles size={16} />Generate new quiz</Button>
              </div>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

// ==========================================
// STUDY NOTES - GEMINI + SUPABASE SAVE
// ==========================================

export function StudyNotes() {
  const t = useTool();
  const location = useLocation();
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [saveMessage, setSaveMessage] = useState('');
  const [saved, setSaved] = useState<SavedRecord[]>([]);

  async function loadSaved() {
    if (!supabase || !t.user) return;
    const { data, error: loadError } = await supabase
      .from('study_notes')
      .select('id,title,content,created_at')
      .eq('user_id', t.user.id)
      .order('created_at', { ascending: false })
      .limit(10);
    if (loadError) { setError(`Could not load saved study notes: ${loadError.message}`); return; }
    setSaved((data ?? []) as SavedRecord[]);
  }

  useEffect(() => { void loadSaved(); }, [t.user?.id]);

  useEffect(() => {
    const item = (location.state as { historyItem?: SavedRecord } | null)?.historyItem;
    if (item && typeof item.content === 'string') {
      setNotes(item.content);
      setSaveMessage(`Opened saved study notes: ${item.title || 'Saved notes'}`);
    }
  }, [location.state]);


  async function generateStudyNotes() {
    if (!t.doc || !t.kind || t.loading) return;
    if (!supabase || !t.user) { setError('Please sign in again before saving your notes.'); return; }

    t.setLoading(true);
    setError('');
    setSaveMessage('');
    setNotes('');
    const selectedDoc = t.docs.find(item => item.id === t.doc);
    const prompt = `
You are an expert university study-notes assistant.
Read the selected PDF and create study notes.
Note style: ${t.kind}
Detail level: ${t.difficulty}
Instructions:
1. Use the selected PDF as the primary and authoritative source.
2. Do not invent facts, definitions, formulas, examples, or chapter names not supported by the PDF.
3. Organize notes with clear Markdown headings and subheadings.
4. Highlight important definitions, concepts, formulas, examples, and key points found in the source.
5. For exam-focused notes, prioritize likely examinable concepts and concise revision points without claiming certainty about exam questions.
6. For concise notes, keep explanations short but meaningful.
7. For detailed notes, explain concepts more fully while staying faithful to the PDF.
8. If information is missing or unclear in the PDF, say so rather than guessing.
9. Use bullet points and numbered lists where useful.
10. Do not include Markdown code fences around the entire response.
Generate the study notes now.`;

    try {
      const result = await askGemini(prompt, t.doc);
      setNotes(result);
      const { data, error: saveError } = await supabase
        .from('study_notes')
        .insert({
          user_id: t.user.id,
          title: `${selectedDoc?.name ?? 'PDF'} · ${t.kind}`,
          content: result,
        })
        .select('id,title,content,created_at')
        .single();
      if (saveError) throw saveError;
      setSaved(current => [data as SavedRecord, ...current.filter(item => item.id !== data.id)]);
      setSaveMessage('Study notes generated and saved to your account.');
    } catch (err) {
      setError(saveErrorMessage(err));
    } finally {
      t.setLoading(false);
    }
  }

  async function copyNotes() {
    if (!notes) return;
    try { await navigator.clipboard.writeText(notes); }
    catch { setError('Unable to copy notes. Please try again.'); }
  }

  function downloadNotes() {
    if (!notes) return;
    const blob = new Blob([notes], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'EduPrompt-AI-Study-Notes.txt';
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <PageHeader eyebrow="MAKE KNOWLEDGE STICK" title="Study notes" description="Create organized revision notes from the material you are learning." />
      <div className="tool-layout">
        <Card>
          <div className="card-heading"><div><h3>Note settings</h3><p>Choose a source document to prepare your notes.</p></div><BookOpen className="muted-icon" /></div>
          <Field label="Select document">
            <select value={t.doc} onChange={e => t.setDoc(e.target.value)}>
              <option value="">Choose an uploaded PDF</option>
              {t.docs.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
          <Field label="Note style">
            <select value={t.kind} onChange={e => t.setKind(e.target.value)}>
              <option value="">Choose a style</option>
              <option>Concise revision notes</option><option>Detailed topic notes</option><option>Exam-focused notes</option><option>Definitions and key terms</option>
            </select>
          </Field>
          <Field label="Detail level">
            <select value={t.difficulty} onChange={e => t.setDifficulty(e.target.value)}>
              <option>Beginner</option><option>Medium</option><option>Advanced</option>
            </select>
          </Field>
          <Button disabled={!t.doc || !t.kind || t.loading} onClick={generateStudyNotes}><Sparkles size={16} />{t.loading ? 'Generating notes...' : 'Generate study notes'}</Button>
          <p className="form-footnote">Notes are generated by Gemini AI using your selected PDF in private Supabase storage.</p>
          {error && <Notice>{error}</Notice>}
          {saveMessage && <Notice>{saveMessage}</Notice>}
          <SavedList records={saved} label="study notes" onSelect={record => setNotes(record.content ?? '')} />
        </Card>
        <Card className="output-card">
          <div className="output-heading">
            <div><span className="output-icon"><BookOpen size={17} /></span><div><h3>Notes workspace</h3><p>Your structured revision material will appear here.</p></div></div>
            <div className="output-tools">
              <button className="icon-btn" title="Copy notes" onClick={copyNotes} disabled={!notes}><Copy size={16} /></button>
              <button className="icon-btn" title="Download notes" onClick={downloadNotes} disabled={!notes}><Download size={16} /></button>
            </div>
          </div>
          {t.loading ? (
            <div className="output-placeholder"><Sparkles size={28} /><b>Gemini is preparing your study notes...</b><span>Reading your selected PDF and organizing the important information.</span></div>
          ) : notes ? (
            <div className="summary-content" style={{ lineHeight: 1.8, padding: 16, overflowWrap: 'anywhere' }}><MarkdownContent content={notes} /></div>
          ) : (
            <div className="output-placeholder"><div className="output-empty-icon"><BookOpen size={25} /></div><b>Your study notes will appear here</b><span>Select a PDF and note style, then generate your revision notes.</span></div>
          )}
        </Card>
      </div>
    </>
  );
}
