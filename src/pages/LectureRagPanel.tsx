import {productionVideoBackend} from '../lib/videoAccess';
import {useRef,useState} from 'react';
import {ExternalLink,MessageCircle,Send} from 'lucide-react';
import {Button,Field,Notice} from '../components/ui';
import {askLecture} from '../lib/videoLearning';
import type {LectureReply,LectureSource} from '../lib/videoRag';
import {time,timestampLink} from '../lib/videoChapters';

type Props={source:LectureSource;disabled:boolean;onRunningChange:(busy:boolean)=>void;scope:'batch'|'library'};
export default function LectureRagPanel({source,disabled,onRunningChange,scope}:Props) {
  const tooMany=productionVideoBackend&&source.chapters.length>12;
  const [question,setQuestion]=useState('');
  const [result,setResult]=useState<{question:string;reply:LectureReply}|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const pending=useRef(false);
  async function ask(){
    if(disabled||tooMany||pending.current||!question.trim())return;
    const q=question.trim();
    pending.current=true;setBusy(true);setError('');onRunningChange(true);
    try {const reply=await askLecture(source,q);setResult({question:q,reply});setQuestion('');}
    catch(e){setError(e instanceof Error?e.message:'Lecture question failed.');}
    finally{pending.current=false;setBusy(false);onRunningChange(false);}
  }
  return <section className="lecture-overview video-chat-card" aria-label="Ask across lecture chapters">
    <h3><MessageCircle size={19}/> Ask the lecture</h3>
    <p className="video-hint">Search {source.chapters.length} {scope==='batch'?'ready batch':'available saved/session'} chapter{source.chapters.length===1?'':'s'} from this video (up to {productionVideoBackend?12:60}). Only their generated summaries and notes are sent to Gemini, not the video. Missing windows are excluded. Timestamps are AI estimates; check the original video.</p>
    {tooMany&&<p className="video-hint">Select a smaller set of up to 12 chapters for beta lecture search.</p>}
    <form className="video-chat-form" onSubmit={e=>{e.preventDefault();void ask();}}>
      <Field label="Question about these chapters">
        <textarea rows={3} required maxLength={500} value={question} disabled={disabled||busy} onChange={e=>setQuestion(e.target.value)} placeholder="What concepts are explained across the lecture?"/>
      </Field>
      <Button type="submit" disabled={disabled||busy||tooMany||!question.trim()}><Send size={16}/>{busy?'Searching lecture notes…':'Ask AI'}</Button>
    </form>
    {busy&&<p role="status" className="video-hint">Retrieving relevant notes and generating a cited answer…</p>}
    {error&&<div role="alert"><Notice>{error}</Notice></div>}
    {result&&<div className="video-chat-turn" aria-live="polite">
      <div className="video-chat-user"><span>You</span><p>{result.question}</p></div>
      <div className="video-chat-answer"><b>Answer from lecture notes</b>
        {result.reply.status==='insufficient_context'?<p>The available lecture notes do not provide enough evidence to answer this question. Try a more specific question or process more chapters.</p>:
          result.reply.claims.map((claim,i)=><div className="video-chat-claim" key={i}><p>{claim.text}</p>
            {claim.citations.map((c,j)=><div className="video-chat-evidence" key={j}>
              <a className="video-timestamp" href={timestampLink(source.sourceUrl,c.second)!} target="_blank" rel="noopener noreferrer" aria-label={'Review video at '+time(c.second)}>{time(c.second)} <ExternalLink size={12}/></a>
              <span>{c.excerpt}</span>
            </div>)}
          </div>)}
        <p className="video-hint">{result.reply.metrics.retrievedChapters} of {result.reply.metrics.indexedChapters} chapter{result.reply.metrics.indexedChapters===1?'':'s'} retrieved · {result.reply.metrics.cacheHit?'Reused cached embeddings':'Indexed chapter notes'} · 768 dimensions</p>
      </div>
    </div>}
    <p className="video-hint">Questions are independent and answers are temporary. The first question indexes the notes; later questions may reuse the local runtime cache. Wait at least 10 seconds between AI requests.</p>
  </section>;
}
