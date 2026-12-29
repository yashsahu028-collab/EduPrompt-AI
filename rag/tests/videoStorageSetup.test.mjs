import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,copyFileSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';

const sqlPath=resolve('rag/sql/video_staging.sql');
const scriptPath=resolve('rag/local_video_storage.sh');

test('the preview SQL is a single DO statement rather than multiple prepared statements',()=>{
  const sql=readFileSync(sqlPath,'utf8').replace(/^--[^\n]*\n/gm,'').trim();
  assert.match(sql,/^do \$video_storage_setup\$\nbegin\n[\s\S]+\nend;\n\$video_storage_setup\$;$/);
  assert.equal((sql.match(/\$video_storage_setup\$/g)??[]).length,2);
  assert.doesNotMatch(sql,/^\s*(begin\s*;|commit\s*;|rollback\s*;)/im);
});

function runSetup({linked=false,remote=false,fail=false}={}){
  const root=mkdtempSync(join(tmpdir(),'eduprompt-storage-'));
  try{
    mkdirSync(join(root,'rag/sql'),{recursive:true});
    mkdirSync(join(root,'bin'));
    copyFileSync(sqlPath,join(root,'rag/sql/video_staging.sql'));
    copyFileSync(scriptPath,join(root,'rag/local_video_storage.sh'));
    writeFileSync(join(root,'.env.local'),'VITE_SUPABASE_URL=http://127.0.0.1:54321\nVITE_RAG_STAGE_PROJECT_REF=local-eduprompt\n');
    if(linked){
      mkdirSync(join(root,'supabase/.temp'),{recursive:true});
      writeFileSync(join(root,'supabase/.temp/project-ref'),'hosted-ref');
    }
    writeFileSync(join(root,'bin/supabase'),`#!/usr/bin/env bash
set -eu
printf '%s\\n' "$*" >> "$MOCK_LOG"
case "$*" in
  'status -o env') echo 'API_URL="${remote?'https://remote.example':'http://127.0.0.1:54321'}"';;
  'db query --help') echo '--file';;
  'db query --local --file rag/sql/video_staging.sql') ${fail?'exit 1':'true'};;
  'db query --local select '*) echo 'video_study_chapters_v1 true 4';;
  *) exit 9;;
esac
`,{mode:0o700});
    const env={...process.env,PATH:join(root,'bin')+':'+process.env.PATH,MOCK_LOG:join(root,'commands.log')};
    delete env.SUPABASE_PROJECT_ID;
    const result=spawnSync('bash',[join(root,'rag/local_video_storage.sh')],{encoding:'utf8',env});
    return {status:result.status,stdout:result.stdout,commands:existsSync(env.MOCK_LOG)?readFileSync(env.MOCK_LOG,'utf8'):''};
  }finally{rmSync(root,{recursive:true,force:true});}
}
test('setup applies only to verified local stack and verifies table afterward',()=>{
  const r=runSetup();
  assert.equal(r.status,0);
  assert.match(r.commands,/db query --local --file rag\/sql\/video_staging\.sql/);
  assert.match(r.commands,/db query --local select/);
  assert.match(r.stdout,/Local video chapter table applied/);
});
test('setup refuses linked or nonlocal targets and stops when SQL fails',()=>{
  for(const mode of [{linked:true},{remote:true}]){
    const r=runSetup(mode);
    assert.notEqual(r.status,0);
    assert.doesNotMatch(r.commands,/db query/);
  }
  const r=runSetup({fail:true});
  assert.notEqual(r.status,0);
  assert.doesNotMatch(r.commands,/db query --local select/);
  assert.doesNotMatch(r.stdout,/table applied/);
});
