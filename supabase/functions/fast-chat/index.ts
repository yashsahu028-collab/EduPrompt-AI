// Phase 4.1 staging endpoint. Production is explicitly refused by the guard.
import { createFastHandler } from './core.mjs';

Deno.serve(createFastHandler({
  fastEnabled: Deno.env.get('FAST_CHAT_ENABLED'),
  enabled: Deno.env.get('RAG_CHAT_ENABLED'),
  stageRef: Deno.env.get('RAG_STAGE_PROJECT_REF'),
  supabaseUrl: Deno.env.get('SUPABASE_URL'),
  anonKey: Deno.env.get('SUPABASE_ANON_KEY'),
  geminiKey: Deno.env.get('GEMINI_API_KEY'),
}));
