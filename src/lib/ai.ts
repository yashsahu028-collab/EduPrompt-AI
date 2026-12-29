
import { supabase } from './supabase';
import { isRagPreviewEnabled, legacyMemoryPrompt, parseRagReply, scopedMemory, previousEvidence } from './ragChat';
import type { ChatMessage, StudyReply } from './ragChat';

export async function askGemini(
  prompt: string,
  documentId?: string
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

  const { data, error } = await supabase.functions.invoke('gemini-ai', {
    body: {
      prompt,
      documentId: documentId || null,
    },
  });

  if (error) {
    console.error('Gemini function error:', error);
    throw new Error(
      data?.error || error.message || 'Unable to connect to Gemini.'
    );
  }

  if (!data?.answer) {
    throw new Error(data?.error || 'Gemini returned no answer.');
  }

  return data.answer;
}

// The existing Gemini path remains unchanged for all other tools.

export const ragPreviewEnabled = isRagPreviewEnabled(
  import.meta.env.VITE_ENABLE_RAG_CHAT,
  import.meta.env.VITE_RAG_STAGE_PROJECT_REF,
  import.meta.env.VITE_SUPABASE_URL,
);

export async function askStudyChat(question: string, documentId: string | null, messages: ChatMessage[]): Promise<StudyReply> {
  const history = ragPreviewEnabled ? scopedMemory(messages, documentId) : [];
  const legacy = async (fallback?: 'not_indexed'): Promise<StudyReply> => ({
    answer: await askGemini(legacyMemoryPrompt(question, history), documentId || undefined),
    mode: documentId ? 'legacy' : 'general',
    status: 'answered', citations: [], ...(fallback ? { fallback } : {}),
  });
  if (!ragPreviewEnabled || !documentId) return legacy();
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !session) throw new Error('Please log in before using AI features.');
  const { data, error } = await supabase.functions.invoke('rag-chat', {
    body: { question, documentId, history, previousEvidence: previousEvidence(messages, documentId) },
  });
  // Do not silently send the full PDF after authorization, quota or provider errors.
  if (error) throw new Error('RAG chat could not complete this request. Check your staging connection and try again.');
  const reply = parseRagReply(data, documentId);
  return reply === 'fallback_required' ? legacy('not_indexed') : reply;
}
