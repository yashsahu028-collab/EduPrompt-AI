import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseVideoChatReply,historyForChapter,recordVideoTurn,pruneVideoChats,MAX_VIDEO_CHAT_TURNS} from '../../src/lib/videoChat.ts';
import {chapterKey} from '../../src/lib/videoChapters.ts';
const url='https://www.youtube.com/watch?v=abcdefghijk';
const chapter=(startSeconds=30,sourceUrl=url)=>({status:'ready',sourceKind:'youtube',sourceUrl,startSeconds,analysisSeconds:30,model:'gemini-3.5-flash-lite',summary:'Example',notes:[],quiz:[]});
const reply={status:'answered',sourceKind:'youtube',sourceUrl:url,startSeconds:30,analysisSeconds:30,model:'gemini-3.5-flash-lite',claims:[{text:'A stack uses LIFO.',evidence:'The speaker explains LIFO.',second:34}]};
test('client validates source, chapter, answer shape and evidence bounds before rendering',()=>{
  assert.deepEqual(parseVideoChatReply(reply,chapter()),reply);
  for(const v of [{...reply,sourceUrl:'https://evil.com'},{...reply,startSeconds:0},{...reply,analysisSeconds:60},{...reply,claims:[]},{...reply,claims:[{...reply.claims[0],second:61}]},{...reply,claims:[{...reply.claims[0],evidence:''}]}])assert.throws(()=>parseVideoChatReply(v,chapter()));
  assert.deepEqual(parseVideoChatReply({...reply,status:'insufficient_content',claims:[]},chapter()).claims,[]);
});
test('chapter chats retain bounded turns, use three answered context turns, and never mix sources or windows',()=>{
  const ch=chapter(),other=chapter(0),newSource=chapter(30,'https://www.youtube.com/watch?v=zzzzzzzzzzz');
  let chats={};
  for(let i=0;i<15;i++)chats=recordVideoTurn(chats,ch,{question:'Question '+i,reply});
  assert.equal(chats[chapterKey(ch)].length,MAX_VIDEO_CHAT_TURNS);
  chats=recordVideoTurn(chats,ch,{question:'unrelated',reply:{...reply,status:'insufficient_content',claims:[]}});
  assert.deepEqual(historyForChapter(ch,chats).map(t=>t.question),['Question 12','Question 13','Question 14']);
  assert.deepEqual(historyForChapter(other,chats),[]);
  assert.deepEqual(historyForChapter(newSource,chats),[]);
  assert.deepEqual(pruneVideoChats(chats,[other,newSource]),{});
  assert.deepEqual(pruneVideoChats(chats,[ch]),chats);
});
