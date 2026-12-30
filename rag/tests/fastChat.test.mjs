import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readSse } from '../../supabase/functions/_shared/chat-sse.mjs';
import { createFastHandler, fastEnabled, generalBody } from '../../supabase/functions/fast-chat/core.mjs';
import { consumeFastStream } from '../../src/lib/fastChat.ts';

const stage={enabled:'true',fastEnabled:'true',stageRef:'local-eduprompt',supabaseUrl:'http://kong:8000',anonKey:'test-anon',geminiKey:'test-gemini'};
const docId='11111111-1111-4111-8111-111111111111';
const otherId='22222222-2222-4222-8222-222222222222';
const passage='A stack is a linear data structure that follows last in, first out.';
const answer={answerable:true,claims:[{text:'A stack uses LIFO.',evidence:[{sourceId:'S1',quote:passage}]}]};
const enc=new TextEncoder();
const event=body=>'data: '+JSON.stringify(body)+'\r\n\r\n';
const candidate=(text,finishReason,thought=false)=>({candidates:[{content:{parts:[{text,thought}]},...(finishReason?{finishReason}:{})}]});
function providerStream(events){
  const bytes=enc.encode(events.map(event).join(''));
  return new Response(new ReadableStream({start(c){for(let i=0;i<bytes.length;i+=7)c.enqueue(bytes.slice(i,i+7));c.close();}}),{headers:{'content-type':'text/event-stream'}});
}
async function collect(r){const values=[];for await(const v of readSse(r.body))values.push(v);return values;}
function setup(overrides={},options={}){
  const calls=[],logs=[];
  const deps={enabled:true,
    authenticate:async()=>{calls.push('auth');return{id:'user-test'}},
    getDocument:async(idToken,id)=>({id,fileName:'Synthetic.pdf',mimeType:'application/pdf',indexed:true}),
    embed:async()=>{calls.push('embed');return [1,...Array(767).fill(0)]},
    retrieve:async()=>{calls.push('retrieve');return [{document_id:docId,chunk_index:0,page_number:3,content:passage,similarity:0.83}]},
    generate:async()=>{calls.push('generate');return answer},...overrides};
  const handler=createFastHandler(options.config??stage,{
    dependencyFactory:()=>deps,log:x=>logs.push(x),
    fetcher:options.fetcher??(async(url,init)=>{
      calls.push('stream');
      assert.match(url,/gemini-3\.5-flash-lite:streamGenerateContent\?alt=sse$/);
      assert.equal(init.headers['x-goog-api-key'],stage.geminiKey);
      assert.ok(!url.includes(stage.geminiKey));
      assert.equal(init.redirect,'error');
      assert.ok(init.signal instanceof AbortSignal);
      return providerStream([candidate('private reasoning',null,true),candidate('Hello '),candidate('🌟 student','STOP')]);
    }),
    timeoutMs:options.timeoutMs??65000,
  });
  const post=(body={documentId:null,question:'Explain stacks'},token='Bearer test')=>handler(new Request('http://local/functions/v1/fast-chat',{
    method:'POST',headers:token?{Authorization:token}:{},body:typeof body==='string'?body:JSON.stringify(body)}));
  return{post,calls,logs,handler};
}
test('fast chat is opt-in and explicitly refuses the production ref',()=>{
  assert.equal(fastEnabled(stage),true);
  assert.equal(fastEnabled({...stage,fastEnabled:'false'}),false);
  assert.equal(fastEnabled({...stage,stageRef:'uywwyycftsklxmncognu',supabaseUrl:'https://uywwyycftsklxmncognu.supabase.co'}),false);
  assert.equal(fastEnabled({...stage,supabaseUrl:'https://uywwyycftsklxmncognu.supabase.co'}),false);
});
test('SSE parser handles fragmented multibyte UTF-8, CRLF and multiline data',async()=>{
  const r=providerStream([{text:'🌟 café'},{x:2}]);
  assert.deepEqual(await collect(r),[{text:'🌟 café'},{x:2}]);
  assert.deepEqual(await collect(new Response('data: {"x":\ndata: 2}\n\n')),[{x:2}]);
});
test('SSE parser rejects incomplete events and size overflow',async()=>{
  await assert.rejects(collect(new Response('data: {"x":1}')),/mid-event/);
  await assert.rejects(async()=>{for await(const _ of readSse(new Response('data: '+ 'a'.repeat(100)+'\n\n').body,{maxBytes:30})){}},/size limit/);
});
test('general request bounds prompt history and generation; no raw PDF payload',()=>{
  const body=generalBody('question',Array.from({length:15},()=>({role:'user',content:'x'.repeat(1000)})));
  assert.equal(body.generationConfig.maxOutputTokens,1800);
  const sent=JSON.parse(body.contents[0].parts[0].text);
  assert.equal(sent.question,'question');assert.ok(sent.history.length<=6);
  assert.ok(sent.history.reduce((n,m)=>n+m.content.length,0)<=2400);
  assert.equal(JSON.stringify(body).includes('inline_data'),false);
});
test('general answer emits actual deltas, suppresses thoughts and returns safe metrics',async()=>{
  const {post,calls,logs}=setup();
  const response=await post();
  assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/text\/event-stream/);
  const frames=await collect(response);
  assert.deepEqual(frames.filter(x=>x.type==='delta').map(x=>x.text),['Hello ','🌟 student']);
  assert.deepEqual(frames.at(-1).reply,{mode:'general',status:'answered',answer:'Hello 🌟 student',citations:[]});
  assert.deepEqual(calls,['auth','stream']);
  assert.equal(typeof frames.at(-1).metrics.firstTextMs,'number');
  assert.equal(logs[0].outcome,'completed');
  assert.doesNotMatch(JSON.stringify(logs),/test-gemini|Bearer|Explain stacks|Hello|user-test/);
});
test('first text arrives before a delayed provider completion',async()=>{
  let finish;
  const {post}=setup({}, {fetcher:async()=>new Response(new ReadableStream({start(c){
    c.enqueue(enc.encode(event(candidate('Early text'))));
    finish=()=>{c.enqueue(enc.encode(event(candidate(' later','STOP'))));c.close()};
  }}),{headers:{'content-type':'text/event-stream'}})});
  const r=await post(), iterator=readSse(r.body);
  let frame;do{frame=(await iterator.next()).value;}while(frame.type!=='delta');
  assert.equal(frame.text,'Early text');
  finish();
  const remaining=[];for await(const value of iterator)remaining.push(value);
  assert.equal(remaining.at(-1).reply.answer,'Early text later');
});
test('PDF answer never streams unchecked claims; preserves verified citations and stages',async()=>{
  const {post,calls}=setup();
  const frames=await collect(await post({question:'What is a stack?',documentId:docId}));
  assert.ok(!frames.some(x=>x.type==='delta'));
  assert.equal(frames.at(-1).reply.answer,'A stack uses LIFO. [p. 3]');
  assert.equal(frames.at(-1).reply.citations[0].page,3);
  assert.deepEqual(calls,['auth','embed','retrieve','generate']);
  assert.ok('embedding' in frames.at(-1).metrics.stagesMs);
});
test('wrong owner and missing index never call Gemini; only missing index gives fallback',async()=>{
  for(const [overrides,expected] of [
    [{getDocument:async()=>null},'error'],
    [{getDocument:async()=>({id:otherId,mimeType:'application/pdf',indexed:true})},'error'],
    [{getDocument:async()=>({id:docId,mimeType:'application/pdf',indexed:false})},'final']
  ]){
    const {post,calls}=setup(overrides);
    const frames=await collect(await post({question:'Stack?',documentId:docId}));
    assert.equal(frames.at(-1).type,expected);
    assert.ok(!calls.some(x=>['embed','retrieve','generate','stream'].includes(x)));
    if(expected==='final')assert.equal(frames.at(-1).reply.mode,'fallback_required');
  }
});
test('fabricated PDF evidence is never emitted; final abstention has no citations',async()=>{
  const bad={answerable:true,claims:[{text:'Incorrect',evidence:[{sourceId:'S1',quote:'Fabricated quote not in PDF.'}]}]};
  const {post}=setup({generate:async()=>bad});
  const frames=await collect(await post({question:'Stack?',documentId:docId}));
  assert.equal(frames.at(-1).reply.status,'insufficient_context');
  assert.deepEqual(frames.at(-1).reply.citations,[]);
  assert.doesNotMatch(JSON.stringify(frames),/Fabricated quote|Incorrect/);
});
test('unauthenticated, disabled, malformed and oversized requests do not reach the provider',async()=>{
  const denied=setup({authenticate:async()=>null});
  const f=await collect(await denied.post());
  assert.equal(f.at(-1).status,401);
  assert.deepEqual(denied.calls,[]);
  const {post,calls}=setup();
  assert.equal((await post(undefined,null)).status,401);
  assert.equal((await post({question:'x'.repeat(2001),documentId:null})).status,400);
  assert.equal((await post('x'.repeat(33000))).status,413);
  assert.equal((await setup({}, {config:{...stage,fastEnabled:'false'}}).post()).status,503);
  assert.deepEqual(calls,[]);
});
test('upstream quota, missing STOP and blocked/truncated output never send final answer',async()=>{
  for(const fetcher of [
    async()=>new Response('secret raw body',{status:429}),
    async()=>providerStream([candidate('partial')]),
    async()=>providerStream([candidate('partial','MAX_TOKENS')]),
    async()=>providerStream([{promptFeedback:{blockReason:'SAFETY'}}]),
    async()=>new Response('unexpected',{headers:{'content-type':'application/json'}})
  ]){
    const {post}=setup({}, {fetcher});
    const frames=await collect(await post());
    assert.equal(frames.at(-1).type,'error');
    assert.ok(!frames.some(x=>x.type==='final'));
    assert.doesNotMatch(JSON.stringify(frames),/secret raw body/);
  }
});
test('request timeout aborts upstream fetch and emits a sanitized terminal error',async()=>{
  let aborted=false;
  const {post}=setup({}, {timeoutMs:15,fetcher:(_url,{signal})=>new Promise((_,reject)=>{
    signal.addEventListener('abort',()=>{aborted=true;reject(new Error('private upstream detail'))},{once:true});
  })});
  const frames=await collect(await post());
  assert.equal(aborted,true);assert.equal(frames.at(-1).status,504);
  assert.doesNotMatch(JSON.stringify(frames),/private upstream detail/);
});
test('client cancellation aborts upstream work',async()=>{
  let signal, started;
  const startedPromise=new Promise(resolve=>started=resolve);
  const {post}=setup({}, {fetcher:(_url,init)=>new Promise((_,reject)=>{
    signal=init.signal;started();signal.addEventListener('abort',()=>reject(new Error('cancelled')),{once:true});
  })});
  const response=await post();
  const reader=response.body.getReader();await startedPromise;
  await reader.cancel();assert.equal(signal.aborted,true);
});
test('browser consumer reconstructs streamed answer and reports elapsed client timing',async()=>{
  const {post}=setup();let text='',timing;
  const final=await consumeFastStream(await post(),null,{onDelta:d=>text+=d,onTiming:t=>timing=t});
  assert.equal(final.answer,text);assert.ok(timing.totalMs>=timing.firstTextMs);
});
test('browser refuses partial or mismatched completion, cross-document or unverified deltas',async()=>{
  const r=frames=>new Response(frames.map(event).join(''),{headers:{'content-type':'text/event-stream'}});
  await assert.rejects(consumeFastStream(r([{type:'delta',text:'partial'}]),null),/before completion/);
  await assert.rejects(consumeFastStream(r([{type:'delta',text:'partial'},{type:'final',reply:{mode:'general',status:'answered',answer:'different',citations:[]}}]),null),/Invalid completed/);
  await assert.rejects(consumeFastStream(r([{type:'delta',text:'unverified'}]),docId),/Unexpected streaming/);
  const {post}=setup();
  await assert.rejects(consumeFastStream(await post({documentId:docId,question:'Stack?'}),otherId),/valid source citations/);
});

import {memoryStore,redisStore,requestCache,retryGemini} from '../../supabase/functions/fast-chat/cache.mjs';
test('exact general repeats replay a complete stream, history and identity separate entries, expiry regenerates',async()=>{
  let t=0,user='a';
  const {post,calls}=setup({authenticate:async()=>({id:user})},{config:{...stage,store:memoryStore(()=>t)}});
  const run=async body=>(await collect(await post(body))).at(-1);
  assert.equal((await run()).metrics.cache.answer,'miss');
  assert.equal((await run()).metrics.cache.answer,'hit');
  assert.equal((await consumeFastStream(await post(),null)).answer,'Hello 🌟 student');
  await run({documentId:null,question:'Explain stacks',history:[{role:'user',content:'Another context'}]});
  user='b';await run();
  t=301000;await run();
  assert.equal(calls.filter(x=>x==='stream').length,4);
});
test('PDF hits still authorize, retrieve and revalidate. Edits, revocation and document changes isolate answers',async()=>{
  let allowed=true,content=passage,lookups=0;
  const {post,calls}=setup({
    getDocument:async(_,id)=>allowed?{id,fileName:'doc',indexed:true,mimeType:'application/pdf'}:null,
    retrieve:async(_,id)=>{lookups++;return [{document_id:id,chunk_index:0,page_number:3,content,similarity:0.92}]}
  },{config:{...stage,store:memoryStore()}});
  const run=async(documentId=docId)=>(await collect(await post({question:'What is a stack?',documentId}))).at(-1);
  await run();
  const warm=await run();
  assert.equal(warm.metrics.cache.embedding,'hit');
  assert.equal(warm.metrics.cache.answer,'hit');
  assert.equal(warm.reply.citations[0].page,3);
  assert.equal(lookups,2);
  assert.equal(calls.filter(x=>x==='generate').length,1);
  assert.equal((await run(otherId)).metrics.cache.answer,'miss');
  content='This changed passage only explains how to implement a queue.';
  assert.equal((await run()).reply.status,'insufficient_context');
  assert.equal((await run()).metrics.cache.answer,'miss');
  allowed=false;
  assert.equal((await run()).status,404);
});
test('partial streams never become hits',async()=>{
  let n=0;
  const {post}=setup({},{config:{...stage,store:memoryStore()},fetcher:async()=>{n++;return providerStream([candidate('partial')])}});
  for(let i=0;i<2;i++) assert.equal((await collect(await post())).at(-1).type,'error');
  assert.equal(n,2);
});
test('duplicate lock releases and per-user quota expires',async()=>{
  let t=1;
  const store=memoryStore(()=>t);
  const run=(user='u')=>requestCache(store,user,{question:'x'},'model',{},new AbortController().signal);
  const first=await run();
  await assert.rejects(run(),{status:409});
  await first.release();
  for(let i=0;i<10;i++) await (await run()).release();
  await assert.rejects(run(),{status:429});
  await (await run('someone else')).release();
  t+=60001;await (await run()).release();
});
test('Redis unavailable uses bounded process fallback',async()=>{
  const store=redisStore({connect:async()=>{throw Error('offline')}});
  await store.set('test','ok',1);
  assert.equal(await store.get('test'),'ok');
  assert.equal(store.backend,'memory-fallback');
});
test('502/503 get one shared provider retry before output, never 429 or database calls',async()=>{
  for(const status of [502,503,429]){
    const stats={retries:0},init={signal:new AbortController().signal};
    let n=0;
    const fetcher=async()=>{n++;return new Response(null,{status})};
    for(const url of ['http://kong:8000','https://generativelanguage.googleapis.com/v1beta/models/test','https://generativelanguage.googleapis.com/v1beta/models/test'])
      await retryGemini(fetcher,url,init,stats);
    assert.equal(n,status===429?3:4);
  }
});
test('local Redis preflight requires Auth and never starts generation',async()=>{
  const check={action:'cache-health'};
  for(const [store,status,code] of [[undefined,503,'CACHE_DISABLED'],[{ping:async()=>false},503,'REDIS_UNREACHABLE'],[{ping:async()=>true},200,undefined]]){
    const {post,calls}=setup({},{config:{...stage,store}});
    const res=await post(check);
    assert.equal(res.status,status);
    const state=await res.json();
    assert.equal(state.code,code);
    if(status===200)assert.deepEqual(state,{ready:true,backend:'redis'});
    assert.deepEqual(calls,['auth']);
  }
  let pinged=false;
  const {post}=setup({authenticate:async()=>null},{config:{...stage,store:{ping:async()=>{pinged=true}}}});
  assert.equal((await post(check)).status,401);
  assert.equal(pinged,false);
});
