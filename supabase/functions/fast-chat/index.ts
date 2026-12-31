// Phase 4.1 staging endpoint. Production is explicitly refused by the guard.
import { createFastHandler } from './core.mjs';

import { redisStore } from "./cache.mjs";

async function localStore() {
  const password=Deno.env.get("EDU_REDIS_PASSWORD");
  if (!password || Deno.env.get("RAG_STAGE_PROJECT_REF")!=="local-eduprompt" ||
      Deno.env.get("SUPABASE_URL")!=="http://kong:8000") return undefined;
  const { createClient }=await import("npm:@redis/client@5.8.2");
  const client=createClient({socket:{host:"edu43-redis",port:6379,connectTimeout:250,reconnectStrategy:false},password,disableOfflineQueue:true});
  client.on("error",()=>{});
  return redisStore(client);
}

Deno.serve(createFastHandler({
  store: await localStore(),
  fastEnabled: Deno.env.get('FAST_CHAT_ENABLED'),
  enabled: Deno.env.get('RAG_CHAT_ENABLED'),
  stageRef: Deno.env.get('RAG_STAGE_PROJECT_REF'),
  supabaseUrl: Deno.env.get('SUPABASE_URL'),
  anonKey: Deno.env.get('SUPABASE_ANON_KEY'),
  geminiKey: Deno.env.get('GEMINI_API_KEY'),
}));
