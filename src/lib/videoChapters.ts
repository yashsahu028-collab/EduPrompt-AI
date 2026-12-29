import type { VideoPack } from './videoLearning';

export const MAX_LECTURE_SECONDS=7200;
export const MAX_YOUTUBE_SECONDS=120;
export const MAX_SESSION_CHAPTERS=24;
const CANONICAL=/^https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}$/;

export function isCanonicalYoutube(value:unknown):value is string {
  return typeof value==='string' && CANONICAL.test(value);
}

export function parseVideoStart(raw:string):number|null {
  const s=raw.trim();
  if(!/^\d{1,3}:\d{2}$|^\d{1,2}:\d{2}:\d{2}$/.test(s)) return null;
  const parts=s.split(':').map(Number);
  if(parts[parts.length-1]>59 || (parts.length===3 && parts[1]>59)) return null;
  const seconds=parts.reduce((a,b)=>a*60+b,0);
  return seconds>=0&&seconds<MAX_LECTURE_SECONDS?seconds:null;
}

export function time(seconds:number):string {
  const h=Math.floor(seconds/3600);
  const m=Math.floor(seconds%3600/60);
  const s=String(seconds%60).padStart(2,'0');
  return h?h+':'+String(m).padStart(2,'0')+':'+s:m+':'+s;
}

export function timestampLink(sourceUrl:unknown, seconds:number):string|null {
  if(!isCanonicalYoutube(sourceUrl)||!Number.isInteger(seconds)||seconds<0||seconds>MAX_LECTURE_SECONDS) return null;
  return sourceUrl+'&t='+seconds+'s';
}

export const chapterKey=(p:VideoPack)=>p.sourceKind+':'+p.sourceUrl+':'+p.startSeconds+':'+p.analysisSeconds;
export function retainChapter(previous:VideoPack[], next:VideoPack):VideoPack[] {
  if(next.status!=='ready'||next.sourceKind!=='youtube'||!isCanonicalYoutube(next.sourceUrl)) return previous;
  // A study session is restricted to one canonical source. Links never come from model text.
  const list=previous.filter(p=>p.sourceUrl===next.sourceUrl&&chapterKey(p)!==chapterKey(next));
  return [...list,next].slice(-MAX_SESSION_CHAPTERS).sort((a,b)=>a.startSeconds-b.startSeconds||a.analysisSeconds-b.analysisSeconds);
}

export function nextChapter(pack:VideoPack):{startSeconds:number;seconds:number}|null {
  if(pack.sourceKind!=='youtube'||pack.status!=='ready') return null;
  const startSeconds=pack.startSeconds+pack.analysisSeconds;
  const seconds=Math.min(pack.analysisSeconds,MAX_LECTURE_SECONDS-startSeconds);
  return seconds>0?{startSeconds,seconds}:null;
}
