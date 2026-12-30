import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseLectureQuestion,createLectureSearch,retrieveChapters,validateLectureAnswer,lectureProvider} from '../../supabase/functions/video-learning/lecture-rag.mjs';
import {createHandler} from '../../supabase/functions/video-learning/core.mjs';
import {lectureSource,parseLectureReply} from '../../src/lib/videoRag.ts';

const url='https://www.youtube.com/watch?v=abcdefghijk';
const chapter=(start,summary,notes)=>({startSeconds:start,analysisSeconds:30,summary,notes:notes.map((text,i)=>({second:start+i*5,text}))});
const chapters=[chapter(0,'Arrays store adjacent elements.',['Arrays store elements in contiguous memory.','An index accesses the element.']),chapter(30,'A stack uses LIFO.',['A stack removes the last item first.','Push adds a new item.'])];
const body={action:'lecture_ask',sourceUrl:url,chapters,question:'How does a stack remove items?'};
const v=(i,n=1)=>Array.from({length:768},(_,j)=>j===i?n:0);
const good={answerable:true,claims:[{text:'A stack follows last-in-first-out.',evidence:[{id:'C1N0',quote:'removes the last item first.'}]}]};
const mock=()=>{const calls=[];return {calls,provider:{
  async batchEmbed(texts){calls.push(['batch',texts]);return [...texts.slice(0,-1).map((_,i)=>v(i,2)),v(1,3)];},
  async embed(text){calls.push(['embed',text]);return v(1,4);},
  async generate(req){calls.push(['generate',req]);return good;}
}}};
test('strict input source, limits, duplicates, chapter range and sorting',()=>{
  const parsed=parseLectureQuestion({...body,chapters:[...chapters].reverse()});
  assert.deepEqual(parsed.chapters,chapters);
  for(const bad of [{...body,sourceUrl:'https://evil.example/watch?v=abcdefghijk'},{...body,question:''},{...body,chapters:[]},
    {...body,chapters:Array(61).fill(chapters[0])},{...body,chapters:[chapters[0],chapters[0]]},
    {...body,chapters:[{...chapters[0],analysisSeconds:121}]},{...body,chapters:[{...chapters[1],notes:[{second:1,text:'outside'},chapters[1].notes[1]]}]},
    {...body,chapters:[{...chapters[0],summary:'x'.repeat(2401)}]}])assert.throws(()=>parseLectureQuestion(bad));
});
test('cold search embeds each chapter and query in one batch; warm search reuses vectors and citations come from notes',async()=>{
  const f=mock(),search=createLectureSearch(f.provider);
  const first=await search(parseLectureQuestion(body),'owner');
  assert.equal(first.status,'answered');assert.equal(first.metrics.cacheHit,false);
  assert.equal(first.metrics.dimensions,768);
  assert.deepEqual(first.claims[0].citations,[{startSeconds:30,analysisSeconds:30,second:30,excerpt:'removes the last item first.'}]);
  assert.equal(f.calls[0][1].length,3);
  assert.match(f.calls[0][1][2],/^task: question answering \| query:/);
  assert.equal(f.calls[1][0],'generate');
  const payload=JSON.stringify(f.calls[1][1]);assert.ok(!payload.includes('fileData')&&!payload.includes('inlineData')&&!payload.includes(url));
  const second=await search(parseLectureQuestion({...body,question:'What does a stack do?'}),'owner');
  assert.equal(second.metrics.cacheHit,true);
  assert.deepEqual(f.calls.map(c=>c[0]),['batch','generate','embed','generate']);
});
test('cache isolated by authenticated user, changed notes, source and expiration',async()=>{
  let time=0;const f=mock(),search=createLectureSearch(f.provider,{now:()=>time});
  const input=parseLectureQuestion(body);
  assert.equal((await search(input,'A')).metrics.cacheHit,false);
  assert.equal((await search(input,'B')).metrics.cacheHit,false);
  assert.equal((await search(input,'A')).metrics.cacheHit,true);
  assert.equal((await search(parseLectureQuestion({...body,chapters:[{...chapters[0],summary:'New summary'},chapters[1]]}),'A')).metrics.cacheHit,false);
  assert.equal((await search(parseLectureQuestion({...body,sourceUrl:'https://www.youtube.com/watch?v=zzzzzzzzzzz'}),'A')).metrics.cacheHit,false);
  time=16*60*1000;
  assert.equal((await search(input,'A')).metrics.cacheHit,false);
});
test('top five semantic/lexical matches are bounded and relevant chapter ranks first',()=>{
  const many=Array.from({length:10},(_,i)=>chapter(i*30,i===7?'Stack operations':'Array operations',['First note','Second note']));
  const rows=retrieveChapters(many,many.map((_,i)=>v(i)),v(7),'stack');
  assert.equal(rows.length,5);assert.equal(rows[0].index,7);
});
test('unknown ID, fabricated quote, missing evidence, malformed claim and abstention fail closed',()=>{
  const sources=[{id:'C1N0',startSeconds:30,analysisSeconds:30,second:30,text:'A stack removes the last item first.'}];
  assert.equal(validateLectureAnswer(good,sources).status,'answered');
  for(const bad of [null,{answerable:false,claims:[]},{...good,claims:[{text:'Unverified',evidence:[]}]},
    {...good,claims:[{...good.claims[0],evidence:[{id:'C9N0',quote:'removes the last item first.'}]}]},
    {...good,claims:[{...good.claims[0],evidence:[{id:'C1N0',quote:'removes the oldest item first.'}]}]}])
    assert.deepEqual(validateLectureAnswer(bad,sources),{status:'insufficient_context',claims:[]});
});
test('invalid vector dimension or count stops generation and does not cache invalid data',async()=>{
  for(const result of [[v(0)],[[1],v(1),v(2)],[v(0,0),v(1),v(2)]]){
    let generated=false;const search=createLectureSearch({batchEmbed:async()=>result,generate:async()=>{generated=true;}});
    await assert.rejects(search(parseLectureQuestion(body),'A'));assert.equal(generated,false);
  }
});
test('REST request uses the verified 768-dimensional batch shape and handles provider quota',async()=>{
  const provider=lectureProvider('secret',async(url,init)=>{
    assert.match(url,/gemini-embedding-2:batchEmbedContents$/);
    assert.equal(init.headers['x-goog-api-key'],'secret');
    const data=JSON.parse(init.body);
    assert.equal(data.requests.length,2);
    for(const r of data.requests){assert.equal(r.outputDimensionality,768);assert.equal(r.model,'models/gemini-embedding-2');assert.ok(!('taskType' in r));}
    return Response.json({embeddings:[{values:v(0)},{values:v(1)}]});
  });
  assert.equal((await provider.batchEmbed(['one','two'])).length,2);
  await assert.rejects(lectureProvider('secret',async()=>Response.json({}, {status:429})).batchEmbed(['one']),e=>e.status===429);
});
test('existing local edge handler authenticates, rejects hosted configuration, routes lecture asks and shares cooldown',async()=>{
  const config={enabled:'true',stageRef:'local-eduprompt',supabaseUrl:'http://kong:8000',anonKey:'anon',geminiKey:'secret'};
  const request=(b=body,token='Bearer test')=>new Request('http://localhost/video-learning',{method:'POST',headers:{origin:'http://127.0.0.1:5173','content-type':'application/json',authorization:token},body:JSON.stringify(b)});
  const calls=[];
  const fetcher=async(url,init)=>{
    calls.push(url);
    if(url.endsWith('/auth/v1/user'))return init.headers.Authorization==='Bearer test'?Response.json({id:'user'}):Response.json({}, {status:401});
    if(url.endsWith(':batchEmbedContents'))return Response.json({embeddings:[0,1,1].map(i=>({values:v(i)}))});
    if(url.endsWith(':generateContent'))return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(good)}]}}]});
    throw new Error('Unexpected URL');
  };
  const handler=createHandler(config,fetcher);
  assert.equal((await handler(request(body,'Bearer wrong'))).status,401);
  assert.equal(calls.length,1);
  assert.equal((await createHandler({...config,supabaseUrl:'https://example.supabase.co'},fetcher)(request())).status,404);
  const response=await handler(request());assert.equal(response.status,200);
  const reply=await response.json();assert.equal(reply.status,'answered');
  assert.equal((await handler(request({kind:'youtube',url}))).status,429);
  assert.equal(calls.filter(x=>x.endsWith(':generateContent')).length,1);
});
test('browser scope excludes other videos, files and failed packs, deduplicates, and validates returned citations',async()=>{
  const packs=chapters.map(c=>({...c,sourceUrl:url,status:'ready',sourceKind:'youtube'}));
  const source=lectureSource(url,[...packs,{...packs[0],sourceUrl:'https://www.youtube.com/watch?v=zzzzzzzzzzz'},{...packs[0],sourceKind:'file'},{...packs[0],status:'insufficient_content'},packs[0]]);
  assert.equal(source.chapters.length,2);
  const f=mock(),reply=await createLectureSearch(f.provider)(parseLectureQuestion(body),'owner');
  assert.deepEqual(parseLectureReply(reply,source),reply);
  const wrong=structuredClone(reply);wrong.claims[0].citations[0].second=15;
  assert.throws(()=>parseLectureReply(wrong,source));
  const fake=structuredClone(reply);fake.claims[0].citations[0].excerpt='Invented note.';
  assert.throws(()=>parseLectureReply(fake,source));
  assert.throws(()=>parseLectureReply({...reply,sourceUrl:'https://www.youtube.com/watch?v=zzzzzzzzzzz'},source));
});
