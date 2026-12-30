import { parseLectureReply } from './videoRag';
import type { LectureSource, LectureReply } from './videoRag';
import { supabase } from './supabase';
import { productionVideoBackend } from './videoAccess';
import { isCanonicalYoutube, MAX_LECTURE_SECONDS, MAX_YOUTUBE_SECONDS } from './videoChapters';
import { parseVideoChatReply, MAX_VIDEO_QUESTION } from './videoChat';
import type { VideoChatReply } from './videoChat';

// Intentionally stricter than the RAG staging guard: local only.
export function isVideoPreviewEnabled(flag: unknown, ref: unknown, url: unknown) {
  return flag === 'true' && ref === 'local-eduprompt' && url === 'http://127.0.0.1:54321';
}
export const videoPreviewEnabled = isVideoPreviewEnabled(
  import.meta.env.VITE_ENABLE_RAG_CHAT,
  import.meta.env.VITE_RAG_STAGE_PROJECT_REF,
  import.meta.env.VITE_SUPABASE_URL,
);
export const VIDEO_MAX_BYTES = 3 * 1024 * 1024;
export type VideoSource = {kind:'youtube';url:string;seconds:number;startSeconds:number} |
  {kind:'file';mimeType:string;base64:string;seconds:number};
export type VideoPack = {
  status:'ready'|'insufficient_content'; summary:string;
  notes:{second:number;text:string}[];
  quiz:{question:string;options:string[];answerIndex:number;explanation:string}[];
  model:string; analysisSeconds:number; startSeconds:number;
  sourceKind:'youtube'|'file'; sourceUrl:string|null;
};

export async function prepareVideo(file:File):Promise<VideoSource> {
  if(!['video/mp4','video/webm'].includes(file.type) || !file.size || file.size>VIDEO_MAX_BYTES)
    throw new Error('Choose an MP4 or WebM video under 3 MB.');
  const url=URL.createObjectURL(file);
  const seconds=await new Promise<number>((resolve,reject)=>{
    const video=document.createElement('video');
    const finish=(error?:Error)=>{
      clearTimeout(timeout);
      video.onloadedmetadata=null; video.onerror=null;
      const duration=video.duration;
      video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url);
      if(error) reject(error); else if(!Number.isFinite(duration)||duration<=0||duration>60)
        reject(new Error('Choose a video of up to 60 seconds.'));
      else resolve(Math.ceil(duration));
    };
    const timeout=window.setTimeout(()=>finish(new Error('Could not read video duration.')),8000);
    video.preload='metadata'; video.onloadedmetadata=()=>finish();
    video.onerror=()=>finish(new Error('Could not read this video. Try another MP4 or WebM.'));
    video.src=url;
  });
  const base64=await new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>{const value=String(reader.result); const comma=value.indexOf(',');
      if(comma<0) reject(new Error('Could not prepare the video.')); else resolve(value.slice(comma+1));};
    reader.onerror=()=>reject(new Error('Could not read the video.'));
    reader.readAsDataURL(file);
  });
  return {kind:'file',mimeType:file.type,base64,seconds};
}

async function invokeVideo(body:Record<string,unknown>):Promise<unknown> {
  if((!videoPreviewEnabled&&!productionVideoBackend)||!supabase) throw new Error('Video Learning is not available on this backend.');
  const {data:{session}}=await supabase.auth.getSession();
  if(!session) throw new Error('Please sign in.');
  const {data,error}=await supabase.functions.invoke('video-learning',{body});
  if(error) {
    let message='Video generation failed. Check the Edge Function and try again.';
    try {
      const body=await (error as {context?:Response}).context?.json();
      if(typeof body?.error==='string' && body.error.length<200) message=body.error;
    }catch{/* Do not display raw upstream details. */}
    throw new Error(message);
  }
  return data;
}

export async function generateVideoPack(source:VideoSource):Promise<VideoPack> {
  const data=await invokeVideo(source) as VideoPack|null;
  if(!data|| !['ready','insufficient_content'].includes(data.status) || typeof data.summary!=='string' ||
      !Array.isArray(data.notes)||!Array.isArray(data.quiz)||data.model!=='gemini-3.5-flash-lite'||
      data.sourceKind!==source.kind || data.startSeconds!==(source.kind==='youtube'?source.startSeconds:0) ||
      data.analysisSeconds!==source.seconds ||
      (source.kind==='youtube'?(!isCanonicalYoutube(data.sourceUrl)||data.analysisSeconds>MAX_YOUTUBE_SECONDS||
        data.startSeconds+data.analysisSeconds>MAX_LECTURE_SECONDS):data.sourceUrl!==null) ||
      data.notes.some((note: {second?:unknown;text?:unknown})=>!note||typeof note.second!=='number'||
        !Number.isInteger(note.second)||note.second<data.startSeconds||note.second>data.startSeconds+data.analysisSeconds||
        typeof note.text!=='string'))
    throw new Error('Invalid video response.');
  return data as VideoPack;
}


export async function askVideoChapter(chapter:VideoPack,question:string,
  history:{question:string;answer:string}[]):Promise<VideoChatReply> {
  if(chapter.status!=='ready'||chapter.sourceKind!=='youtube'||!isCanonicalYoutube(chapter.sourceUrl))
    throw new Error('Select a generated YouTube chapter.');
  const clean=question.trim();
  if(!clean||clean.length>MAX_VIDEO_QUESTION) throw new Error('Enter a question of up to 500 characters.');
  const data=await invokeVideo({action:'ask',kind:'youtube',url:chapter.sourceUrl,
    startSeconds:chapter.startSeconds,seconds:chapter.analysisSeconds,question:clean,history:history.slice(-3)});
  return parseVideoChatReply(data,chapter);
}

export async function askLecture(source:LectureSource,question:string):Promise<LectureReply> {
  const clean=question.trim();
  if(!clean||clean.length>500)throw new Error('Enter a question of up to 500 characters.');
  if(productionVideoBackend&&source.chapters.length>12)throw new Error('Private beta supports up to 12 chapters per lecture-note search.');
  const data=await invokeVideo({action:'lecture_ask',...source,question:clean});
  return parseLectureReply(data,source);
}
