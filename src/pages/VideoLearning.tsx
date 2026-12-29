import { useEffect, useRef, useState } from 'react';
import { BookOpen, FileVideo, Link, ListChecks, Sparkles, Timer, Video, ChevronRight, ExternalLink, MessageCircle, Send } from 'lucide-react';
import { Button, Card, Field, Notice, PageHeader } from '../components/ui';
import { generateVideoPack, prepareVideo, askVideoChapter } from '../lib/videoLearning';
import type { VideoPack } from '../lib/videoLearning';
import { time, parseVideoStart, timestampLink, chapterKey, retainChapter, nextChapter, MAX_LECTURE_SECONDS } from '../lib/videoChapters';
import { historyForChapter, recordVideoTurn, pruneVideoChats, VIDEO_ABSTENTION, MAX_VIDEO_QUESTION } from '../lib/videoChat';
import type { VideoChats } from '../lib/videoChat';
import './VideoLearning.css';

export default function VideoLearning() {
  const [kind,setKind]=useState<'youtube'|'file'>('youtube');
  const [url,setUrl]=useState('');
  const [seconds,setSeconds]=useState(15);
  const [start,setStart]=useState('0:00');
  const [file,setFile]=useState<File|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [pack,setPack]=useState<VideoPack|null>(null);
  const [chapters,setChapters]=useState<VideoPack[]>([]);
  const [choices,setChoices]=useState<Record<number,number>>({});
  const [chats,setChats]=useState<VideoChats>({});
  const [question,setQuestion]=useState('');
  const [askBusy,setAskBusy]=useState(false);
  const [askError,setAskError]=useState('');
  const locked=busy||askBusy;
  const activeChapterKey=pack?.sourceKind==='youtube'?chapterKey(pack):'';
  const activeTurns=activeChapterKey?chats[activeChapterKey]??[]:[];
  const threadRef=useRef<HTMLDivElement|null>(null);
  useEffect(()=>{
    const thread=threadRef.current;
    if(thread) thread.scrollTop=thread.scrollHeight;
  },[activeChapterKey,activeTurns.length]);
  function resetQuestion() { setQuestion('');setAskError(''); }
  async function ask() {
    if(locked||!pack||pack.sourceKind!=='youtube'||!question.trim()) return;
    const selected=pack;
    const text=question.trim();
    setAskBusy(true);setAskError('');
    try {
      const reply=await askVideoChapter(selected,text,historyForChapter(selected,chats));
      setChats(old=>recordVideoTurn(old,selected,{question:text,reply}));
      setQuestion('');
    } catch(e) {setAskError(e instanceof Error?e.message:'Video question failed. Try again.');}
    finally {setAskBusy(false);}
  }
  async function generate() {
    if(locked) return;
    setError('');setBusy(true);
    try {
      const startSeconds=kind==='youtube'?parseVideoStart(start):0;
      if(startSeconds===null||startSeconds+seconds>MAX_LECTURE_SECONDS)
        throw new Error('Enter a valid start time and chapter within the first two hours.');
      const source=kind==='youtube'?{kind:'youtube' as const,url:url.trim(),seconds,startSeconds}:
        file?await prepareVideo(file):null;
      if(!source) throw new Error('Choose a video first.');
      const result=await generateVideoPack(source);
      if(result.status==='insufficient_content') {
        setError('Not enough educational content was detected in this window. Choose another chapter or video.');
        return;
      }
      setPack(result);setChoices({});resetQuestion();
      if(result.sourceKind==='youtube') {
        const retained=retainChapter(chapters,result);
        setChapters(retained);
        setChats(old=>pruneVideoChats(old,retained));
      }
    } catch(e) {setError(e instanceof Error?e.message:'Video processing failed.');}
    finally {setBusy(false);}
  }
  function choose(next:'youtube'|'file') {
    setKind(next);setPack(null);setError('');setChoices({});resetQuestion();
  }
  const showChapter=(chapter:VideoPack)=>{
    setPack(chapter);setChoices({});setError('');resetQuestion();
  };
  const next=pack?nextChapter(pack):null;
  const scheduleNext=()=>{
    if(!next||!pack?.sourceUrl) return;
    setKind('youtube');setUrl(pack.sourceUrl);setStart(time(next.startSeconds));setSeconds(next.seconds);setError('');
    document.getElementById('video-study-form')?.scrollIntoView({behavior:'smooth',block:'start'});
  };
  const durationOptions=[...new Set([5,15,30,60,120,seconds])].sort((a,b)=>a-b);
  return <>
    <PageHeader title="Video Learning" description="Turn an educational video into a summary, timestamped notes and a practice quiz." />
    <div className="video-learning-layout">
      <Card className="video-input-card">
        <div className="video-mode-tabs" role="group" aria-label="Choose video source">
          <Button type="button" variant={kind==='youtube'?'primary':'secondary'} disabled={locked} aria-pressed={kind==='youtube'} onClick={()=>choose('youtube')}><Link size={17}/> YouTube link</Button>
          <Button type="button" variant={kind==='file'?'primary':'secondary'} disabled={locked} aria-pressed={kind==='file'} onClick={()=>choose('file')}><FileVideo size={17}/> Upload video</Button>
        </div>
        <form id="video-study-form" onSubmit={e=>{e.preventDefault();void generate();}}>
          {kind==='youtube'?<><Field label="Public YouTube video URL">
            <input type="url" required placeholder="https://www.youtube.com/watch?v=…" value={url} onChange={e=>setUrl(e.target.value)} disabled={locked}/>
          </Field><div className="video-window-fields">
            <Field label="Chapter start (MM:SS or HH:MM:SS)">
              <input value={start} onChange={e=>setStart(e.target.value)} placeholder="0:00" required disabled={locked}/>
            </Field>
            <Field label="Chapter length">
              <select value={seconds} onChange={e=>setSeconds(Number(e.target.value))} disabled={locked}>
                {durationOptions.map(s=><option key={s} value={s}>{s===120?'2 minutes':s+' seconds'}</option>)}
              </select>
            </Field>
          </div></>:<Field label="MP4 or WebM (up to 3 MB and 60 seconds)">
            <input type="file" accept="video/mp4,video/webm" required onChange={e=>setFile(e.target.files?.[0]??null)} disabled={locked}/>
          </Field>}
          <p className="video-hint">{kind==='youtube'?'Choose a start and chapter length within the video (up to the first two hours). Gemini receives the link and requested window; each chapter uses an AI request (one retry may occur on a temporary 503 error).':'Choose a short educational clip from your device.'} Only submit media you are authorized to share with Gemini. Study packs are held in this page only, not saved to your account.</p>
          <Button type="submit" disabled={locked||(kind==='youtube'?!url.trim():!file)}><Sparkles size={17}/>{busy?'Analyzing video…':'Generate study pack'}</Button>
        </form>
        {busy&&<p role="status" className="video-hint">Video analysis may take up to a minute.</p>}
        {error&&<div role="alert"><Notice>{error}</Notice>
          {kind==='youtube'&&seconds>30&&/UPSTREAM_TEMPORARY|timed out/i.test(error)&&
            <Button type="button" variant="secondary" disabled={locked} onClick={()=>{setSeconds(30);setError('');}}>
              Use a 30-second chapter
            </Button>}
        </div>}
      </Card>
      {kind==='youtube'&&chapters.length>0&&<Card className="video-chapter-card">
        <div className="video-chapter-heading"><h3>Session chapters</h3><span>{chapters.length} generated</span></div>
        <a className="video-source-link" href={chapters[0].sourceUrl!} target="_blank" rel="noopener noreferrer">View source video <ExternalLink size={14}/></a>
        <div className="video-chapter-list" aria-label="Generated chapters">
          {chapters.map(chapter=><button key={chapterKey(chapter)} type="button" className={'video-chapter'+(pack&&chapterKey(pack)===chapterKey(chapter)?' active':'')} disabled={locked}
            aria-pressed={Boolean(pack&&chapterKey(pack)===chapterKey(chapter))} onClick={()=>showChapter(chapter)}>
            <span><b>{time(chapter.startSeconds)} – {time(chapter.startSeconds+chapter.analysisSeconds)}</b><small>{chapter.summary}</small></span><ChevronRight size={16}/>
          </button>)}
        </div>
        {next&&<Button type="button" variant="secondary" disabled={locked} onClick={scheduleNext}>Prepare next chapter <ChevronRight size={16}/></Button>}
        <p className="video-hint">Ranges are requested windows, not confirmed video duration. Up to 24 chapters from one video stay available until you leave or reload this page.</p>
      </Card>}
      {!pack&&!busy&&!error&&<Card className="video-empty"><Video size={36}/><h3>Your study pack will appear here</h3><p>Choose a video and generate study material.</p></Card>}
      {pack?.status==='ready'&&<>
        <Card className="video-result">
          <h3><BookOpen size={19}/> Summary</h3><p className="video-hint">{pack.sourceKind==='youtube'?'Requested chapter: '+time(pack.startSeconds)+' – '+time(pack.startSeconds+pack.analysisSeconds):'Uploaded video'}</p><p>{pack.summary}</p>
        </Card>
        <Card className="video-result">
          <h3><Timer size={19}/> Timestamped notes</h3>
          <p className="video-hint">AI-estimated timestamps, not independently verified. {pack.sourceKind==='youtube'?'Open a timestamp to review that part of the source video.':''}</p>
          <ol className="video-notes">{pack.notes.map((note,i)=>{
            const link=timestampLink(pack.sourceUrl,note.second);
            return <li key={i}>{link?<a className="video-timestamp" href={link} target="_blank" rel="noopener noreferrer" aria-label={'Open video at '+time(note.second)}>{time(note.second)} <ExternalLink size={12}/></a>:<span>{time(note.second)}</span>}<p>{note.text}</p></li>;
          })}</ol>
        </Card>
        {pack.sourceKind==='youtube'&&<Card className="video-result video-chat-card">
          <div className="video-chat-heading"><h3><MessageCircle size={19}/> Ask this chapter</h3>
            {activeTurns.length>0&&<Button variant="secondary" type="button" disabled={locked} onClick={()=>{
              const key=chapterKey(pack);
              setChats(old=>Object.fromEntries(Object.entries(old).filter(([k])=>k!==key)));
              resetQuestion();
            }}>Clear chat</Button>}
          </div>
          <p className="video-hint">Selected chapter: {time(pack.startSeconds)} – {time(pack.startSeconds+pack.analysisSeconds)}. Gemini receives this video window, your question and up to three previous answered turns. Answers and timestamp estimates are not independently verified.</p>
          {activeTurns.length===0&&<div className="video-chat-suggestions">
            {['Explain the main concept in simple words.','What example is discussed in this chapter?'].map(q=><button key={q} type="button" disabled={locked} onClick={()=>setQuestion(q)}>{q}</button>)}
          </div>}
          {activeTurns.length>0&&<div ref={threadRef} className="video-chat-thread" aria-label="Chapter conversation" aria-live="polite">
            {activeTurns.map((turn,i)=><div key={i} className="video-chat-turn">
              <div className="video-chat-user"><span>You</span><p>{turn.question}</p></div>
              <div className="video-chat-answer"><b>EduPrompt AI</b>
                {turn.reply.status==='insufficient_content'?<p>{VIDEO_ABSTENTION}</p>:turn.reply.claims.map((claim,j)=>{
                  const link=timestampLink(turn.reply.sourceUrl,claim.second);
                  return <div className="video-chat-claim" key={j}><p>{claim.text}</p>
                    <div className="video-chat-evidence">{link&&<a className="video-timestamp" href={link} target="_blank" rel="noopener noreferrer" aria-label={'Review video at '+time(claim.second)}>{time(claim.second)} <ExternalLink size={12}/></a>}<span>{claim.evidence}</span></div>
                  </div>;
                })}
              </div>
            </div>)}
          </div>}
          <form className="video-chat-form" onSubmit={e=>{e.preventDefault();void ask();}}>
            <Field label="Question about this chapter">
              <textarea value={question} onChange={e=>setQuestion(e.target.value)} placeholder="What would you like to understand?" maxLength={MAX_VIDEO_QUESTION} rows={3} disabled={locked} required/>
            </Field>
            <Button type="submit" disabled={locked||!question.trim()}><Send size={16}/>{askBusy?'Analyzing chapter…':'Ask AI'}</Button>
          </form>
          {askBusy&&<p className="video-hint" role="status">Analyzing the selected chapter…</p>}
          {askError&&<div role="alert"><Notice>{askError}</Notice></div>}
          <p className="video-hint">Conversation is temporary and scoped to this chapter. Each question makes a fresh Gemini request. Wait at least 10 seconds between AI requests.</p>
        </Card>}
        <Card className="video-result">
          <h3><ListChecks size={19}/> Practice quiz</h3>
          {pack.quiz.map((q,i)=><fieldset key={i} className="video-question">
            <legend>{i+1}. {q.question}</legend>
            {q.options.map((option,j)=><label key={j} className="video-option">
              <input type="radio" name={'video-q-'+i} checked={choices[i]===j} onChange={()=>setChoices(old=>({...old,[i]:j}))}/>{option}
            </label>)}
            {choices[i]!==undefined&&<p className="video-hint" role="status"><b>{choices[i]===q.answerIndex?'Correct.':'Correct answer: '+q.options[q.answerIndex]+'.'}</b> {q.explanation}</p>}
          </fieldset>)}
        </Card>
      </>}
    </div>
  </>;
}
