import { readSse } from '../../supabase/functions/_shared/chat-sse.mjs';
import { parseRagReply } from './ragChat.ts';
import type { StudyReply } from './ragChat.ts';

export const fastStages = {
  authenticating: 'Checking your session…',
  checking_document: 'Checking your PDF index…',
  retrieving: 'Finding relevant PDF passages…',
  generating: 'Preparing your answer…',
  validating_answer: 'Generating and validating PDF citations…',
  saving: 'Saving conversation…',
  fallback: 'PDF index unavailable; using full PDF mode…',
} as const;
export type FastStage = keyof typeof fastStages;
export type FastUpdates = {
  onStage?: (stage: FastStage) => void;
  onDelta?: (delta: string) => void;
  onTiming?: (timing: {totalMs: number; firstTextMs: number|null}) => void;
  signal?: AbortSignal;
};

function record(v: unknown): Record<string,unknown> {
  if(!v || typeof v!=='object' || Array.isArray(v)) throw new Error('Invalid AI stream response.');
  return v as Record<string,unknown>;
}
export async function consumeFastStream(response: Response, documentId: string|null, updates: FastUpdates={}, now=()=>performance.now(), started=now()): Promise<StudyReply|'fallback_required'> {
  if(!response.ok) {
    throw new Error(response.status===429?'AI usage limit reached. Please try again later.':response.status===401?'Please sign in again.':'Fast Chat is unavailable in this environment.');
  }
  if(!response.headers.get('content-type')?.includes('text/event-stream')) throw new Error('AI response is not a stream.');
  let text='', firstTextMs: number|null=null;
  let completed: StudyReply|'fallback_required'|undefined;
  for await (const item of readSse(response.body)) {
    if(updates.signal?.aborted) throw new Error('AI request cancelled.');
    const event=record(item);
    if(completed) throw new Error('Unexpected data after AI response completed.');
    if(event.type==='progress') {
      if(typeof event.stage==='string' && Object.prototype.hasOwnProperty.call(fastStages,event.stage)) updates.onStage?.(event.stage as FastStage);
    } else if(event.type==='delta') {
      if(documentId || typeof event.text!=='string') throw new Error('Unexpected streaming content.');
      text+=event.text;
      if(text.length>12000) throw new Error('AI response exceeded its length limit.');
      if(firstTextMs===null && text.trim()) firstTextMs=Math.round(now()-started);
      updates.onDelta?.(event.text);
    } else if(event.type==='error') {
      throw new Error(typeof event.message==='string' && event.message.length<220?event.message:'AI response failed.');
    } else if(event.type==='final') {
      if(documentId) {
        completed=parseRagReply(event.reply,documentId);
        if(completed!=='fallback_required') firstTextMs=Math.round(now()-started);
      } else {
        const reply=record(event.reply);
        if(reply.mode!=='general'||reply.status!=='answered'||typeof reply.answer!=='string'||
          !text.trim()||reply.answer!==text||!Array.isArray(reply.citations)||reply.citations.length)
          throw new Error('Invalid completed AI response.');
        completed={mode:'general',status:'answered',answer:text,citations:[]};
      }
    } else throw new Error('Unrecognized AI stream event.');
  }
  if(!completed) throw new Error('AI stream ended before completion. Please retry.');
  if(completed!=='fallback_required') updates.onTiming?.({totalMs:Math.round(now()-started),firstTextMs});
  return completed;
}
