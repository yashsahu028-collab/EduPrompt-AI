import StudyJobs,{jobsEnabled} from '../components/StudyJobs';
import {useEffect,useRef,useState} from 'react';
import {BookOpen,Clock,ExternalLink,Layers,ListChecks,Pause,Play,RotateCcw} from 'lucide-react';
import {Button,Field,Notice} from '../components/ui';
import {generateVideoPack} from '../lib/videoLearning';
import type {VideoPack} from '../lib/videoLearning';
import {time,timestampLink} from '../lib/videoChapters';
import {lectureProgress,lectureQuiz,planLecture,runLectureBatch,MAX_LECTURE_CHAPTERS} from '../lib/videoLecture';
import type {LectureRow} from '../lib/videoLecture';
import {lectureSource} from '../lib/videoRag';
import LectureRagPanel from './LectureRagPanel';
type Props={hidden:boolean;disabled:boolean;onRunningChange:(running:boolean)=>void;onOpenChapter:(pack:VideoPack)=>void};
const labels={queued:'Waiting',processing:'Analyzing…',ready:'Ready',insufficient_content:'No usable content',failed:'Failed'};
export default function VideoLecture({hidden,disabled:externalDisabled,onRunningChange,onOpenChapter}:Props){
  const [url,setUrl]=useState('');
  const [start,setStart]=useState('0:00');
  const [end,setEnd]=useState('2:00');
  const [segment,setSegment]=useState(30);
  const [rows,setRows]=useState<LectureRow[]>([]);
  const [running,setRunning]=useState(false);
  const [ragBusy,setRagBusy]=useState(false);
  const disabled=externalDisabled||ragBusy;
  const [pausing,setPausing]=useState(false);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const [choices,setChoices]=useState<Record<string,number>>({});
  const controller=useRef<AbortController|null>(null);
  const mounted=useRef(false);
  useEffect(()=>{
    mounted.current=true;
    return()=>{mounted.current=false;controller.current?.abort();};
  },[]);
  const p=lectureProgress(rows);
  const source=lectureSource(rows[0]?.window.url,rows.flatMap(r=>r.status==='ready'&&r.pack?[r.pack]:[]));
  const quiz=lectureQuiz(rows);
  const answered=quiz.filter(q=>choices[q.key]!==undefined).length;
  const correct=quiz.filter(q=>choices[q.key]===q.answerIndex).length;
  let planned:number|null=null;
  try{planned=planLecture(url,start,end,segment).length;}catch{/* Submit shows the validation message. */}
  async function run(input:LectureRow[],mode:'queued'|'failed'){
    if(disabled||controller.current)return;
    const abort=new AbortController();
    controller.current=abort;
    setRunning(true);setPausing(false);setError('');setNotice('');onRunningChange(true);
    try{
      const result=await runLectureBatch({rows:input,mode,signal:abort.signal,
        generate:window=>generateVideoPack({kind:'youtube',...window}),
        onChange:next=>{if(mounted.current)setRows(next);}});
      if(mounted.current){
        setRows(result.rows);
        setNotice(result.notice??(result.paused?'Paused. Completed chapters remain available.':'Selected chapters processed. Review the coverage and any failed windows.'));
      }
    }catch{if(mounted.current)setError('The lecture job could not complete. Ready chapters remain available.');}
    finally{
      controller.current=null;
      if(mounted.current){setRunning(false);setPausing(false);onRunningChange(false);}
    }
  }
  function begin(){
    if(disabled||running)return;
    setError('');
    try{
      const plan=planLecture(url,start,end,segment);
      const warnings=[];
      if(rows.length)warnings.push('Unsaved batch results and combined quiz choices will be cleared. Saved chapters are not affected.');
      if(plan.length>12)warnings.push('This batch requests '+plan.length+' AI calls plus possible retries. It may take many minutes and consume significant Gemini quota.');
      if(warnings.length&&!window.confirm(warnings.join('\n\n')+'\n\nContinue?'))return;
      setRows(plan);setChoices({});void run(plan,'queued');
    }catch(e){setError(e instanceof Error?e.message:'Invalid lecture range.');}
  }
  function pause(){if(!controller.current)return;setPausing(true);controller.current.abort();}
  return <section className="video-lecture" hidden={hidden} aria-label="Automatic lecture study">
    <div className="video-chat-heading"><h3><Layers size={19}/> Automatic lecture study</h3></div>
    <form className="lecture-form" onSubmit={e=>{e.preventDefault();begin();}}>
      <Field label="Public YouTube lecture URL">
        <input type="url" required value={url} onChange={e=>setUrl(e.target.value)} disabled={disabled||running} placeholder="https://www.youtube.com/watch?v=…"/>
      </Field>
      <div className="video-window-fields">
        <Field label="Start time"><input required value={start} onChange={e=>setStart(e.target.value)} disabled={disabled||running} placeholder="0:00"/></Field>
        <Field label="End time (from the video player)"><input required value={end} onChange={e=>setEnd(e.target.value)} disabled={disabled||running} placeholder="12:00"/></Field>
      </div>
      <Field label="Segment length">
        <select value={segment} onChange={e=>setSegment(Number(e.target.value))} disabled={disabled||running}>
          <option value={30}>30 seconds (recommended)</option><option value={60}>1 minute</option><option value={120}>2 minutes (experimental)</option>
        </select>
      </Field>
      <p className="video-hint">Enter the actual lecture end time or a shorter range. Duration is not detected automatically. Up to {MAX_LECTURE_CHAPTERS} chapters per batch within the first two hours. Only use media you are authorized to share with Gemini.</p>
      <div className="lecture-actions"><Button type="submit" disabled={disabled||running||!url.trim()}><Play size={16}/>{rows.length?'Start new batch':'Process lecture'}</Button>
        {planned!==null&&<span className="video-hint">{planned} chapter{planned===1?'':'s'} · approximately {planned} initial AI requests; temporary retries may use more.</span>}</div>
      <p className="video-hint">Processing is sequential with an 11-second gap after each request. Keep this page open. Pausing stops new requests, not an active Gemini request.</p>
    </form>
    {import.meta.env.DEV && jobsEnabled && !hidden && <StudyJobs kind="lecture" input={{url,start,end,segment}} count={planned} disabled={disabled||running} onOpen={next=>{
      if(rows.length&&!window.confirm("Replace this batch and unsaved quiz choices with the queued results?"))return;
      setRows(next);setChoices({});setNotice("Opened processed chapters from the local queue.");setError("");
    }}/>}
    {error&&<div role="alert"><Notice>{error}</Notice></div>}
    {rows.length>0&&<>
      <div className="lecture-progress">
        <div className="video-chapter-heading"><h3>Lecture progress</h3><b>{p.finished}/{p.total} processed</b></div>
        <progress value={p.finished} max={p.total} aria-label="Lecture chapters processed"/>
        <p className="video-hint" role="status">{p.ready} ready · {p.failed} failed · {p.insufficient} no usable content · {p.queued} waiting{p.processing?' · 1 analyzing':''}</p>
        {notice&&<p className="video-hint" role="status">{notice}</p>}
        <div className="lecture-actions">
          {running?<Button variant="secondary" type="button" onClick={pause} disabled={pausing}><Pause size={16}/>{pausing?'Pausing after current request…':'Pause'}</Button>:<>
            {p.queued>0&&<Button variant="secondary" type="button" disabled={disabled} onClick={()=>void run(rows,'queued')}><Play size={16}/> Continue remaining</Button>}
            {p.failed>0&&<Button variant="secondary" type="button" disabled={disabled} onClick={()=>void run(rows,'failed')}><RotateCcw size={16}/> Retry failed chapters</Button>}
          </>}
        </div>
        <a className="video-source-link" href={rows[0].window.url} target="_blank" rel="noopener noreferrer">View batch source <ExternalLink size={14}/></a>
        <div className="lecture-window-list" aria-label="Lecture chapter statuses">
          {rows.map((row,i)=><div className="lecture-window" key={row.window.startSeconds}>
            <div className="lecture-window-title"><b>{i+1}. {time(row.window.startSeconds)} – {time(row.window.startSeconds+row.window.seconds)}</b><span className={'lecture-status '+row.status}>{labels[row.status]}</span></div>
            {row.error&&<p className="video-hint">{row.error}</p>}
            {row.pack&&<><p>{row.pack.summary}</p><Button type="button" variant="secondary" disabled={disabled||running} onClick={()=>onOpenChapter(row.pack!)}>Open chapter &amp; save progress</Button></>}
          </div>)}
        </div>
      </div>
      {p.ready>0&&<div className="lecture-overview">
        <h3><BookOpen size={19}/> Lecture summary &amp; notes</h3>
        <p className="video-hint">{p.ready} of {p.total} requested chapters have usable study material. The overview combines their summaries and timestamped notes; missing windows are not represented. Timestamps are AI estimates.</p>
        {rows.map((row,i)=>row.pack&&row.status==='ready'?<details className="lecture-detail" key={i}>
          <summary>{time(row.window.startSeconds)} – {time(row.window.startSeconds+row.window.seconds)} · {row.pack.notes.length} notes</summary>
          <p>{row.pack.summary}</p>
          <ol className="video-notes">{row.pack.notes.map((note,j)=><li key={j}><a className="video-timestamp" href={timestampLink(row.window.url,note.second)!} target="_blank" rel="noopener noreferrer"><Clock size={13}/>{time(note.second)} <ExternalLink size={12}/></a><p>{note.text}</p></li>)}</ol>
        </details>:null)}
      </div>}
      {source&&<LectureRagPanel key={JSON.stringify(source)} source={source} scope="batch" disabled={hidden||externalDisabled||running} onRunningChange={busy=>{setRagBusy(busy);onRunningChange(busy);}}/>}
      {quiz.length>0&&<div className="lecture-overview">
        <h3><ListChecks size={19}/> Combined lecture quiz</h3>
        <p className="video-hint">{answered}/{quiz.length} answered · {correct} correct. Questions are drawn from ready chapters only. Combined quiz answers are temporary; open individual chapters to save their own progress.</p>
        <details className="lecture-detail"><summary>Open {quiz.length}-question quiz</summary>
          {quiz.map((q,i)=><fieldset className="video-question lecture-question" key={q.key}>
            <legend>{i+1}. {q.question}</legend><p className="video-hint">Chapter at {time(q.startSeconds)}</p>
            {q.options.map((option,j)=><label className="video-option" key={j}><input type="radio" name={'lecture-'+q.key} checked={choices[q.key]===j} disabled={disabled||running} onChange={()=>setChoices(old=>({...old,[q.key]:j}))}/>{option}</label>)}
            {choices[q.key]!==undefined&&<p className="video-hint"><b>{choices[q.key]===q.answerIndex?'Correct.':'Correct answer: '+q.options[q.answerIndex]+'.'}</b> {q.explanation}</p>}
          </fieldset>)}
        </details>
      </div>}
      <p className="video-hint">Batch progress is temporary and clears when you leave or refresh the page. Open a ready chapter and use Save chapter to keep it in your account.</p>
    </>}
  </section>;
}
