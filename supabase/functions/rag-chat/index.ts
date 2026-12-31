import { observe, protectGemini } from '../_shared/reliability.mjs';
// Separate staging-only function. Never replace gemini-ai with this file.
import { createHandler } from './core.mjs';
import { createDependencies } from './http.mjs';

Deno.serve(observe('rag-chat', createHandler(createDependencies({
  enabled: Deno.env.get('RAG_CHAT_ENABLED'),
  stageRef: Deno.env.get('RAG_STAGE_PROJECT_REF'),
  supabaseUrl: Deno.env.get('SUPABASE_URL'),
  anonKey: Deno.env.get('SUPABASE_ANON_KEY'),
  geminiKey: Deno.env.get('GEMINI_API_KEY'),
}, protectGemini(fetch)))));
