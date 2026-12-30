import { RequestError, normalizeVector, EMBEDDING_MODEL } from '../rag-chat/core.mjs';

export async function cacheKey(...scope) {
  const bytes = new TextEncoder().encode(JSON.stringify(['edu43-v1', ...scope]));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return 'edu43:' + Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('');
}

export function memoryStore(clock=Date.now) {
  const rows = new Map();
  function get(k) {
    const row = rows.get(k);
    if (row && row.until > clock()) return row.value;
    rows.delete(k);
    return null;
  }
  function set(k,value,ttl) {
    if (!rows.has(k) && rows.size >= 256) rows.delete(rows.keys().next().value);
    rows.set(k,{value,until:clock()+ttl*1000});
  }
  return {
    get, set,
    count(k) {
      if (!get(k)) set(k,0,60);
      return ++rows.get(k).value;
    },
    lock(k,id) { if (get(k)) return false; set(k,id,70); return true; },
    release(k,id) { if (get(k)===id) rows.delete(k); },
  };
}

// No connection or credential in browser code. Redis faults degrade to per-worker limits.
export function redisStore(client) {
  let connecting, backoff=0;
  const fallback=memoryStore();
  async function execute(fn, backup) {
    if(Date.now()<backoff) return backup();
    let timer;
    try {
      return await Promise.race([ (async()=>{
        if(!client.isReady) {
          connecting ??= client.connect().finally(()=>{connecting=undefined});
          await connecting;
        }
        return fn();
      })(), new Promise((_,reject)=>{timer=setTimeout(reject,350);}) ]);
    } catch { backoff=Date.now()+5000; return backup(); }
    finally {clearTimeout(timer);}
  }
  return {
    ping:()=>execute(async()=>await client.ping()==='PONG',()=>false),
    get backend(){return Date.now()<backoff?"memory-fallback":"redis";},
    get:k=>execute(()=>client.get(k),()=>fallback.get(k)),
    set:(k,v,t)=>execute(()=>client.set(k,v,{EX:t}),()=>fallback.set(k,v,t)),
    count:k=>execute(()=>client.eval("local n=redis.call('incr',KEYS[1]); if n==1 then redis.call('expire',KEYS[1],60) end; return n",{keys:[k]}),()=>fallback.count(k)),
    lock:(k,id)=>execute(()=>client.set(k,id,{EX:70,NX:true}),()=>fallback.lock(k,id)),
    release:(k,id)=>execute(()=>client.eval("if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end; return 0",{keys:[k],arguments:[id]}),()=>fallback.release(k,id))
  };
}

export async function requestCache(store, user, input, model, stats, signal) {
  if (!user) throw new RequestError(401,'Please sign in first.');
  const key=(kind,...args)=>cacheKey(user,kind,input.documentId,...args);
  if(await store.count(await cacheKey(user,'rate'))>12)
    throw new RequestError(429,'Too many chat requests. Please wait a minute.');
  const lock=await key('active',input), id=crypto.randomUUID();
  if(!await store.lock(lock,id)) throw new RequestError(409,'This question is already being answered.');
  let pending;
  async function read(k,kind,valid) {
    stats[kind]='miss';
    try {
      const raw=await store.get(k);
      if(raw) {
        const value=JSON.parse(raw);
        if(valid(value)) {stats[kind]='hit';return value;}
      }
    } catch { /* Invalid cache entries are misses. */ }
  }
  return {
    release:()=>store.release(lock,id),
    async embedding(text,run) {
      const k=await key('embedding',EMBEDDING_MODEL,768,text);
      const hit=await read(k,'embedding',v=>Boolean(normalizeVector(v)));
      if(hit) return hit;
      const vector=await run(text);
      normalizeVector(vector);
      if(!signal.aborted) await store.set(k,JSON.stringify(vector),900);
      return vector;
    },
    async generate(body,run) {
      // Includes the actual evidence text, history, prompt and response schema.
      const k=await key('claims',model,body);
      const hit=await read(k,'answer',v=>v?.answerable===true && Array.isArray(v.claims));
      pending=null;
      if(hit) return hit; // Core still validates every quote against fresh retrieval.
      const raw=await run(body);
      pending={k,value:raw};
      return raw;
    },
    async general(body,run,emit) {
      const k=await key('general',model,body);
      const hit=await read(k,'answer',v=>typeof v==='string' && v.trim() && v.length<=12000);
      if(hit) {emit(hit);return {mode:'general',status:'answered',answer:hit,citations:[]};}
      const reply=await run();
      pending={k,value:reply.answer};
      return reply;
    },
    async commit(reply) {
      if(pending && reply.status==='answered' && !signal.aborted)
        await store.set(pending.k,JSON.stringify(pending.value),300);
    }
  };
}

export async function retryGemini(fetcher,url,init,stats) {
  const response=await fetcher(url,init);
  if(!url.startsWith('https://generativelanguage.googleapis.com/v1beta/models/') ||
      ![502,503].includes(response.status) || stats.retries || init.signal.aborted) return response;
  const header=response.headers.get('retry-after');
  if(header!==null && !/^[01]$/.test(header)) return response;
  stats.retries++;
  await response.body?.cancel().catch(()=>{});
  await new Promise(resolve=>setTimeout(resolve,header==='1'?1000:250+Math.random()*250));
  init.signal.throwIfAborted();
  return fetcher(url,init);
}
