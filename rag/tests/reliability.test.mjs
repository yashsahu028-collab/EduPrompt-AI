import test from 'node:test';
import assert from 'node:assert/strict';
import { admission, protectGemini, observe } from '../../supabase/functions/_shared/reliability.mjs';
import { createHandler } from '../../supabase/functions/rag-chat/core.mjs';
import { createFastHandler } from '../../supabase/functions/fast-chat/core.mjs';
import { guardedCall } from '../../src/lib/aiGuard.ts';
import { readSse } from '../../supabase/functions/_shared/chat-sse.mjs';

const url='https://generativelanguage.googleapis.com/v1beta/models/test:generateContent';
const post=body=>new Request('http://localhost/test',{method:'POST',headers:{Authorization:'Bearer sensitive'},body:JSON.stringify(body)});
test('breaker isolates operations, rejects during cooldown and admits one recovery probe',async()=>{
  let time=0,calls=0;
  const guard=protectGemini(async()=>new Response(null,{status:++calls<=3?503:200}),{now:()=>time});
  for(let i=0;i<3;i++) await guard(url);
  assert.equal((await guard(url)).headers.get('retry-after'),'30');
  assert.equal(calls,3);
  assert.equal((await guard(url.replace('generateContent','embedContent'))).status,200);
  assert.equal((await guard('http://kong:8000/auth/v1/user')).status,200);
  time=30000;
  const probe=guard(url);
  assert.equal((await guard(url)).status,503);
  assert.equal((await probe).status,200);
  assert.equal((await guard(url)).status,200);
  assert.equal(calls,7);
});
test('quota failures and caller cancellations do not trip the provider circuit',async()=>{
  const guard=protectGemini(async()=>new Response(null,{status:429}),{threshold:1});
  await assert.rejects(guard(url,{signal:AbortSignal.abort()}));
  for(let i=0;i<4;i++)assert.equal((await guard(url)).status,429);
});
test('transport failure opens circuit and failed probe restarts cooldown',async()=>{
  let time=0;
  const guard=protectGemini(async()=>{throw new Error('offline')},{threshold:1,now:()=>time});
  await assert.rejects(guard(url));
  time=30001;
  await assert.rejects(guard(url));
  assert.equal((await guard(url)).status,503);
});
test('per-worker rate window and in-flight guards are scoped and bounded',async()=>{
  let now=0;
  const enter=admission({limit:1,capacity:2,now:()=>now});
  const a=await enter('a','q');
  assert.equal((await enter('a','q')).status,409);
  const b=await enter('b','q');
  assert.equal((await enter('c','q')).status,503);
  b.release();
  assert.equal((await enter('b','other')).status,429);
  now=60000;
  assert.equal((await enter('c','q')).status,undefined);
  assert.equal((await enter('a','q')).status,409);
  a.release();
  assert.equal((await enter('a','q')).status,undefined);
});
test('direct PDF handler authenticates duplicates and releases the lock on failure',async()=>{
  let unblock,started,auth=0;
  const wait=new Promise(r=>unblock=r), ready=new Promise(r=>started=r);
  const handler=createHandler({enabled:true,authenticate:async()=>{auth++;return {id:'owner'}},
    getDocument:async()=>{started();await wait;throw new Error('private')}});
  const run=()=>handler(post({documentId:'11111111-1111-4111-8111-111111111111',question:'private'}));
  const first=run();await ready;
  assert.equal((await run()).status,409);
  unblock();
  assert.equal((await first).status,502);
  assert.equal((await run()).status,502);
  assert.equal(auth,3);
});
test('fast chat without Redis limits before generation and hides provider text',async()=>{
  let calls=0;
  const handler=createFastHandler({enabled:'true',fastEnabled:'true',stageRef:'local-eduprompt',
    supabaseUrl:'http://kong:8000',anonKey:'test',geminiKey:'test'},{
    log:()=>{},dependencyFactory:()=>({authenticate:async()=>({id:'owner'})}),
    fetcher:async()=>{calls++;return new Response('sensitive',{status:400})}});
  for(let i=0;i<13;i++){
    const response=await handler(post({documentId:null,question:'question '+i}));
    const frames=[];
    for await(const frame of readSse(response.body)) frames.push(frame);
    assert.equal(frames.at(-1).status,i===12?429:502);
    assert.doesNotMatch(JSON.stringify(frames),/sensitive/);
  }
  assert.equal(calls,12);
});
test('logs contain only fixed fields, including on exceptions',async()=>{
  const logs=[];
  const h=observe('rag-chat',async()=>{throw new Error('sensitive')},e=>logs.push(e));
  await assert.rejects(h(post({question:'sensitive'})));
  assert.deepEqual(Object.keys(logs[0]),['event','endpoint','status','totalMs']);
  assert.equal(logs[0].status,500);
  assert.doesNotMatch(JSON.stringify(logs),/sensitive/);
});
test('legacy tab cancels on deadline, blocks concurrent duplicates and releases safely',async()=>{
  const first=guardedCall('user','question',undefined,signal=>new Promise((_,reject)=>{
    signal.addEventListener('abort',()=>reject(signal.reason));
  }),15);
  const ok=async()=>true;
  await assert.rejects(guardedCall('user','question',undefined,ok),/already/);
  assert.equal(await guardedCall('other','question',undefined,ok),true);
  await assert.rejects(first,/timed out/);
  assert.equal(await guardedCall('user','question',undefined,ok),true);
});
