import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {queue,backend} from '../jobs.mjs';

const pdf={kind:'pdf',action:'submit',documentId:'12345678-1234-1234-1234-123456789abc'};
const lecture={kind:'lecture',action:'submit',url:'https://youtu.be/abcdefghijk',start:'0:00',end:'1:00',segment:30};
function setup(t,process=async()=>'summary',path=':memory:'){
  let now=0;
  const api={owner:async token=>token,process};
  const q=queue(path,api,()=>now);
  t.after(q.close);
  return {...q,api,advance:ms=>now+=ms,list:kind=>q.request('a',{kind,action:'list'})};
}
test('concurrent identical submissions reuse only the same owner’s job',async t=>{
  const q=setup(t);
  const [a,b,c]=await Promise.all(['a','a','c'].map(token=>q.request(token,pdf)));
  assert.equal(a.id,b.id);assert.ok(b.reused);assert.notEqual(a.id,c.id);
  await q.tick();
  for(const action of ['open','remove','resume'])await assert.rejects(q.request('c',{...pdf,id:a.id,action}),{status:404});
  assert.equal((await q.request('a',{...pdf,id:a.id,action:'open'})).answer,'summary');
  q.advance(86400001);q.clean();assert.deepEqual(await q.list('pdf'),[]);
});
test('canonical lecture keys and invalid inputs',async t=>{
  const q=setup(t);
  await q.request('a',lecture);
  assert.ok((await q.request('a',{...lecture,url:'https://www.youtube.com/watch?v=abcdefghijk&t=90'})).reused);
  for(const bad of [{...pdf,documentId:[pdf.documentId]},{...lecture,url:'https://example.com'},{...lecture,end:'2:00:00'},null])
    await assert.rejects(q.request('a',bad),{status:400});
});
test('single worker, partial results, no automatic quota retry and resume at checkpoint',async t=>{
  const calls=[];
  const q=setup(t,async(_,step)=>{
    calls.push(step.startSeconds);
    if(calls.length===2)throw {status:429};
    return null;
  });
  const {id}=await q.request('a',lecture);
  await Promise.all([q.tick(),q.tick()]);await q.tick();
  const open=()=>q.request('a',{...lecture,action:'open',id});
  assert.equal((await open()).rows.length,1);
  q.advance(11000);await q.tick();q.advance(60000);await q.tick();
  assert.equal((await q.list('lecture'))[0].state,'failed');
  await q.request('a',{...lecture,action:'resume',id});await q.tick();
  assert.deepEqual(calls,[0,30,30]);assert.equal((await open()).rows.length,2);
});
test('503 retries wait 15 and 30 seconds and stop',async t=>{
  let calls=0;
  const q=setup(t,async()=>{calls++;throw {status:503}});
  await q.request('a',pdf);
  for(const ms of [0,14999,1,29999,1,60000]){q.advance(ms);await q.tick();
    if(ms===14999)assert.equal(calls,1);
    if(ms===29999)assert.equal(calls,2);
  }
  assert.equal(calls,3);assert.equal((await q.list('pdf'))[0].state,'failed');
});
test('owner changes prevent dispatch',async t=>{
  const q=setup(t,async()=>assert.fail());
  await q.request('a',pdf);q.api.owner=async()=>'b';await q.tick();
  q.api.owner=async()=>'a';assert.equal((await q.list('pdf'))[0].state,'paused');
});
test('restart preserves completed work and pauses pending work',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'edu-jobs-'));
  try{
    const path=join(dir,'test.db');
    const api={owner:async token=>token,process:async()=>null};
    const a=queue(path,api);
    const {id}=await a.request('a',lecture);await a.tick();a.close();
    const b=queue(path,api);
    try{
      const [job]=await b.request('a',{kind:'lecture',action:'list'});
      assert.equal(job.state,'paused');assert.equal(job.done,1);assert.equal(job.id,id);
    }finally{b.close()}
  }finally{rmSync(dir,{recursive:true})}
});
test('fixed local endpoints, no custom prompt, no redirects, reject wrong source',async()=>{
  const api=backend('key',async(url,options)=>{
    assert.equal(options.redirect,'error');
    assert.ok(url.startsWith('http://127.0.0.1:54321/'));
    if(url.endsWith('/user'))return Response.json({id:pdf.documentId});
    if(url.endsWith('/gemini-ai')){
      assert.notEqual(JSON.parse(options.body).prompt,'custom');
      return Response.json({answer:'ok'});
    }
    return Response.json({sourceKind:'youtube',sourceUrl:'other'});
  });
  await assert.rejects(api.owner('bad'),{status:401});
  assert.equal(await api.owner('Bearer test'),pdf.documentId);
  assert.equal(await api.process('Bearer test',{...pdf,prompt:'custom'}),'ok');
  await assert.rejects(api.process('Bearer test',lecture),{status:422});
});
