import { useState } from 'react';
import { BookOpen, FileVideo, Link, ListChecks, Sparkles, Timer, Video } from 'lucide-react';
import { Button, Card, Field, Notice, PageHeader } from '../components/ui';
import { generateVideoPack, prepareVideo } from '../lib/videoLearning';
import type { VideoPack } from '../lib/videoLearning';
import './VideoLearning.css';

const time=(seconds:number)=>Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');

export default function VideoLearning() {
  const [kind,setKind]=useState<'youtube'|'file'>('youtube');
  const [url,setUrl]=useState('');
  const [seconds,setSeconds]=useState(15);
  const [file,setFile]=useState<File|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [pack,setPack]=useState<VideoPack|null>(null);
  const [choices,setChoices]=useState<Record<number,number>>({});
  async function generate() {
    if(busy) return;
    setError('');setPack(null);setChoices({});setBusy(true);
    try {
      const source=kind==='youtube'?{kind:'youtube' as const,url:url.trim(),seconds}:
        file?await prepareVideo(file):null;
      if(!source) throw new Error('Choose a video first.');
      setPack(await generateVideoPack(source));
    } catch(e) {setError(e instanceof Error?e.message:'Video processing failed.');}
    finally {setBusy(false);}
  }
  function choose(next:'youtube'|'file') {
    setKind(next);setPack(null);setError('');setChoices({});
  }
  return <>
    <PageHeader title="Video Learning" description="Turn an educational video into a summary, timestamped notes and a practice quiz." />
    <div className="video-learning-layout">
      <Card className="video-input-card">
        <div className="video-mode-tabs" role="group" aria-label="Choose video source">
          <Button type="button" variant={kind==='youtube'?'primary':'secondary'} disabled={busy} aria-pressed={kind==='youtube'} onClick={()=>choose('youtube')}><Link size={17}/> YouTube link</Button>
          <Button type="button" variant={kind==='file'?'primary':'secondary'} disabled={busy} aria-pressed={kind==='file'} onClick={()=>choose('file')}><FileVideo size={17}/> Upload video</Button>
        </div>
        <form onSubmit={e=>{e.preventDefault();void generate();}}>
          {kind==='youtube'?<><Field label="Public YouTube video URL">
            <input type="url" required placeholder="https://www.youtube.com/watch?v=…" value={url} onChange={e=>setUrl(e.target.value)} disabled={busy}/>
          </Field><Field label="Analysis window">
            <select value={seconds} onChange={e=>setSeconds(Number(e.target.value))} disabled={busy}>
              {[5,15,30,60].map(s=><option key={s} value={s}>First {s} seconds</option>)}
            </select>
          </Field></>:<Field label="MP4 or WebM (up to 3 MB and 60 seconds)">
            <input type="file" accept="video/mp4,video/webm" required onChange={e=>setFile(e.target.files?.[0]??null)} disabled={busy}/>
          </Field>}
          <p className="video-hint">{kind==='youtube'?'Choose a window shorter than the video. Gemini receives the public video link and the requested analysis window.':'Choose a short educational clip from your device.'} Only submit media you are authorized to share with Gemini. EduPrompt does not save this video or study pack in the preview.</p>
          <Button type="submit" disabled={busy||(kind==='youtube'?!url.trim():!file)}><Sparkles size={17}/>{busy?'Analyzing video…':'Generate study pack'}</Button>
        </form>
        {busy&&<p role="status" className="video-hint">Video analysis may take up to a minute.</p>}
        {error&&<div role="alert"><Notice>{error}</Notice></div>}
      </Card>
      {pack?.status==='insufficient_content'&&<Card><Notice>Not enough educational content was detected. Try another video.</Notice></Card>}
      {!pack&&!busy&&!error&&<Card className="video-empty"><Video size={36}/><h3>Your study pack will appear here</h3><p>Choose a video and generate study material.</p></Card>}
      {pack?.status==='ready'&&<>
        <Card className="video-result">
          <h3><BookOpen size={19}/> Summary</h3><p>{pack.summary}</p>
        </Card>
        <Card className="video-result">
          <h3><Timer size={19}/> Timestamped notes</h3>
          <p className="video-hint">AI-estimated timestamps, not independently verified.</p>
          <ol className="video-notes">{pack.notes.map((note,i)=><li key={i}><span>{time(note.second)}</span><p>{note.text}</p></li>)}</ol>
        </Card>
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
