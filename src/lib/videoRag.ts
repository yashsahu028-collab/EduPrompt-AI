import type { VideoPack } from './videoLearning';
import { chapterKey, isCanonicalYoutube } from './videoChapters.ts';
export const MAX_RAG_CHAPTERS=60;
export type LectureSource={sourceUrl:string;chapters:{startSeconds:number;analysisSeconds:number;summary:string;notes:{second:number;text:string}[]}[]};
type Citation={startSeconds:number;analysisSeconds:number;second:number;excerpt:string};
export type LectureReply={status:'answered'|'insufficient_context';sourceUrl:string;claims:{text:string;citations:Citation[]}[];metrics:{embeddingModel:'gemini-embedding-2';dimensions:768;indexedChapters:number;retrievedChapters:number;cacheHit:boolean}};
export function lectureSource(sourceUrl:unknown,packs:VideoPack[]):LectureSource|null {
  if(!isCanonicalYoutube(sourceUrl))return null;
  const unique=new Map<string,VideoPack>();
  for(const pack of packs)if(pack.status==='ready'&&pack.sourceKind==='youtube'&&pack.sourceUrl===sourceUrl){
    const key=chapterKey(pack);unique.delete(key);unique.set(key,pack);
  }
  // If the saved library contains more than 60 matching windows, retain the
  // latest entries supplied by the caller before ordering chronologically.
  const chapters=[...unique.values()].slice(-MAX_RAG_CHAPTERS).sort((a,b)=>a.startSeconds-b.startSeconds||a.analysisSeconds-b.analysisSeconds)
    .map(p=>({startSeconds:p.startSeconds,analysisSeconds:p.analysisSeconds,summary:p.summary,notes:p.notes}));
  return chapters.length?{sourceUrl,chapters}:null;
}
const record=(x:unknown):Record<string,unknown>=>{
  if(!x||typeof x!=='object'||Array.isArray(x))throw new Error('Invalid lecture answer.');
  return x as Record<string,unknown>;
};
export function parseLectureReply(data:unknown,source:LectureSource):LectureReply {
  const v=record(data),m=record(v.metrics);
  const fail=()=>{throw new Error('Invalid lecture answer or source reference.');};
  if(v.sourceUrl!==source.sourceUrl||m.embeddingModel!=='gemini-embedding-2'||m.dimensions!==768||
    m.indexedChapters!==source.chapters.length||m.retrievedChapters!==Math.min(5,source.chapters.length)||
    typeof m.cacheHit!=='boolean'||!Array.isArray(v.claims))return fail();
  if(v.status==='insufficient_context'&&v.claims.length===0)return v as unknown as LectureReply;
  if(v.status!=='answered'||v.claims.length<1||v.claims.length>4)return fail();
  for(const raw of v.claims) {
    const c=record(raw);
    if(typeof c.text!=='string'||!c.text.trim()||c.text.length>600||!Array.isArray(c.citations)||c.citations.length<1||c.citations.length>2)return fail();
    for(const rawCitation of c.citations){
      const e=record(rawCitation);
      const chapter=source.chapters.find(p=>p.startSeconds===e.startSeconds&&p.analysisSeconds===e.analysisSeconds);
      const excerpt=e.excerpt;
      if(!chapter||typeof excerpt!=='string'||!excerpt.trim()||excerpt.length>280||
        !chapter.notes.some(n=>n.second===e.second&&excerpt.length>=Math.min(12,n.text.trim().length)&&n.text.includes(excerpt)))return fail();
    }
  }
  return v as unknown as LectureReply;
}
