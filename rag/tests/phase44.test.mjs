import test from 'node:test';
import assert from 'node:assert/strict';
import { documentPages } from '../../src/lib/documentPages.ts';
import { qualityPass } from '../quality_cases.mjs';
import { generalBody } from '../../supabase/functions/fast-chat/core.mjs';

function library(count) {
  const rows=Array.from({length:count},(_,i)=>({id:String(i).padStart(5,'0'),created_at:new Date(i*1000).toISOString()}));
  return {calls:0,from(table){
    this.calls++;
    assert.equal(table,'documents');
    let cursor='';
    return {
      select(){return this},
      eq(field,owner){assert.equal(field,'user_id');assert.equal(owner,'alice');return this},
      order(field,options){assert.equal(field,'id');assert.ok(options.ascending);return this},
      limit(n){assert.equal(n,100);return this},
      gt(field,id){assert.equal(field,'id');cursor=id;return this},
      abortSignal(signal){signal.throwIfAborted();return {data:rows.filter(row=>row.id>cursor).slice(0,100)}}
    };
  }};
}
test('document cursor preserves owner filter, ordering and all pages',async()=>{
  const client=library(205);
  const rows=await documentPages(client,'alice',new AbortController().signal);
  assert.equal(client.calls,3);
  assert.equal(new Set(rows.map(r=>r.id)).size,205);
  assert.equal(rows[0].id,'00204');
  assert.equal(rows.at(-1).id,'00000');
});
test('empty library and cancelled session',async()=>{
  const client=library(0);
  assert.deepEqual(await documentPages(client,'alice',new AbortController().signal),[]);
  await assert.rejects(documentPages(client,'alice',AbortSignal.abort()),{name:'AbortError'});
  assert.equal(client.calls,1);
});
test('quality checks reject wrong page, partial examples and unsupported claims',()=>{
  const answer=(answer,...pages)=>({mode:'rag',status:'answered',answer,citations:pages.map(page=>({page}))});
  const prior=answer('Arrays and trees',4);
  assert.ok(qualityPass('examples',prior));
  assert.ok(!qualityPass('examples',answer('Trees',4)));
  assert.ok(qualityPass('pages',answer('Page 4',4),prior));
  assert.ok(!qualityPass('pages',answer('Page 2',2),prior));
  assert.ok(!qualityPass('refusal',prior));
  assert.ok(qualityPass('refusal',{mode:'rag',status:'insufficient_context',citations:[]}));
});
test('short definitions retain explicit detail requests and followup memory',()=>{
  const prompt=q=>generalBody(q,[]).systemInstruction.parts[0].text;
  assert.match(prompt('What is AI?'),/two sentences/);
  assert.doesNotMatch(prompt('What is AI? Explain in detail.'),/two sentences/);
  const history=[{role:'user',content:'Help with trees'}];
  assert.deepEqual(JSON.parse(generalBody('What is a root?',history).contents[0].parts[0].text).history,history);
});
