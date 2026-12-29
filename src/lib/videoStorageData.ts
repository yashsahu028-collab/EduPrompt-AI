import type { VideoPack } from './videoLearning';
import { isCanonicalYoutube, MAX_LECTURE_SECONDS, MAX_YOUTUBE_SECONDS } from './videoChapters.ts';
import { parseVideoChatReply, MAX_VIDEO_CHAT_TURNS, MAX_VIDEO_QUESTION } from './videoChat.ts';
import type { VideoTurn } from './videoChat';

export type SavedVideoChapter={pack:VideoPack;turns:VideoTurn[];choices:Record<number,number>;updatedAt:string};
const record=(v:unknown):Record<string,unknown>=>{
  if(typeof v!=='object'||v===null||Array.isArray(v)) throw new Error('Invalid saved chapter.');
  return v as Record<string,unknown>;
};
const str=(v:unknown,max:number):string=>{
  if(typeof v!=='string'||!v.trim()||v.length>max) throw new Error('Invalid saved chapter text.');
  return v;
};
const int=(v:unknown,min:number,max:number):number=>{
  if(typeof v!=='number'||!Number.isInteger(v)||v<min||v>max) throw new Error('Invalid saved chapter number.');
  return v;
};
export function validateStoredPack(value:unknown):VideoPack {
  const p=record(value);
  if(p.status!=='ready'||p.sourceKind!=='youtube'||!isCanonicalYoutube(p.sourceUrl)||p.model!=='gemini-3.5-flash-lite')
    throw new Error('Only ready YouTube chapters can be saved.');
  const startSeconds=int(p.startSeconds,0,MAX_LECTURE_SECONDS-1);
  const analysisSeconds=int(p.analysisSeconds,1,Math.min(MAX_YOUTUBE_SECONDS,MAX_LECTURE_SECONDS-startSeconds));
  if(!Array.isArray(p.notes)||p.notes.length<2||p.notes.length>6||!Array.isArray(p.quiz)||p.quiz.length<1||p.quiz.length>3)
    throw new Error('Invalid saved study pack.');
  return {status:'ready',sourceKind:'youtube',sourceUrl:p.sourceUrl,model:p.model,startSeconds,analysisSeconds,
    summary:str(p.summary,2400),
    notes:p.notes.map(v=>{const n=record(v);return {second:int(n.second,startSeconds,startSeconds+analysisSeconds),text:str(n.text,600)};}),
    quiz:p.quiz.map(v=>{const q=record(v);if(!Array.isArray(q.options)||q.options.length!==4)throw new Error('Invalid saved quiz.');
      const options=q.options.map(o=>str(o,200));
      if(new Set(options.map(o=>o.trim().toLowerCase())).size!==4)throw new Error('Invalid saved quiz.');
      return {question:str(q.question,300),options,answerIndex:int(q.answerIndex,0,3),explanation:str(q.explanation,500)};
    })
  };
}
export function makeSavedChapter(pack:unknown,turns:unknown,choices:unknown) {
  const p=validateStoredPack(pack);
  if(!Array.isArray(turns)||turns.length>MAX_VIDEO_CHAT_TURNS)throw new Error('Invalid saved conversation.');
  const chat=turns.map(t=>{const x=record(t);return {question:str(x.question,MAX_VIDEO_QUESTION),reply:parseVideoChatReply(x.reply,p)};});
  const quizChoices:Record<number,number>={};
  for(const [key,value] of Object.entries(record(choices))){
    if(!/^[0-2]$/.test(key))throw new Error('Invalid saved quiz choice.');
    const i=int(Number(key),0,p.quiz.length-1);
    quizChoices[i]=int(value,0,3);
  }
  return {video_id:p.sourceUrl!.slice(-11),start_seconds:p.startSeconds,analysis_seconds:p.analysisSeconds,
    pack:p,chat,quiz_choices:quizChoices};
}
export function readSavedChapter(row:unknown):SavedVideoChapter {
  const r=record(row),data=makeSavedChapter(r.pack,r.chat,r.quiz_choices);
  if(r.video_id!==data.video_id||r.start_seconds!==data.start_seconds||r.analysis_seconds!==data.analysis_seconds||
    typeof r.updated_at!=='string'||!Number.isFinite(Date.parse(r.updated_at)))throw new Error('Invalid saved chapter identity.');
  return {pack:data.pack,turns:data.chat,choices:data.quiz_choices,updatedAt:r.updated_at};
}
