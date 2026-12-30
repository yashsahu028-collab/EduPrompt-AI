import { supabase } from './supabase';
import { videoPreviewEnabled } from './videoLearning';
import { productionVideoBackend } from './videoAccess';
import { makeSavedChapter, readSavedChapter } from './videoStorageData';
import type { VideoPack } from './videoLearning';
import type { VideoTurn } from './videoChat';
const TABLE='video_study_chapters_v1';
const columns='video_id,start_seconds,analysis_seconds,pack,chat,quiz_choices,updated_at';
async function owner(expectedId:string) {
  if((!videoPreviewEnabled&&!productionVideoBackend)||!supabase)throw new Error('Saved video chapters are unavailable on this backend.');
  const {data,error}=await supabase.auth.getUser();
  if(error||!data.user||data.user.id!==expectedId)throw new Error('Please sign in again.');
  return {client:supabase,id:data.user.id};
}
function failed(error:{code?:string}) {
  if(['42P01','PGRST205','PGRST204'].includes(error.code??''))return new Error('Video storage is not ready. Contact the administrator.');
  return new Error('Saved chapter request failed. Check your account access and retry.');
}
export async function listSavedChapters(userId:string) {
  const {client,id}=await owner(userId);
  const {data,error}=await client.from(TABLE).select(columns).eq('user_id',id).order('updated_at',{ascending:false}).limit(100);
  if(error)throw failed(error);
  return (data??[]).map(readSavedChapter);
}
export async function saveChapter(userId:string,pack:VideoPack,turns:VideoTurn[],choices:Record<number,number>) {
  const row=makeSavedChapter(pack,turns,choices);
  const {client,id}=await owner(userId);
  const {data,error}=await client.from(TABLE).upsert({...row,user_id:id,updated_at:new Date().toISOString()},
    {onConflict:'user_id,video_id,start_seconds,analysis_seconds'}).select(columns).single();
  if(error)throw failed(error);
  return readSavedChapter(data);
}
export async function removeSavedChapter(userId:string,pack:VideoPack) {
  const row=makeSavedChapter(pack,[],{});
  const {client,id}=await owner(userId);
  const {data,error}=await client.from(TABLE).delete().eq('user_id',id).eq('video_id',row.video_id)
    .eq('start_seconds',row.start_seconds).eq('analysis_seconds',row.analysis_seconds).select('video_id');
  if(error)throw failed(error);
  if(!data?.length)throw new Error('Chapter was not found. Refresh the saved library.');
}
