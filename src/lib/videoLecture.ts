import type { VideoPack } from './videoLearning';
import { MAX_LECTURE_SECONDS, MAX_YOUTUBE_SECONDS, parseVideoStart } from './videoChapters.ts';
import { validateStoredPack } from './videoStorageData.ts';

export const LECTURE_COOLDOWN_MS=11000;
export const LECTURE_SEGMENTS=[30,60,120] as const;
// The batch owns its separate temporary collection, not the 24-chapter manual session.
export const MAX_LECTURE_CHAPTERS=60;
export type LectureWindow={url:string;startSeconds:number;seconds:number};
export type LectureRow={window:LectureWindow;status:'queued'|'processing'|'ready'|'insufficient_content'|'failed';pack?:VideoPack;error?:string};
export type LectureRunResult={rows:LectureRow[];paused:boolean;notice:string|null};

export function normalizeLectureUrl(value:string):string {
  if(value.length>500)throw new Error('Enter a public YouTube video link.');
  let url:URL;
  try{url=new URL(value.trim());}catch{throw new Error('Enter a valid YouTube URL.');}
  let id:string|null=null;
  if(url.protocol==='https:'&&!url.port&&!url.username&&!url.password){
    if(url.hostname==='youtu.be')id=url.pathname.slice(1);
    else if(['youtube.com','www.youtube.com','m.youtube.com'].includes(url.hostname)){
      if(url.pathname==='/watch'&&url.searchParams.getAll('v').length===1)id=url.searchParams.get('v');
      else if(url.pathname.startsWith('/shorts/'))id=url.pathname.slice(8);
    }
  }
  if(!id||!/^[A-Za-z0-9_-]{11}$/.test(id))throw new Error('Use a public YouTube watch or short link.');
  return 'https://www.youtube.com/watch?v='+id;
}
export function parseLectureEnd(raw:string):number|null {
  const s=raw.trim();
  if(/^(?:120:00|0?2:00:00)$/.test(s))return MAX_LECTURE_SECONDS;
  return parseVideoStart(s);
}
export function planLecture(url:string,start:string,end:string,segment:number):LectureRow[] {
  const source=normalizeLectureUrl(url),from=parseVideoStart(start),to=parseLectureEnd(end);
  if(from===null||to===null||to<=from)throw new Error('Enter a valid start and later end time within the first two hours.');
  if(!LECTURE_SEGMENTS.some(x=>x===segment)||segment>MAX_YOUTUBE_SECONDS)throw new Error('Choose a 30, 60 or 120 second segment.');
  if(Math.ceil((to-from)/segment)>MAX_LECTURE_CHAPTERS)throw new Error('This batch exceeds 60 chapters. Choose a shorter range or longer segments.');
  const rows:LectureRow[]=[];
  for(let at=from;at<to;at+=segment)rows.push({window:{url:source,startSeconds:at,seconds:Math.min(segment,to-at)},status:'queued'});
  return rows;
}
export function lectureProgress(rows:LectureRow[]) {
  const ready=rows.filter(x=>x.status==='ready').length;
  const failed=rows.filter(x=>x.status==='failed').length;
  const insufficient=rows.filter(x=>x.status==='insufficient_content').length;
  const queued=rows.filter(x=>x.status==='queued').length;
  const processing=rows.filter(x=>x.status==='processing').length;
  return {ready,failed,insufficient,queued,processing,finished:ready+failed+insufficient,total:rows.length};
}
export function lectureQuiz(rows:LectureRow[]) {
  return rows.flatMap((row,i)=>row.status==='ready'&&row.pack?
    row.pack.quiz.map((q,j)=>({...q,key:i+':'+j,chapterIndex:i,startSeconds:row.window.startSeconds})):[]);
}
function message(error:unknown){
  return error instanceof Error&&error.message.length<=200?error.message:'Chapter processing failed. Retry manually.';
}
function mustPause(text:string) {
  return /\[(?:QUOTA|API_ACCESS|BILLING|MODEL_ACCESS|VIDEO_ACCESS|CLIP_RANGE|INVALID_REQUEST|OUTPUT_SCHEMA)\]|please sign in|sign in first|unable to verify your session|please wait before starting another video|local test backend only|video learning is not available|beta request limit|video beta access|verify your email/i.test(text);
}
export function sleepLecture(ms:number,signal:AbortSignal):Promise<void>{
  if(signal.aborted)return Promise.resolve();
  return new Promise(resolve=>{
    const finish=()=>{clearTimeout(timer);signal.removeEventListener('abort',finish);resolve();};
    const timer=setTimeout(finish,ms);
    signal.addEventListener('abort',finish,{once:true});
  });
}
type RunnerOptions={
  rows:LectureRow[]; mode:'queued'|'failed'; signal:AbortSignal;
  generate:(window:LectureWindow)=>Promise<VideoPack>;
  onChange:(rows:LectureRow[])=>void;
  wait?:(ms:number,signal:AbortSignal)=>Promise<void>;
};
// The Edge Function already retries an upstream 503 once. This runner only
// retries the explicit local cooldown rejection, which did not call Gemini.
export async function runLectureBatch({rows,mode,signal,generate,onChange,wait=sleepLecture}:RunnerOptions):Promise<LectureRunResult>{
  let current=rows.map(row=>({...row}));
  let consecutiveFailures=0;
  let notice:string|null=null;
  const set=(index:number,row:LectureRow)=>{
    current=current.map((old,i)=>i===index?row:old);onChange(current);
  };
  const candidates=current.flatMap((row,index)=>row.status===mode?[index]:[]);
  // The Edge Function's cooldown starts when the previous request finishes.
  for(const [order,index] of candidates.entries()){
    if(order>0)await wait(LECTURE_COOLDOWN_MS,signal);
    if(signal.aborted)break;
    const window=current[index].window;
    set(index,{window,status:'processing'});
    try{
      let pack:VideoPack;
      try{pack=await generate(window);}
      catch(error){
        if(!/^Please wait before starting another video\.$/i.test(message(error)))throw error;
        await wait(LECTURE_COOLDOWN_MS,signal);
        if(signal.aborted){set(index,{window,status:mode,error:mode==='failed'?'Retry paused.':undefined});break;}
        pack=await generate(window);
      }
      // Prevent any wrong-source/mismatched-window response from entering a lecture.
      if(pack.sourceKind!=='youtube'||pack.sourceUrl!==window.url||pack.startSeconds!==window.startSeconds||
         pack.analysisSeconds!==window.seconds||pack.model!=='gemini-3.5-flash-lite')throw new Error('Invalid chapter identity.');
      if(pack.status==='insufficient_content'){
        if(pack.summary!==''||pack.notes.length!==0||pack.quiz.length!==0)throw new Error('Invalid empty chapter response.');
        set(index,{window,status:'insufficient_content'});
      }else{
        set(index,{window,status:'ready',pack:validateStoredPack(pack)});
      }
      consecutiveFailures=0;
    }catch(error){
      const errorMessage=message(error);
      set(index,{window,status:'failed',error:errorMessage});
      consecutiveFailures++;
      if(mustPause(errorMessage)||consecutiveFailures>=2){
        notice='Processing stopped to protect your AI quota. Review the error before resuming or retrying.';
        break;
      }
    }
  }
  return {rows:current,paused:signal.aborted||notice!==null,notice};
}
