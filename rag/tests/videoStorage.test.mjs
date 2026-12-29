import assert from 'node:assert/strict';
import {test} from 'node:test';
import {makeSavedChapter,readSavedChapter} from '../../src/lib/videoStorageData.ts';
export const samplePack={status:'ready',sourceKind:'youtube',sourceUrl:'https://www.youtube.com/watch?v=abcdefghijk',startSeconds:30,analysisSeconds:30,
 model:'gemini-3.5-flash-lite',summary:'A stack uses LIFO.',notes:[{second:30,text:'Introduction'},{second:39,text:'Example'}],
 quiz:[{question:'Which order?',options:['LIFO','FIFO','Random','Sorted'],answerIndex:0,explanation:'Last in, first out.'}]};
const turn={question:'Explain it',reply:{status:'answered',sourceKind:'youtube',sourceUrl:samplePack.sourceUrl,model:samplePack.model,startSeconds:30,analysisSeconds:30,
 claims:[{text:'A stack uses LIFO.',evidence:'The speaker explains LIFO.',second:39}]}};
test('saved chapter round-trip restores exact source, pack, conversation and quiz selections',()=>{
 const data=makeSavedChapter(samplePack,[turn],{0:2});
 assert.deepEqual(readSavedChapter({...data,updated_at:'2026-12-30T00:00:00Z'}),{pack:samplePack,turns:[turn],choices:{0:2},updatedAt:'2026-12-30T00:00:00Z'});
 assert.equal(data.video_id,'abcdefghijk');
});
test('reject invalid source, window, payload, model, options, and malformed persisted identity',()=>{
 for(const pack of [{...samplePack,sourceUrl:'https://evil.com/watch?v=abcdefghijk'},{...samplePack,sourceKind:'file'},{...samplePack,startSeconds:7199},
  {...samplePack,model:'wrong'},{...samplePack,notes:[{second:0,text:'bad'},samplePack.notes[1]]},{...samplePack,quiz:[{...samplePack.quiz[0],answerIndex:4}]}])
  assert.throws(()=>makeSavedChapter(pack,[],{}));
 assert.throws(()=>readSavedChapter({...makeSavedChapter(samplePack,[],{}),video_id:'zzzzzzzzzzz',updated_at:'2026-12-30T00:00:00Z'}));
});
test('reject excessive or cross-chapter conversation, invalid quiz selection, arbitrary properties are not stored',()=>{
 assert.throws(()=>makeSavedChapter(samplePack,Array(13).fill(turn),{}));
 assert.throws(()=>makeSavedChapter(samplePack,[{...turn,reply:{...turn.reply,startSeconds:0}}],{}));
 assert.throws(()=>makeSavedChapter(samplePack,[{...turn,reply:{...turn.reply,claims:[{...turn.reply.claims[0],second:61}]}}],{}));
 for(const choices of [{0:4},{1:0},{x:0},[]])assert.throws(()=>makeSavedChapter(samplePack,[],choices));
 const row=makeSavedChapter({...samplePack,base64:'unused video bytes'},[{...turn,raw:'untrusted data'}],{});
 assert.ok(!('base64' in row.pack)&&!('raw' in row.chat[0]));
});
