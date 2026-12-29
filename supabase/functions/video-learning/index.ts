import { createHandler } from './core.mjs';

Deno.serve(createHandler({
  enabled: Deno.env.get('VIDEO_LEARNING_ENABLED'),
  stageRef: Deno.env.get('RAG_STAGE_PROJECT_REF'),
  supabaseUrl: Deno.env.get('SUPABASE_URL'),
  anonKey: Deno.env.get('SUPABASE_ANON_KEY'),
  geminiKey: Deno.env.get('GEMINI_API_KEY'),
}));
