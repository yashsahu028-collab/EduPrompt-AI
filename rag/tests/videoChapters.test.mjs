import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseVideoStart,time,timestampLink,retainChapter,nextChapter,chapterKey,MAX_SESSION_CHAPTERS} from '../../src/lib/videoChapters.ts';
const url='https://www.youtube.com/watch?v=abcdefghijk';
const other='https://www.youtube.com/watch?v=zzzzzzzzzzz';
const pack=(startSeconds=0,analysisSeconds=60,sourceUrl=url)=>({status:'ready',sourceKind:'youtube',sourceUrl,startSeconds,analysisSeconds,summary:'Study material',notes:[],quiz:[],model:'gemini-3.5-flash-lite'});
test('parse and format valid clip start times',()=>{
  assert.equal(parseVideoStart('0:00'),0);assert.equal(parseVideoStart('12:34'),754);
  assert.equal(parseVideoStart('1:02:03'),3723);assert.equal(time(3723),'1:02:03');
  for(const v of ['2:00:00','120:00','-1:00','1:60','a','1:2','1:60:00','']) assert.equal(parseVideoStart(v),null);
});
test('only canonical YouTube URLs can become timestamp links',()=>{
  assert.equal(timestampLink(url,602),url+'&t=602s');
  for(const v of ['https://evil.com/','https://www.youtube.com.evil.com/watch?v=abcdefghijk',url+'&evil=1',null])assert.equal(timestampLink(v,0),null);
  for(const value of [-1,7201,0.5])assert.equal(timestampLink(url,value),null);
});
test('chapter collection sorts, replaces duplicate, caps and changes source cleanly',()=>{
  let list=retainChapter([],pack(60));list=retainChapter(list,pack(0));assert.deepEqual(list.map(p=>p.startSeconds),[0,60]);
  list=retainChapter(list,{...pack(60),summary:'Updated'});
  assert.equal(list.length,2);assert.equal(list[1].summary,'Updated');
  assert.notEqual(chapterKey(pack(0,30)),chapterKey(pack(0,60)));
  for(let i=0;i<40;i++)list=retainChapter(list,pack(i*60));
  assert.equal(list.length,MAX_SESSION_CHAPTERS);
  list=retainChapter(list,pack(0,30,other));assert.equal(list.length,1);assert.equal(list[0].sourceUrl,other);
  assert.equal(retainChapter(list,{...pack(),status:'insufficient_content'}),list);
});
test('next chapter auto-advances requested range without exceeding two hours',()=>{
  assert.deepEqual(nextChapter(pack(60,120)),{startSeconds:180,seconds:120});
  assert.deepEqual(nextChapter(pack(7100,60)),{startSeconds:7160,seconds:40});
  assert.equal(nextChapter(pack(7140,60)),null);
  assert.equal(nextChapter({...pack(),sourceKind:'file'}),null);
});
