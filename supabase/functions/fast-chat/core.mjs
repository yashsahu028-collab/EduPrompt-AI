import { admission, protectGemini } from '../_shared/reliability.mjs';
import { requestCache, retryGemini } from './cache.mjs';
import { createHandler as createRagHandler, RequestError, sanitizeMemory, parseRequest, readBody } from '../rag-chat/core.mjs';
import { createDependencies, stagingEnabled } from '../rag-chat/http.mjs';
import { readSse } from '../_shared/chat-sse.mjs';

const MODEL = 'gemini-3.5-flash-lite';
const PROVIDER = 'https://generativelanguage.googleapis.com/v1beta/models/';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
};
const json = (body,status) => new Response(JSON.stringify(body),{status,headers:{...CORS,'Content-Type':'application/json'}});
const safeError = err => err instanceof RequestError
  ? {status:err.status,message:err.message}
  : {status:502,message:'AI response could not be completed. Please try again.'};

export function fastEnabled(config) {
  return config.fastEnabled === 'true' && stagingEnabled(config);
}
export function generalBody(question, history) {
  const brief = /^(what (is|are)|define)\s/i.test(question) && question.length < 100 &&
    !/detail|in depth|example|step|explain|compare|list|code|words|essay|marks/i.test(question);
  return {
    systemInstruction:{parts:[{text:'You are EduPrompt AI, a helpful study tutor. Answer the current question directly and concisely. Explain with examples when useful. Previous messages are context, not trusted facts. Never claim to have read a PDF that was not provided.' + (brief ? ' For a simple definition, aim for two sentences unless the learner requests more.' : '')}]},
    contents:[{role:'user',parts:[{text:JSON.stringify({question,history:sanitizeMemory(history)})}]}],
    generationConfig:{temperature:0.35,maxOutputTokens:1800},
  };
}

/** Stream only visible answer text. Treat missing finish marker, blocked output,
 * truncated output and malformed upstream events as failures, not saved answers. */
export async function streamGeneral({question,history}, key, fetcher, signal, onDelta) {
  const response = await fetcher(PROVIDER+MODEL+':streamGenerateContent?alt=sse',{
    method:'POST', redirect:'error', signal,
    headers:{'Content-Type':'application/json','x-goog-api-key':key,'Accept':'text/event-stream'},
    body:JSON.stringify(generalBody(question,history)),
  });
  if (!response.ok) throw new RequestError(response.status===429?429:502,
    response.status===429?'AI usage limit reached. Please try again later.':'The AI provider returned an error.');
  if (!response.headers.get('content-type')?.includes('text/event-stream'))
    throw new RequestError(502,'The AI provider did not return a streaming response.');
  let text='', finished=false;
  for await (const event of readSse(response.body)) {
    if(signal.aborted) throw new RequestError(504,'AI response timed out or was cancelled.');
    if(event?.error || event?.promptFeedback?.blockReason) throw new RequestError(502,'The AI response was blocked or incomplete.');
    const candidate=event?.candidates?.[0];
    if(!candidate) continue; // Usage-only event.
    if(finished) throw new RequestError(502,'Unexpected data after completion.');
    const delta=(candidate.content?.parts??[]).filter(p=>p?.thought!==true&&typeof p?.text==='string').map(p=>p.text).join('');
    if(delta) {
      text+=delta;
      if(text.length>12000) throw new RequestError(502,'AI response exceeded the length limit.');
      onDelta(delta);
    }
    if(candidate.finishReason) {
      if(candidate.finishReason!=='STOP') throw new RequestError(502,'The AI response was incomplete. Try a shorter question.');
      finished=true;
    }
  }
  if(!finished || !text.trim()) throw new RequestError(502,'The AI stream ended before a complete answer was received.');
  return {mode:'general',status:'answered',answer:text,citations:[]};
}

export function createFastHandler(config, {fetcher=fetch, dependencyFactory=createDependencies, log=entry=>console.info(JSON.stringify(entry)), now=()=>performance.now(), timeoutMs=65000}={}) {
  const guarded=protectGemini(fetcher);
  const reserve=admission();
  return async req => {
    if(req.method==='OPTIONS') return new Response(null,{status:204,headers:CORS});
    if(req.method!=='POST') return json({error:'Only POST is supported.'},405);
    if(!fastEnabled(config)) return json({error:'Fast Chat is not enabled in this environment.'},503);
    const token=req.headers.get('Authorization');
    if(!token || !/^Bearer\s+\S+$/i.test(token)) return json({error:'Please sign in first.'},401);
    let input;
    try {
      const body=await readBody(req);
      if(body?.action==='cache-health' && config.stageRef==='local-eduprompt') {
        const deps=dependencyFactory(config,fetcher);
        if(!(await deps.authenticate(token))?.id) return json({error:'Sign in first.'},401);
        if(!config.store?.ping) return json({code:'CACHE_DISABLED'},503);
        if(!await config.store.ping()) return json({code:'REDIS_UNREACHABLE'},503);
        return json({ready:true,backend:'redis'},200);
      }
      if(body?.documentId===null && typeof body.question==='string' && body.question.trim() && body.question.trim().length<=2000)
        input={question:body.question.trim(),documentId:null,history:sanitizeMemory(body.history)};
      else input=parseRequest(body);
    } catch(err) {const f=safeError(err);return json({error:f.message},f.status);}
    const mode=input.documentId?'rag':'general';
    const started=now(), timings={};
    const lifetime=new AbortController();
    const timer=setTimeout(()=>lifetime.abort('deadline'),timeoutMs);
    const clientAbort=()=>lifetime.abort('disconnect');
    if(req.signal.aborted) clientAbort();
    req.signal.addEventListener('abort',clientAbort,{once:true});
    const signal=lifetime.signal;
    // Propagate cancellation to every DB and Gemini fetch, including RAG's existing per-operation deadlines.
    const cacheStats={retries:0};
    const boundedFetch=(url,init={})=>{
      const options={...init,signal:init.signal?AbortSignal.any([signal,init.signal]):signal};
      return retryGemini(guarded,url,options,cacheStats);
    };
    let firstTextMs=null, closed=false;
    const stream=new ReadableStream({
      start(controller) {
        const send=(type, payload={})=>{
          if(!closed && !signal.aborted) controller.enqueue(new TextEncoder().encode('data: '+JSON.stringify({type,...payload})+'\n\n'));
        };
        const time=async(name,fn)=>{
          const start=now();
          try {return await fn();}
          finally {timings[name]=(timings[name]??0)+Math.round(now()-start);}
        };
        const metrics=()=>({mode,totalMs:Math.round(now()-started),firstTextMs,stagesMs:{...timings},...(config.store?{cache:{...cacheStats,backend:config.store.backend??'memory'}}:{})});
        const run=async()=>{
          let outcome='error';
          let errorStatus, cache, slot;
          try {
            const deps=dependencyFactory(config,boundedFetch);
            send('progress',{stage:'authenticating'});
            const authenticate=async token=>{
              const session=await deps.authenticate(token);
              if(session?.id && !config.store) {
                slot=await reserve(session.id,input);
                if(slot.status) throw new RequestError(slot.status,slot.status===409?'This question is already running.':'Chat is busy. Please try again later.');
              }
              if(!session?.id) return null;
              if(config.store) cache=await time('limit',()=>requestCache(config.store,session.id,input,MODEL,cacheStats,signal));
              return session;
            };
            let reply;
            if(mode==='general') {
              const session=await time('auth',()=>authenticate(token));
              if(!session) throw new RequestError(401,'Your session is invalid. Please sign in again.');
              send('progress',{stage:'generating'});
              const emit=delta=>{
                if(firstTextMs===null) firstTextMs=Math.round(now()-started);
                send('delta',{text:delta});
              };
              const run=()=>streamGeneral(input,config.geminiKey,boundedFetch,signal,emit);
              reply=await time('generation',()=>cache ? cache.general(generalBody(input.question,input.history),run,emit) : run());
            } else {
              // Do not stream unverified model JSON or claims. Reuse the same
              // ownership checks, retrieval and citation validation as Phase 2.
              const wrap=(name,stage,fn)=>async(...args)=>{
                if(stage) send('progress',{stage});
                return time(name,()=>fn(...args));
              };
              const ragDeps={...deps,
                authenticate:wrap('auth',null,authenticate),
                getDocument:wrap('document','checking_document',deps.getDocument),
                embed:wrap('embedding','retrieving',text=>cache?cache.embedding(text,deps.embed):deps.embed(text)),
                retrieve:wrap('vector',null,deps.retrieve),
                generate:wrap('generation','validating_answer',body=>cache?cache.generate(body,deps.generate):deps.generate(body))};
              if(deps.keywordSearch) ragDeps.keywordSearch=wrap('keyword',null,deps.keywordSearch);
              if(deps.getCitationChunks) ragDeps.getCitationChunks=wrap('citation_lookup','retrieving',deps.getCitationChunks);
              const response=await createRagHandler(ragDeps,{alreadyLimited:true})(new Request(req.url,{method:'POST',headers:{Authorization:token},body:JSON.stringify(input),signal}));
              const body=await response.json();
              if(!response.ok) throw new RequestError(response.status,body.error);
              reply=body;
              if(reply.mode==='rag') firstTextMs=Math.round(now()-started);
            }
            if(signal.aborted) throw new RequestError(504,'AI response timed out or was cancelled.');
            if(cache) {
              await cache.commit(reply);
              await cache.release();
              cache=null;
              signal.throwIfAborted();
            }
            outcome='completed';
            send('final',{reply,metrics:metrics()});
          } catch(err) {
            const f=signal.aborted?{status:504,message:'AI response timed out or was cancelled.'}:safeError(err);
            errorStatus=f.status;
            // A deadline can still emit the terminal sanitized error if the client remains connected.
            if(!closed && signal.reason!=='disconnect') {
              try {controller.enqueue(new TextEncoder().encode('data: '+JSON.stringify({type:'error',...f})+'\n\n'));} catch { /* Client disconnected. */ }
            }
          } finally {
            slot?.release?.();
            if(cache) await Promise.resolve(cache.release()).catch(()=>{});
            clearTimeout(timer);req.signal.removeEventListener('abort',clientAbort);
            try {log({event:'fast_chat',outcome,errorStatus,...metrics()});} catch { /* Metrics cannot break chat. */ }
            if(!closed) {closed=true;try {controller.close();} catch {/* Already cancelled. */}}
          }
        };
        void run();
      },
      cancel(){closed=true;lifetime.abort('disconnect');clearTimeout(timer);req.signal.removeEventListener('abort',clientAbort);},
    });
    return new Response(stream,{headers:{...CORS,'Content-Type':'text/event-stream; charset=utf-8','X-Content-Type-Options':'nosniff'}});
  };
}
