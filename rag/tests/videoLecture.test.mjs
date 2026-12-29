import assert from 'node:assert/strict';
import {test} from 'node:test';
import {planLecture,normalizeLectureUrl,parseLectureEnd,lectureProgress,lectureQuiz,runLectureBatch,LECTURE_COOLDOWN_MS,MAX_LECTURE_CHAPTERS} from '../../src/lib/videoLecture.ts';
const url='https://www.youtube.com/watch?v=abcdefghijk';
const pack=w=>({status:'ready',sourceKind:'youtube',sourceUrl:w.url,startSeconds:w.startSeconds,analysisSeconds:w.seconds,model:'gemini-3.5-flash-lite',
  summary:'Synthetic lesson',notes:[{second:w.startSeconds,text:'First'},{second:w.startSeconds+w.seconds,text:'Last'}],
  quiz:[{question:'Question?',options:['A','B','C','D'],answerIndex:0,explanation:'Explanation'}]});
const empty=w=>({...pack(w),status:'insufficient_content',summary:'',notes:[],quiz:[]});
const plan=()=>planLecture(url,'0:00','1:30',30);
const setup=()=>{const abort=new AbortController(),calls=[],waits=[],updates=[];
  return {abort,calls,waits,updates,options:{rows:plan(),mode:'queued',signal:abort.signal,onChange:r=>updates.push(r),
    generate:async w=>{calls.push(w.startSeconds);return pack(w);},wait:async ms=>{waits.push(ms);}}};};
test('plan normalizes links and creates contiguous nonoverlapping segments including a short tail',()=>{
  const rows=planLecture('https://youtu.be/abcdefghijk?si=abc','0:15','1:20',30);
  assert.deepEqual(rows.map(x=>[x.window.startSeconds,x.window.seconds]),[[15,30],[45,30],[75,5]]);
  assert.ok(rows.every(x=>x.window.url===url&&x.status==='queued'));
  assert.equal(normalizeLectureUrl('https://m.youtube.com/shorts/abcdefghijk'),url);
  assert.equal(parseLectureEnd('2:00:00'),7200);
  assert.equal(planLecture(url,'0:00','2:00:00',120).length,MAX_LECTURE_CHAPTERS);
});
test('reject unsafe video links and invalid, too long or reversed ranges',()=>{
  for(const value of ['https://evil.com/watch?v=abcdefghijk','https://www.youtube.com.evil.com/watch?v=abcdefghijk','http://youtu.be/abcdefghijk','https://a@youtu.be/abcdefghijk','https://youtube.com/watch?v=abcdefghijk&v=zzzzzzzzzzz'])assert.throws(()=>normalizeLectureUrl(value));
  for(const [start,end,segment] of [['1:00','0:30',30],['0:00','2:00:01',120],['0:00','30:01',30],['0:00','1:00',15],['1:59:59','2:00:00',121]])assert.throws(()=>planLecture(url,start,end,segment));
});
test('runs one chapter at a time with cooldown, preserves all 3 validated packs and combines quizzes',async()=>{
  const f=setup();let active=0;
  const result=await runLectureBatch({...f.options,generate:async w=>{active++;assert.equal(active,1);await Promise.resolve();active--;f.calls.push(w.startSeconds);return pack(w);}});
  assert.deepEqual(f.calls,[0,30,60]);assert.deepEqual(f.waits,[LECTURE_COOLDOWN_MS,LECTURE_COOLDOWN_MS]);
  assert.equal(lectureProgress(result.rows).ready,3);assert.equal(lectureQuiz(result.rows).length,3);
  assert.deepEqual(lectureQuiz(result.rows).map(q=>q.startSeconds),[0,30,60]);
  assert.equal(result.paused,false);
});
test('pausing during an in-flight request retains the completed chapter and never starts another; resume skips completed',async()=>{
  const f=setup();
  const first=await runLectureBatch({...f.options,generate:async w=>{f.calls.push(w.startSeconds);f.abort.abort();return pack(w);}});
  assert.deepEqual(f.calls,[0]);assert.deepEqual(first.rows.map(x=>x.status),['ready','queued','queued']);assert.equal(first.paused,true);
  const g=setup();const next=await runLectureBatch({...g.options,rows:first.rows});
  assert.deepEqual(g.calls,[30,60]);assert.equal(lectureProgress(next.rows).ready,3);
});
test('retries only explicit local cooldown once and does not retry provider quota',async()=>{
  const f=setup();let attempts=0;
  const result=await runLectureBatch({...f.options,generate:async w=>{
    f.calls.push(w.startSeconds);
    if(attempts++===0)throw new Error('Please wait before starting another video.');
    if(w.startSeconds===30)throw new Error('Gemini HTTP 429 [QUOTA]: Gemini usage limit reached.');
    return pack(w);
  }});
  assert.deepEqual(f.calls,[0,0,30]);assert.deepEqual(f.waits,[LECTURE_COOLDOWN_MS,LECTURE_COOLDOWN_MS]);
  assert.deepEqual(result.rows.map(x=>x.status),['ready','failed','queued']);assert.ok(result.notice);
});
test('insufficient content stays distinct, failed retry targets failed only, and quiz excludes missing chapters',async()=>{
  const f=setup();
  const first=await runLectureBatch({...f.options,generate:async w=>{
    if(w.startSeconds===0)return empty(w);
    if(w.startSeconds===30)throw new Error('Gemini processing timed out. Try a shorter chapter.');
    return pack(w);
  }});
  assert.deepEqual(first.rows.map(x=>x.status),['insufficient_content','failed','ready']);
  assert.equal(lectureQuiz(first.rows).length,1);
  const g=setup();const next=await runLectureBatch({...g.options,rows:first.rows,mode:'failed'});
  assert.deepEqual(g.calls,[30]);assert.deepEqual(next.rows.map(x=>x.status),['insufficient_content','ready','ready']);
  assert.equal(lectureQuiz(next.rows).length,2);
});
test('wrong source and window are rejected; two consecutive failures stop future AI calls',async()=>{
  const f=setup();
  const r=await runLectureBatch({...f.options,generate:async w=>({...pack(w),sourceUrl:'https://www.youtube.com/watch?v=zzzzzzzzzzz'})});
  assert.deepEqual(r.rows.map(x=>x.status),['failed','failed','queued']);assert.equal(lectureQuiz(r.rows).length,0);assert.ok(r.notice);
});
test('pausing during cooldown prevents the next model request',async()=>{
  const f=setup();
  const r=await runLectureBatch({...f.options,wait:async()=>f.abort.abort()});
  assert.deepEqual(f.calls,[0]);assert.deepEqual(r.rows.map(x=>x.status),['ready','queued','queued']);
});
