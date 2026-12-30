import { test } from 'node:test'
import assert from 'node:assert/strict'
import { previewDashboard } from '../../src/lib/dashboard.ts'
const url='http://127.0.0.1:54321'
const start=new Date(2026,11,24)
test('dashboard RPC only runs with explicit local opt-in',async()=>{
  let calls=0
  const client={rpc(){calls++}}
  assert.equal(await previewDashboard(client,start,url,undefined),null)
  assert.equal(await previewDashboard(client,start,'https://example.supabase.co','true'),null)
  assert.equal(calls,0)
})
test('one dashboard request with local midnights, without a supplied owner',async()=>{
  const calls=[]
  const data={weekly:[0,0,0,0,0,1,2],completedCount:0,summaries:[],quizzes:[],notes:[],chats:[],completed:[]}
  const client={rpc(...args){calls.push(args);return {data}}}
  assert.deepEqual(await previewDashboard(client,start,url,'true'),data)
  assert.deepEqual(calls,[['dashboard_v1',{p_bounds:Array.from({length:8},(_,i)=>new Date(2026,11,24+i).toISOString())}]])
})
test('missing RPC, network error or malformed result uses legacy path',async()=>{
  for(const rpc of [()=>({error:{code:'PGRST202'}}),()=>{throw Error()},()=>({data:{weekly:[]}})])
    assert.equal(await previewDashboard({rpc},start,url,'true'),null)
})
test('overlapping dashboard requests share only the same owner and day until settlement',async()=>{
  let calls=0
  const client={rpc:async()=>{calls++;return {error:true}}}
  const run=id=>previewDashboard(client,start,url,'true',id)
  await Promise.all([run('a'),run('a'),run('b')])
  assert.equal(calls,2)
  await run('a')
  assert.equal(calls,3)
})
