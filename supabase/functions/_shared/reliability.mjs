// State lives for one warm worker. Only verified session IDs enter this map.
export function admission({now=Date.now, limit=12, capacity=2048}={}) {
  const users=new Map();
  return async (user,input)=>{
    const bytes=new TextEncoder().encode(JSON.stringify(input));
    const key=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)).join('.');
    const time=now();
    let row=users.get(user);
    if(!row){
      if(users.size>=capacity){
        for(const [id,r] of users) if(!r.active.size && r.until<=time) users.delete(id);
        if(users.size>=capacity) return {status:503};
      }
      row={until:time+60000,count:0,active:new Set()};
      users.set(user,row);
    }
    if(row.until<=time){row.count=0;row.until=time+60000;}
    if(row.active.has(key)) return {status:409};
    if(row.count>=limit || row.active.size>=3) return {status:429};
    row.count++;
    row.active.add(key);
    return {release:()=>row.active.delete(key)};
  };
}

// One circuit per provider operation. Never gate Supabase Auth, DB or Storage.
// Count transport failures and 5xx before headers. Never replay a partial stream.
export function protectGemini(fetcher,{now=Date.now,threshold=3,cooldown=30000}={}){
  const circuits=new Map();
  return async (url,init={})=>{
    const op=typeof url==='string' && url.match(/^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/[\w.-]+:(\w+)(?:\?|$)/)?.[1];
    if(!op) return fetcher(url,init);
    init.signal?.throwIfAborted();
    const state=circuits.get(op) ?? {failures:0,until:0,probing:false,epoch:0};
    circuits.set(op,state);
    if(state.probing || now()<state.until){
      return new Response(null,{status:503,headers:{'Retry-After':String(Math.max(2,Math.ceil((state.until-now())/1000)))}});
    }
    const epoch=state.epoch;
    if(state.until) state.probing=true;
    function record(failed){
      if(epoch!==state.epoch) return;
      state.probing=false;
      if(!failed){state.failures=0;state.until=0;}
      else if(++state.failures>=threshold){state.until=now()+cooldown;state.epoch++;}
    }
    try {
      const response=await fetcher(url,init);
      record(response.status>=500);
      return response;
    } catch(error) {
      if(init.signal?.aborted && !['TimeoutError','deadline'].includes(init.signal.reason?.name??init.signal.reason)){
        if(epoch===state.epoch) state.probing=false;
      } else record(true);
      throw error;
    }
  };
}

// Log only a fixed endpoint label, numeric response status and duration.
export function observe(endpoint,handler,log=entry=>console.info(JSON.stringify(entry))){
  return async req=>{
    const start=performance.now();
    let status=500;
    try{
      const response=await handler(req);
      status=response.status;
      return response;
    }finally{
      if(req.method==='POST') try{
        log({event:'ai_request',endpoint,status,totalMs:Math.round(performance.now()-start)});
      }catch{ /* Telemetry must not affect requests. */ }
    }
  };
}
