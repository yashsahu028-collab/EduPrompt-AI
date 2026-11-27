
import { supabase } from './supabase';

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
