import StudyAnswer from '../components/StudyAnswer';
import {useCallback,useEffect,useState} from 'react';
import {supabase} from '../lib/supabase';
import type {LectureRow} from '../lib/videoLecture';
import {time} from '../lib/videoChapters';
import {Button,Field,Notice} from './ui';

export const jobsEnabled=import.meta.env.DEV && import.meta.env.VITE_ENABLE_LOCAL_JOBS==='true' &&
  import.meta.env.VITE_SUPABASE_URL==='http://127.0.0.1:54321' && location.origin==='http://127.0.0.1:5173';

type Props={kind:'pdf';docs:{id:string;name:string}[]}|
  {kind:'lecture';input:{url:string;start:string;end:string;segment:number};count:number|null;disabled:boolean;onOpen:(rows:LectureRow[])=>void};
type Job={id:string;source:{documentId?:string;url?:string;startSeconds:number};end:number;done:number;total:number;state:string};
async function request(kind:string,action:string,params:object={}){
  const token=(await supabase?.auth.getSession())?.data.session?.access_token;
  if(!jobsEnabled||!token)throw new Error();
  const response=await fetch('/__study_jobs',{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({kind,action,...params})});
  if(!response.ok)throw new Error(String(response.status));
  return response.json();
}

export default function StudyJobs(props:Props){
  const {kind}=props;
  const [jobs,setJobs]=useState<Job[]>([]);
  const [documentId,select]=useState('');
  const [answer,show]=useState('');
  const [message,notify]=useState('');
  const [busy,setBusy]=useState(false);
  const [offline,setOffline]=useState(false);
  const [revision,refresh]=useState(0);
  const reload=useCallback(()=>refresh(n=>n+1),[]);
  useEffect(()=>{
    let live=true;
    let timer:number;
    async function poll(){
      let again=true;
      try{
        const list:Job[]=await request(kind,'list');
        if(!live)return;
        setJobs(list);setOffline(false);
        again=list.some(j=>['queued','running','retrying'].includes(j.state));
      }catch{if(live)setOffline(true);}
      if(live&&again)timer=window.setTimeout(poll,5000);
    }
    void poll();
    return()=>{live=false;window.clearTimeout(timer);};
  },[kind,revision]);
  const locked=busy||(props.kind==='lecture'&&props.disabled);
  async function act(action:string,id?:string){
    if(locked)return;
    if(action==='submit'&&!window.confirm('Send this material through local Supabase to Gemini? Expected requests: '+(props.kind==='lecture'?props.count:1)+', plus possible retries.'))return;
    if(action==='remove'&&!window.confirm('Remove this local job and its results? Remaining chapters will be cancelled.'))return;
    if(action==='resume'&&!window.confirm('Continue from the last checkpoint? An interrupted request may use Gemini quota again.'))return;
    setBusy(true);notify('');
    try{
      const result=await request(kind,action,id?{id}:props.kind==='pdf'?{documentId}:props.input);
      if(action==='open'){
        if(props.kind==='pdf')show(result.answer);
        else props.onOpen(result.rows);
      }else{
        show('');
        notify(result.reused?'Already in your queue.':action==='remove'?'Removed from this device.':'Queued for background processing.');
      }
    }catch(e){notify(e instanceof Error&&e.message==='429'?'Queue full. Remove an older job.':'Check your local session and refresh the queue.');}
    finally{setBusy(false);reload();}
  }
  return <section style={{display:'grid',gap:12,marginBlock:16,minWidth:0}} aria-label="Background jobs">
    <h3>Background {kind==='pdf'?'summaries':'lectures'}</h3>
    <p>Keep the local preview running. You can leave this page. Results stay on this device for 24 hours while the worker runs.</p>
    {props.kind==='pdf'&&<Field label="Uploaded PDF"><select value={documentId} onChange={e=>select(e.target.value)}>
      <option value="">Choose a PDF</option>{props.docs.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}
    </select></Field>}
    <div><Button type="button" disabled={locked||offline||(props.kind==='pdf'?!props.docs.some(d=>d.id===documentId):!props.count)}
      onClick={()=>act('submit')}>{kind==='pdf'?'Queue PDF summary':'Queue lecture'}</Button>
      <Button type="button" variant="ghost" onClick={reload}>Refresh</Button></div>
    {offline?<Notice>Queue unavailable. Check local Supabase and your session.</Notice>:message&&<Notice>{message}</Notice>}
    {jobs.map(j=><div key={j.id} style={{overflowWrap:'anywhere'}}>
      <strong>{props.kind==='pdf'?props.docs.find(d=>d.id===j.source.documentId)?.name||'Unavailable PDF':
        j.source.url+' · '+time(j.source.startSeconds)+' – '+time(j.end)}</strong>
      <p role="status">{j.state} · {j.done}/{j.total} processed</p>
      {j.done>0&&<Button type="button" disabled={locked} onClick={()=>act('open',j.id)}>Open results</Button>}
      {['paused','interrupted','failed'].includes(j.state)&&<Button type="button" variant="secondary" disabled={locked} onClick={()=>act('resume',j.id)}>Resume</Button>}
      <Button type="button" variant="ghost" disabled={locked||j.state==='running'} onClick={()=>act('remove',j.id)}>Remove</Button>
    </div>)}
    {answer&&<article><StudyAnswer content={answer}/></article>}
  </section>;
}
