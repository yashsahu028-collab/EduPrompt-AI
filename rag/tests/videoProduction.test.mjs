import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHandler,productionEnabled} from '../../supabase/functions/video-learning/core.mjs';
const config={supabaseUrl:'https://uywwyycftsklxmncognu.supabase.co',anonKey:'public-test',geminiKey:'gemini-test-secret',serviceRoleKey:'service-test-secret'};
const origin='https://eduprompt-ai-9mrm.onrender.com';
const input={kind:'youtube',url:'https://youtu.be/abcdefghijk',seconds:15};
const req=(body=input,headers={})=>new Request(origin+'/video-learning',{method:'POST',headers:{origin,'content-type':'application/json',authorization:'Bearer user-token',...headers},body:JSON.stringify(body)});
const json=(value,status=200)=>new Response(JSON.stringify(value),{status});
const result={usable:true,summary:'Stack overview',notes:[{second:0,text:'Intro'},{second:10,text:'LIFO'}],quiz:[{question:'Stack order?',options:['LIFO','FIFO','Random','None'],answerIndex:0,explanation:'Last in first out'}]};
function fixture({member=true,confirmed=true,accepted=true,providerStatus=200}={}){
  const calls=[];
  const handler=createHandler(config,async(url,init)=>{
    calls.push(url);
    if(url.endsWith('/auth/v1/user')) return json({id:'test-owner',email_confirmed_at:confirmed?'2026-12-30T00:00:00Z':null});
    if(url.includes('/video_beta_access_v1?')){
      assert.equal(init.headers.Authorization,'Bearer user-token');
      assert.match(url,/user_id=eq.test-owner/);
      return json(member?[{enabled:true}]:[]);
    }
    if(url.includes('/rpc/')){
      assert.equal(init.headers.Authorization,'Bearer '+config.serviceRoleKey);
      assert.equal(JSON.parse(init.body).p_user_id,'test-owner');
      return json(url.endsWith('video_beta_reserve_v1')?accepted:null);
    }
    assert.match(url,/^https:\/\/generativelanguage.googleapis.com\//);
    assert.equal(init.headers['x-goog-api-key'],config.geminiKey);
    return providerStatus===200?json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(result)}]}}]}):json({error:{status:'RESOURCE_EXHAUSTED',message:'private-secret'}},providerStatus);
  });
  return {handler,calls};
}
test('production gate fails closed for other hosted projects, missing secrets and kill switch',async()=>{
  assert.equal(productionEnabled(config),true);
  for(const c of [{...config,supabaseUrl:'https://other.supabase.co'},{...config,serviceRoleKey:''},{...config,betaDisabled:'true'}]){
    assert.equal(productionEnabled(c),false);
    assert.equal((await createHandler(c,()=>assert.fail('unexpected fetch'))(req())).status,404);
  }
});
test('wrong origin, no authentication, unverified and nonmembers cannot reach quota or AI',async()=>{
  const {handler,calls}=fixture();
  assert.equal((await handler(req(input,{origin:'https://other.example'}))).status,403);
  assert.equal((await handler(req(input,{authorization:''}))).status,401);
  assert.equal(calls.length,0);
  for(const options of [{confirmed:false},{member:false}]){
    const f=fixture(options);
    assert.equal((await f.handler(req())).status,403);
    assert.equal(f.calls.some(url=>url.includes('/rpc/')||url.includes('googleapis')),false);
  }
});
test('invalid input and quota denial avoid Gemini; valid members reserve and release quota',async()=>{
  const invalid=fixture();
  assert.equal((await invalid.handler(req({...input,url:'https://evil.example'}))).status,400);
  assert.equal(invalid.calls.length,2);
  const denied=fixture({accepted:false});
  assert.equal((await denied.handler(req())).status,429);
  assert.equal(denied.calls.length,3);
  const allowed=fixture();
  const response=await allowed.handler(req());
  assert.equal(response.status,200);
  const body=await response.text();
  assert.equal(JSON.parse(body).status,'ready');
  assert.doesNotMatch(body,/service-test-secret|gemini-test-secret/);
  assert.match(allowed.calls[2],/video_beta_reserve_v1$/);
  assert.match(allowed.calls[4],/video_beta_release_v1$/);
});
test('upstream failure still releases lease and hides provider details',async()=>{
  const f=fixture({providerStatus:429});
  const res=await f.handler(req());
  assert.equal(res.status,429);
  assert.doesNotMatch(await res.text(),/private-secret|service-test-secret/);
  assert.match(f.calls.at(-1),/video_beta_release_v1$/);
});
