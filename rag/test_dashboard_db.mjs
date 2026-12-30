// Disposable PostgreSQL only. Never reads environment credentials.
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const db = new PGlite()
const read = name => readFileSync(new URL('./sql/'+name, import.meta.url),'utf8')
const alice='00000000-0000-4000-8000-000000000001'
const bob='00000000-0000-4000-8000-000000000002'
try {
  const schema=read('local_bootstrap.sql').split('create table public.profiles')[1]
    .split('create index document_chunks_embedding_hnsw_idx')[0].replace('extensions.vector(768)','real[]')
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; grant usage on schema auth to authenticated;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid stable language sql as
      $$ select current_setting('test.uid',true)::uuid $$;
    create table public.profiles${schema}
    insert into auth.users values ('${alice}'),('${bob}');
    insert into public.profiles(user_id,full_name) values ('${alice}','Alice'),('${bob}','Bob');
    insert into public.summaries(user_id,title,content,created_at)
      select '${alice}',i::text,'private','2026-12-24 00:00+00' from generate_series(1,1050) i;
    insert into public.quizzes(user_id,title,questions,score,created_at)
      values ('${bob}','Bob quiz','[]',1,'2026-12-25'),('${alice}','Quiz','["secret"]',0,'2026-12-25');
    insert into public.chat_history(user_id,updated_at,created_at) values ('${alice}','2026-12-30','2026-12-01');
    insert into public.study_notes(user_id,title,created_at) values ('${alice}','Future','2026-12-31');
    insert into public.documents(user_id,file_name,storage_path,created_at) values ('${alice}','a','b','2026-12-28');
  `)
  for(let i=0;i<2;i++) await db.exec(read('dashboard_local.sql'))
  const query="select public.dashboard_v1(array(select generate_series('2026-12-24'::timestamptz,'2026-12-31','1 day'))) as d"
  await db.exec('set role anon')
  await assert.rejects(db.query(query), {code:'42501'})
  await db.exec("set role authenticated")
  await assert.rejects(db.query(query), {code:'42501'})
  await db.exec(`set test.uid='${alice}'`)
  await assert.rejects(db.query("select public.dashboard_v1('{}')"), {code:'22023'})
  const a=(await db.query(query)).rows[0].d
  assert.deepEqual(a.weekly,[1050,1,0,0,1,0,1])
  assert.equal(a.summaries.length,10)
  assert.equal(a.completedCount,1)
  assert.equal(a.completed[0].total,1)
  assert.equal(a.completed[0].score,0)
  assert.doesNotMatch(JSON.stringify(a),/Bob|private|secret/)
  await db.exec(`set test.uid='${bob}'`)
  const b=(await db.query(query)).rows[0].d
  assert.equal(b.profile.full_name,'Bob')
  assert.deepEqual(b.weekly,[0,1,0,0,0,0,0])
  assert.equal(b.summaries.length,0)
  console.log('PASS: repeat install, anonymous access denial, missing identity, invalid bounds, account isolation, weekly counts, payload limits')
} finally { await db.close() }
