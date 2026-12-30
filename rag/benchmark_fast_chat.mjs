// Local only. Cache misses can call Gemini. No prompts,
// answer text, user IDs, JWTs, document IDs, or credentials are printed.
import { checks, qualityPass } from './quality_cases.mjs';
import { readFileSync, existsSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { readSse } from '../supabase/functions/_shared/chat-sse.mjs';
const URL='http://127.0.0.1:54321';
const percentile=(values,p)=>values.length?values.slice().sort((a,b)=>a-b)[Math.ceil(values.length*p)-1]:null;
function parsePairs(text,separator='='){
  return Object.fromEntries(text.trim().split(/\r?\n/).map(line=>{const at=line.indexOf(separator);return [line.slice(0,at),line.slice(at+separator.length)];}));
}
async function main(){
  const args=process.argv.slice(2);
  const checkOnly=args.length===1 && args[0]==='--check';
  const cacheTest=checkOnly || (args.length===1 && args[0]==='--cache');
  const quality=args.length===1 && args[0]==='--quality';
  if(cacheTest || quality) args[0]='--run';
  if(args[0]!=='--run' || args.length>2)throw new Error('Usage: node rag/benchmark_fast_chat.mjs --run [1-5 trials per mode]');
  const runs=Number(args[1]??1);
  if(!Number.isInteger(runs)||runs<1||runs>5)throw new Error('Choose 1–5 trials per mode (up to 20 AI requests).');
  if(existsSync('supabase/.temp/project-ref')||process.env.SUPABASE_PROJECT_ID)throw new Error('Use the unlinked local preview only.');
  const env=parsePairs(readFileSync('.env.local','utf8'));
  if(env.VITE_SUPABASE_URL!==URL||env.VITE_RAG_STAGE_PROJECT_REF!=='local-eduprompt'||env.VITE_ENABLE_RAG_CHAT!=='true')throw new Error('Local preview configuration required.');
  const creds=parsePairs(readFileSync('.env.local-preview-credentials','utf8'),': ');
  if(!/^preview-a-[a-f0-9-]+@example\.com$/.test(creds.Email??'')||!creds.Password)throw new Error('Use the generated local preview account only.');
  const key=env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if(!key)throw new Error('Local publishable key is missing.');
  const client=createClient(URL,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const auth=await client.auth.signInWithPassword({email:creds.Email,password:creds.Password});
  if(auth.error||!auth.data.session)throw new Error('Local test account login failed.');
  const headers={apikey:key,Authorization:'Bearer '+auth.data.session.access_token,'Content-Type':'application/json'};
  if(cacheTest){
    const response=await fetch(URL+'/functions/v1/fast-chat',{
      method:'POST',headers,redirect:'error',signal:AbortSignal.timeout(20000),
      body:JSON.stringify({action:'cache-health'})
    }).catch(()=>null);
    const state=await response?.json().catch(()=>null);
    if(!response?.ok || state?.ready!==true || state.backend!=='redis'){
      const message=state?.code==='CACHE_DISABLED'?'Redis configuration missing. Start bash rag/local_cache.sh.':
        state?.code==='REDIS_UNREACHABLE'?'Redis did not respond. Check edu43-redis and the local Docker network.':
        state?.error==='Fast Chat is not enabled in this environment.'?'Fast Chat disabled. Check local flags and start bash rag/local_cache.sh.':
        'Check the local Edge Runtime, session and serving terminal.';
      console.error('Preflight failed ('+(response?.status??'unreachable')+'). '+message+' No Gemini requests made.');
      process.exitCode=1;
      return;
    }
    console.log('READY: local fast-chat, authentication and Redis PING passed.');
    if(checkOnly)return;
  }
  const {data:docs,error}=await client.from('documents').select('id,file_name').eq('user_id',auth.data.user.id).order('created_at',{ascending:false}).limit(1);
  if(error||docs?.length!==1||docs[0].file_name!=='Unit 1 DSA Notes.pdf')throw new Error('Seed Unit 1 DSA Notes.pdf using the earlier local pilot first.');
  const docId=docs[0].id;
  const {data:status,error:statusError}=await client.rpc('rag_chat_document_v2',{p_document_id:docId});
  if(statusError||status?.[0]?.indexed!==true)throw new Error('Local PDF has no compatible RAG index.');
  const defaultQuestion='What is a data structure?';
  const results=[];
  for(let i=0;i<runs;i++){
    // Alternate order to reduce systematic warm-up bias. This is a small smoke
    // benchmark, not a statistically reliable production p95 or accuracy score.
    let previous, history=[];
    const cases=quality ? checks.map(([name,q])=>[name,'fast-chat',docId,true,q]) : cacheTest?[
      ['general-first','fast-chat',null,true],
      ['general-repeat','fast-chat',null,true],
      ['pdf-first','fast-chat',docId,true],
      ['pdf-repeat','fast-chat',docId,true],
      ['pdf-comparison','fast-chat',docId,true,'Explain linear and nonlinear data structures.'],
      ['pdf-refusal','fast-chat',docId,true,'Who discovered gravity?'],
    ]:[
      ['legacy-general','gemini-ai',null,false],
      ['fast-general','fast-chat',null,true],
      ['legacy-pdf','gemini-ai',docId,false],
      ['fast-indexed-pdf','fast-chat',docId,true],
    ];
    for(const [label,endpoint,id,streaming,question=defaultQuestion] of i%2?cases.reverse():cases){
      const start=performance.now();
      let first=null, final, errorCode=null, serverMetrics=null;
      try {
        const followUp=quality && (label==='examples'||label==='pages');
        if(followUp && !previous) throw new Error('MISSING_CONTEXT');
        if(!followUp)history=[];
        const previousEvidence=followUp ? previous.citations.map(({chunkIndex,excerpt})=>({chunkIndex,excerpt})) : [];
        const response=await fetch(URL+'/functions/v1/'+endpoint,{
          method:'POST',headers,redirect:'error',signal:AbortSignal.timeout(85000),
          body:JSON.stringify(streaming?{question,documentId:id,history,previousEvidence}:{prompt:question,documentId:id}),
        });
        if(!response.ok)throw new Error('HTTP_'+response.status);
        if(streaming){
          for await(const frame of readSse(response.body)){
            if(frame.type==='delta'&&first===null&&frame.text.trim())first=performance.now()-start;
            if(frame.type==='error')throw new Error('HTTP_'+frame.status);
            if(frame.type==='final'){final=frame.reply;serverMetrics=frame.metrics;if(first===null)first=performance.now()-start;}
          }
          if(!final?.answer||final.mode==='fallback_required')throw new Error('INCOMPLETE');
          if(quality){
            if(!qualityPass(label,final,previous))throw new Error('QUALITY_CHECK_FAILED');
            previous=final;
            history.push({role:'user',content:question},{role:'assistant',content:final.answer});
          }else if(cacheTest){
            const cache=serverMetrics?.cache;
            if(cache?.backend!=='redis') throw new Error('REDIS_OFFLINE');
            if(label.endsWith('repeat') && (cache.answer!=='hit'||(id&&cache.embedding!=='hit'))) throw new Error('CACHE_MISS');
            const pages=new Set(final.citations?.map(c=>c.page));
            if(label==='pdf-refusal'){
              if(final.status!=='insufficient_context'||pages.size)throw new Error('BAD_REFUSAL');
            }else if(id){
              if(final.status!=='answered')throw new Error('NO_GROUNDED_ANSWER');
              if(label==='pdf-comparison'){
                if(!pages.has(2)||!pages.has(3)||!/non[- ]?linear/i.test(final.answer))throw new Error('CHECK_COMPARISON');
              }else if(!pages.has(1)||!/organi[sz]|stor/i.test(final.answer))throw new Error('CHECK_DEFINITION');
            }
          }else if(id&&(final.status!=='answered'||!final.citations?.length))throw new Error('NO_GROUNDED_ANSWER');
        }else{
          const payload=await response.json();
          if(typeof payload?.answer!=='string'||!payload.answer.trim())throw new Error('INCOMPLETE');
          first=performance.now()-start;
        }
      }catch(err){previous=undefined;errorCode=/^(?:MISSING_CONTEXT|QUALITY_CHECK_FAILED|HTTP_\d{3}|REDIS_OFFLINE|BAD_REFUSAL|CACHE_MISS|CHECK_COMPARISON|CHECK_DEFINITION|INCOMPLETE|NO_GROUNDED_ANSWER)$/.test(err?.message)?err.message:'REQUEST_FAILED';}
      const entry={trial:i+1,mode:label,ok:!errorCode,elapsedMs:Math.round(performance.now()-start),firstTextMs:first===null?null:Math.round(first),errorCode,serverMetrics};
      results.push(entry);console.log(JSON.stringify(entry));
      // Respect quota; stop on rate limit instead of repeatedly retrying.
      if(errorCode==='REDIS_OFFLINE'||((cacheTest || quality) && errorCode==='HTTP_503'))break;
      if(errorCode==='HTTP_429'){console.log('Stopped after provider quota error.');break;}
      if(i<runs-1||label!==cases.at(-1)[0])await new Promise(resolve=>setTimeout(resolve,11000));
    }
    if(results.at(-1)?.errorCode==='HTTP_429')break;
  }
  for(const mode of [...new Set(results.map(r=>r.mode))]){
    const all=results.filter(r=>r.mode===mode),good=all.filter(r=>r.ok);
    console.log(JSON.stringify({mode,samples:all.length,successful:good.length,medianMs:percentile(good.map(r=>r.elapsedMs),0.5),
      medianFirstTextMs:percentile(good.map(r=>r.firstTextMs).filter(x=>x!==null),0.5),
      sampleP95Ms:good.length>=5?percentile(good.map(r=>r.elapsedMs),0.95):null}));
  }
  if(results.some(r=>!r.ok))process.exitCode=1;
}
main().catch(()=>{console.error('Benchmark could not start. Verify the isolated local stack, DSA pilot, local credentials and configuration.');process.exitCode=1;});
