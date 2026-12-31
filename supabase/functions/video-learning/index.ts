import { observe, protectGemini } from '../_shared/reliability.mjs';
import { createHandler } from './core.mjs';

Deno.serve(observe('video-learning', createHandler({
  enabled: Deno.env.get('VIDEO_LEARNING_ENABLED'),
  stageRef: Deno.env.get('RAG_STAGE_PROJECT_REF'),
  supabaseUrl: Deno.env.get('SUPABASE_URL'),
  anonKey: Deno.env.get('SUPABASE_ANON_KEY'),
  geminiKey: Deno.env.get('GEMINI_API_KEY'),
  serviceRoleKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  betaDisabled: Deno.env.get('VIDEO_BETA_DISABLED'),
}, protectGemini(fetch))));
