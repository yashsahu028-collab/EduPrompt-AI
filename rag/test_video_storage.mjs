import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';
import {randomUUID,randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {createClient} from '@supabase/supabase-js';
import {makeSavedChapter,readSavedChapter} from '../src/lib/videoStorageData.ts';
const url='http://127.0.0.1:54321';
const table='video_study_chapters_v1';
function checked(r,label){if(r.error)throw new Error(label+': '+r.error.message);return r.data;}
async function main(){
 if(existsSync('supabase/.temp/project-ref')||process.env.SUPABASE_PROJECT_ID)throw new Error('Refusing linked project.');
 const env=readFileSync('.env.local','utf8');
 if(!env.split(/\r?\n/).includes('VITE_SUPABASE_URL='+url)||!env.split(/\r?\n/).includes('VITE_RAG_STAGE_PROJECT_REF=local-eduprompt'))throw new Error('Not a verified local preview.');
 const status=Object.fromEntries(execFileSync('supabase',['status','-o','env'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).split(/\r?\n/).flatMap(line=>{
   const m=line.trim().match(/^([A-Z_]+)=(?:"([^"]*)"|'([^']*)'|([^\s]+))$/);return m?[[m[1],m[2]??m[3]??m[4]]]:[];
 }));
 if(![url,'http://localhost:54321'].includes(status.API_URL))throw new Error('Local API not confirmed.');
 const anon=status.ANON_KEY??status.PUBLISHABLE_KEY,secret=status.SERVICE_ROLE_KEY??status.SECRET_KEY;
 if(!anon||!secret)throw new Error('Local API keys unavailable.');
 const client=key=>createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 const admin=client(secret),guest=client(anon),created=[];
 async function student(){
   const email='video-test-'+randomUUID()+'@example.com',password=randomBytes(24).toString('base64url')+'Aa1!';
   const id=checked(await admin.auth.admin.createUser({email,password,email_confirm:true}),'Create local test student').user.id;
   created.push(id);const auth=client(anon);
   checked(await auth.auth.signInWithPassword({email,password}),'Sign in');
   return {id,email,password,auth};
 }
 const pack={status:'ready',sourceKind:'youtube',sourceUrl:'https://www.youtube.com/watch?v=abcdefghijk',startSeconds:30,analysisSeconds:30,
    model:'gemini-3.5-flash-lite',summary:'Synthetic test only',notes:[{second:30,text:'One'},{second:31,text:'Two'}],
    quiz:[{question:'Test?',options:['A','B','C','D'],answerIndex:0,explanation:'Synthetic'}]};
 const turn={question:'Test?',reply:{status:'answered',sourceKind:'youtube',sourceUrl:pack.sourceUrl,model:pack.model,startSeconds:30,analysisSeconds:30,
    claims:[{text:'Synthetic',evidence:'Synthetic',second:31}]}};
 const row=makeSavedChapter(pack,[turn],{0:0});
 try{
   const a=await student(),b=await student();
   const own=()=>a.auth.from(table).select('*').eq('user_id',a.id);
   const foreign=()=>b.auth.from(table);
   assert.ok((await guest.from(table).select('*')).error,'Guest read denied');
   assert.ok((await guest.from(table).insert({...row,user_id:a.id})).error,'Guest insert denied');
   assert.ok((await guest.from(table).update({chat:[]}).eq('user_id',a.id)).error,'Guest update denied');
   assert.ok((await guest.from(table).delete().eq('user_id',a.id)).error,'Guest delete denied');
   checked(await a.auth.from(table).insert({...row,user_id:a.id}),'Owner save');
   assert.equal(checked(await own(),'Owner read').length,1);
   assert.equal(checked(await foreign().select('*').eq('user_id',a.id),'Foreign read').length,0);
   assert.ok((await foreign().insert({...row,user_id:a.id})).error,'Forged owner denied');
   assert.equal(checked(await foreign().update({chat:[]}).eq('user_id',a.id).select(),'Foreign update').length,0);
   assert.equal(checked(await foreign().delete().eq('user_id',a.id).select(),'Foreign delete').length,0);
   assert.ok((await a.auth.from(table).update({user_id:b.id}).eq('user_id',a.id)).error,'Owner reassignment denied');
   assert.ok((await a.auth.from(table).insert({...row,user_id:a.id,video_id:'zzzzzzzzzzz'})).error,'Mismatched metadata denied');
   checked(await a.auth.from(table).upsert({...row,user_id:a.id,quiz_choices:{0:2}},{onConflict:'user_id,video_id,start_seconds,analysis_seconds'}),'Owner resave');
   checked(await a.auth.auth.signOut(),'Sign out');
   const newSession=client(anon);checked(await newSession.auth.signInWithPassword({email:a.email,password:a.password}),'Sign in again');
   const restored=checked(await newSession.from(table).select('*').eq('user_id',a.id).single(),'Restore stored chapter');
   const data=readSavedChapter(restored);
   assert.deepEqual(data.pack,pack);assert.deepEqual(data.turns,[turn]);assert.deepEqual(data.choices,{0:2});
   assert.equal(checked(await newSession.from(table).delete().eq('user_id',a.id).select(),'Owner delete').length,1);
   assert.equal(checked(await newSession.from(table).select('*'),'Verify deletion').length,0);
   await newSession.auth.signOut();await b.auth.auth.signOut();
   console.log(JSON.stringify({localOnly:true,ownerSave:'PASS',restoreAfterLogin:'PASS',update:'PASS',delete:'PASS',anonymousCRUD:'PASS',crossUserCRUD:'PASS',ownerReassignment:'PASS',invalidMetadata:'PASS'},null,2));
 }finally{
   for(const id of created)checked(await admin.auth.admin.deleteUser(id),'Remove synthetic test user');
 }
}
main().catch(e=>{console.error('Local video storage test failed:',e.message);process.exitCode=1;});
