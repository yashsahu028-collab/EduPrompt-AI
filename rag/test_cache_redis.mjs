// Disposable local Redis integration, no network services or AI keys required.
import {createClient} from '@redis/client';
import {redisStore,cacheKey,requestCache} from '../supabase/functions/fast-chat/cache.mjs';
import assert from 'node:assert/strict';
const client=createClient({socket:{host:'127.0.0.1',port:16439,reconnectStrategy:false}});
client.on('error',()=>{});
await client.connect();
try {
  const store=redisStore(client);
  const user=crypto.randomUUID();
  const open=stats=>requestCache(store,user,{documentId:null,question:'sample'},'test',stats,new AbortController().signal);
  const first=await open({});
  await assert.rejects(open({}),{status:409});
  const body={text:'example'};
  const reply=await first.general(body,async()=>({answer:'result',status:'answered'}),()=>{});
  await first.commit(reply);
  await first.release();
  const stats={}, second=await open(stats);
  const hit=await second.general(body,()=>assert.fail(),()=>{});
  assert.equal(hit.answer,'result');
  assert.equal(stats.answer,'hit');
  await second.release();
  const ttl=await client.ttl(await cacheKey(user,'general',null,'test',body));
  assert.ok(ttl>0 && ttl<=300);
  assert.equal(store.backend,'redis');
  console.log('Redis PASS: lease, duplicate rejection, release, answer replay and TTL');
} finally {client.destroy();}
