import type { VideoPack } from './videoLearning';
import { chapterKey } from './videoChapters.ts';

export const MAX_VIDEO_QUESTION=500;
export const MAX_VIDEO_CHAT_TURNS=12;
export type VideoClaim={text:string;evidence:string;second:number};
export type VideoChatReply={
  status:'answered'|'insufficient_content';
  claims:VideoClaim[];
  sourceUrl:string;sourceKind:'youtube';model:string;
  startSeconds:number;analysisSeconds:number;
};
export type VideoTurn={question:string;reply:VideoChatReply};
export type VideoChats=Record<string,VideoTurn[]>;
export const VIDEO_ABSTENTION='I could not find enough information in this selected chapter to answer your question. Try a related question or choose a different chapter.';

export function parseVideoChatReply(value:unknown, chapter:VideoPack):VideoChatReply {
  if(typeof value!=='object'||value===null) throw new Error('Invalid video answer.');
  const r=value as Record<string,unknown>;
  if(chapter.sourceKind!=='youtube'||chapter.status!=='ready'||!chapter.sourceUrl||
    r.sourceKind!=='youtube'||r.sourceUrl!==chapter.sourceUrl||r.model!=='gemini-3.5-flash-lite'||
    r.startSeconds!==chapter.startSeconds||r.analysisSeconds!==chapter.analysisSeconds||
    !Array.isArray(r.claims)||!['answered','insufficient_content'].includes(String(r.status))||
    (r.status==='answered'?(r.claims.length<1||r.claims.length>4):r.claims.length!==0))
    throw new Error('Invalid video answer.');
  const claims=r.claims.map((c:unknown)=>{
    if(typeof c!=='object'||c===null) throw new Error('Invalid video reference.');
    const x=c as Record<string,unknown>;
    if(typeof x.text!=='string'||!x.text.trim()||x.text.length>600||
       typeof x.evidence!=='string'||!x.evidence.trim()||x.evidence.length>300||
       typeof x.second!=='number'||!Number.isInteger(x.second)||x.second<chapter.startSeconds||
       x.second>chapter.startSeconds+chapter.analysisSeconds) throw new Error('Invalid video reference.');
    return {text:x.text,evidence:x.evidence,second:x.second};
  });
  return {status:r.status as VideoChatReply['status'],claims,
    sourceUrl:chapter.sourceUrl,sourceKind:'youtube',model:r.model as string,
    startSeconds:chapter.startSeconds,analysisSeconds:chapter.analysisSeconds};
}

// Only same-chapter successful answers provide conversational context.
export function historyForChapter(chapter:VideoPack, chats:VideoChats) {
  return (chats[chapterKey(chapter)]??[]).filter(t=>
    t.reply.status==='answered'&&t.reply.sourceUrl===chapter.sourceUrl&&
    t.reply.startSeconds===chapter.startSeconds&&t.reply.analysisSeconds===chapter.analysisSeconds
  ).slice(-3).map(t=>({question:t.question,answer:t.reply.claims.map(c=>c.text).join(' ').slice(0,2400)}));
}

export function recordVideoTurn(chats:VideoChats,chapter:VideoPack,turn:VideoTurn):VideoChats {
  const key=chapterKey(chapter);
  return {...chats,[key]:[...(chats[key]??[]),turn].slice(-MAX_VIDEO_CHAT_TURNS)};
}

export function pruneVideoChats(chats:VideoChats,chapters:VideoPack[]):VideoChats {
  const keep=new Set(chapters.map(chapterKey));
  return Object.fromEntries(Object.entries(chats).filter(([key])=>keep.has(key)));
}
