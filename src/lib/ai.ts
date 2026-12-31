import { guardedCall } from './aiGuard';

import { supabase } from './supabase';
import { isRagPreviewEnabled, legacyMemoryPrompt, parseRagReply, scopedMemory, previousEvidence } from './ragChat';
import type { ChatMessage, StudyReply } from './ragChat';
import { consumeFastStream } from './fastChat';
import type { FastUpdates } from './fastChat';

export async function askGemini(
  prompt: string,
  documentId?: string,
  signal?: AbortSignal
): Promise<string> {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }

  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();

  if (sessionError || !session) {
    throw new Error('Please log in before using AI features.');
  }

  const client = supabase;
  const body = { prompt, documentId: documentId || null };
  const { data, error } = await guardedCall(session.user.id, body, signal,
    requestSignal => client.functions.invoke('gemini-ai', {signal: requestSignal, body}));
  if (error || typeof data?.answer !== 'string' || !data.answer.trim()) {
    const status = error?.context?.status;
    if (status === 429) throw new Error('AI usage limit reached. Please try again later.');
    if (status === 401) throw new Error('Please sign in again.');
    throw new Error('Unable to complete the AI request. Please try again.');
  }

  return data.answer;
}

// The existing Gemini path remains unchanged for all other tools.

export const ragPreviewEnabled = isRagPreviewEnabled(
  import.meta.env.VITE_ENABLE_RAG_CHAT,
  import.meta.env.VITE_RAG_STAGE_PROJECT_REF,
  import.meta.env.VITE_SUPABASE_URL,
);

export const fastChatEnabled = ragPreviewEnabled && import.meta.env.VITE_ENABLE_FAST_CHAT === 'true';

export async function askStudyChat(question: string, documentId: string | null, messages: ChatMessage[], updates: FastUpdates = {}): Promise<StudyReply> {
  const history = ragPreviewEnabled ? scopedMemory(messages, documentId) : [];
  const legacy = async (fallback?: 'not_indexed', signal?: AbortSignal): Promise<StudyReply> => ({
    answer: await askGemini(legacyMemoryPrompt(question, history), documentId || undefined, signal),
    mode: documentId ? 'legacy' : 'general',
    status: 'answered', citations: [], ...(fallback ? { fallback } : {}),
  });
  if (fastChatEnabled) {
    if (!supabase) throw new Error('Supabase is not configured.');
    const {data:{session},error}=await supabase.auth.getSession();
    if(error||!session) throw new Error('Please log in before using AI features.');
    const started=performance.now();
    const deadline=new AbortController();
    const timer=setTimeout(()=>deadline.abort(),75_000);
    const cancel=()=>deadline.abort();
    if(updates.signal?.aborted) cancel();
    updates.signal?.addEventListener('abort',cancel,{once:true});
    try {
      const response=await fetch(import.meta.env.VITE_SUPABASE_URL+'/functions/v1/fast-chat',{
        method:'POST',redirect:'error',signal:deadline.signal,
        headers:{'Content-Type':'application/json','Accept':'text/event-stream',
          apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,Authorization:'Bearer '+session.access_token},
        body:JSON.stringify({question,documentId,history,previousEvidence:documentId?previousEvidence(messages,documentId):[]}),
      });
      const result=await consumeFastStream(response,documentId,updates,()=>performance.now(),started);
      if(result!=='fallback_required') return result;
      // Preserve the old, explicitly labelled full-PDF path only when the
      // backend confirmed ownership and reported a missing index.
      updates.onStage?.('fallback');
      const reply=await legacy('not_indexed',deadline.signal);
      const totalMs=Math.round(performance.now()-started);
      updates.onTiming?.({totalMs,firstTextMs:totalMs});
      return reply;
    } catch(err) {
      if(deadline.signal.aborted) throw new Error('AI request timed out or was cancelled. Please try again.');
      throw err;
    } finally {
      clearTimeout(timer);updates.signal?.removeEventListener('abort',cancel);
    }
  }
  if (!ragPreviewEnabled || !documentId) return legacy(undefined,updates.signal);
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !session) throw new Error('Please log in before using AI features.');
  const { data, error } = await supabase.functions.invoke('rag-chat', {
    signal: updates.signal ? AbortSignal.any([updates.signal, AbortSignal.timeout(75000)]) : AbortSignal.timeout(75000),
    body: { question, documentId, history, previousEvidence: previousEvidence(messages, documentId) },
  });
  // Do not silently send the full PDF after authorization, quota or provider errors.
  if (error) throw new Error('RAG chat could not complete this request. Check your staging connection and try again.');
  const reply = parseRagReply(data, documentId);
  return reply === 'fallback_required' ? legacy('not_indexed',updates.signal) : reply;
}
