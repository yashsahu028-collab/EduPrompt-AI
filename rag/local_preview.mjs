// Local-only integration fixture. It cannot connect to a hosted Supabase URL.
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID, randomBytes } from 'node:crypto';
import { readFile, writeFile, stat, access } from 'node:fs/promises';
import { basename } from 'node:path';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { normalizeVector, EMBEDDING_MODEL } from '../supabase/functions/rag-chat/core.mjs';

const URL = 'http://127.0.0.1:54321';
const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const client = key => createClient(URL, key, opts);
function checked(result, label) {
  if (result.error) throw new Error(label + ' failed: ' + result.error.message);
  return result.data;
}
function parseEnv(text) {
  const result = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.trim().match(/^([A-Z_]+)=(?:"([^"]*)"|'([^']*)'|([^\s]+))$/);
    if (m) result[m[1]] = m[2] ?? m[3] ?? m[4];
  }
  return result;
}
async function main() {
  const [pdfPath, pilotPath, extra] = process.argv.slice(2);
  if (!pdfPath || !pilotPath || (extra && extra !== '--generate')) {
    throw new Error('Usage: node rag/local_preview.mjs <PDF> <pilot.json> [--generate]');
  }
  // Never accept arbitrary endpoints or a hosted credential as input.
  try { await access('supabase/.temp/project-ref'); throw new Error('Refusing a hosted-project-linked directory.'); }
  catch (err) { if (err.code !== 'ENOENT') throw err; }
  if (process.env.SUPABASE_PROJECT_ID) throw new Error('Unset SUPABASE_PROJECT_ID before running locally.');
  const status = parseEnv(execFileSync('supabase',['status','-o','env'], {encoding:'utf8',stdio:['ignore','pipe','ignore']}));
  if (status.API_URL !== URL && status.API_URL !== 'http://localhost:54321') throw new Error('Supabase status did not confirm the default local API.');
  const anon = status.ANON_KEY ?? status.PUBLISHABLE_KEY, service = status.SERVICE_ROLE_KEY ?? status.SECRET_KEY;
  if (!anon || !service) throw new Error('Local status did not provide API keys.');
  const env = 'VITE_SUPABASE_URL='+URL+'\nVITE_SUPABASE_PUBLISHABLE_KEY='+anon+
    '\nVITE_ENABLE_RAG_CHAT=true\nVITE_RAG_STAGE_PROJECT_REF=local-eduprompt\n';
  if ((await stat(pdfPath)).size > 15*1024*1024 || (await stat(pilotPath)).size > 10_000_000) throw new Error('Pilot files exceed size limits.');
  const pdf = await readFile(pdfPath), p=JSON.parse(await readFile(pilotPath,'utf8'));
  assert.ok(pdf.subarray(0,5).toString()==='%PDF-', 'Input must be a PDF.');
  assert.equal(createHash('sha256').update(pdf).digest('hex'),p.source_sha256,'The PDF does not match the prior embedding export.');
  assert.equal(p.format_version,1); assert.equal(p.model,EMBEDDING_MODEL);
  assert.ok(Number.isInteger(p.page_count) && p.page_count>=1 && p.page_count<=150);
  assert.ok(Array.isArray(p.chunks) && p.chunks.length===p.chunk_count && p.chunk_count>=1 && p.chunk_count<=300);
  assert.ok(typeof p.question==='string' && p.question.trim().length>0 && p.question.length<=2000);
  for(const [i,c] of p.chunks.entries()){
    assert.equal(c.chunk_index,i); assert.ok(Number.isInteger(c.page_number)&&c.page_number>=1&&c.page_number<=p.page_count);
    assert.ok(typeof c.content==='string' && c.content.trim().length>=1 && c.content.length<=2000);
    normalizeVector(c.embedding); assert.ok(Math.abs(Math.hypot(...c.embedding)-1)<0.001);
  }
  const q=JSON.stringify(normalizeVector(p.query_embedding));
  try { await writeFile('.env.local',env,{flag:'wx',mode:0o600}); }
  catch(err){ if(err.code!=='EEXIST'||(await readFile('.env.local','utf8'))!==env) throw new Error('Existing .env.local is not the exact local preview configuration. Refusing to overwrite.'); }

  const admin=client(service);
  async function makeStudent(label) {
    const email='preview-'+label+'-'+randomUUID().slice(0,12)+'@example.com';
    const password=randomBytes(18).toString('base64url')+'Aa1!';
    const id=checked(await admin.auth.admin.createUser({email,password,email_confirm:true}), 'Create local test user').user.id;
    const auth=client(anon);
    checked(await auth.auth.signInWithPassword({email,password}), 'Sign in local test user');
    return {id,email,password,auth};
  }
  const a=await makeStudent('a'), b=await makeStudent('b');
  // Credentials are for a generated local-only account, not a production student.
  await writeFile('.env.local-preview-credentials','Email: '+a.email+'\nPassword: '+a.password+'\n',{mode:0o600});
  const name=basename(pdfPath), storagePath=a.id+'/'+randomUUID()+'.pdf';
  checked(await a.auth.storage.from('study-documents').upload(storagePath,new Blob([pdf],{type:'application/pdf'})), 'Student A PDF upload');
  const doc=checked(await a.auth.from('documents').insert({user_id:a.id,file_name:name,storage_path:storagePath,page_count:p.page_count,mime_type:'application/pdf',size_bytes:pdf.length,processing_status:'ready'}).select('id').single(),'Create document');
  assert.equal(checked(await admin.rpc('rag_replace_chunks_v1',{p_document_id:doc.id,p_owner_id:a.id,p_storage_path:storagePath,p_chunks:p.chunks}), 'Insert pilot embeddings'),p.chunk_count);
  const own = checked(await a.auth.rpc('rag_chat_document_v2',{p_document_id:doc.id}),'Owner document status');
  assert.equal(own.length,1);assert.equal(own[0].indexed,true);
  const args={p_document_id:doc.id,p_query:q,p_limit:5};
  const matches=checked(await a.auth.rpc('rag_chat_retrieve_v2',args),'Owner vector retrieval');
  assert.ok(matches.length>0&&matches.length<=5);
  assert.ok(matches.every(x=>x.document_id===doc.id));
  assert.equal(checked(await b.auth.from('documents').select('id').eq('id',doc.id),'Cross-user document check').length,0);
  assert.equal(checked(await b.auth.from('document_chunks').select('id').eq('document_id',doc.id),'Cross-user chunk check').length,0);
  assert.equal(checked(await b.auth.rpc('rag_chat_document_v2',{p_document_id:doc.id}),'Cross-user status RPC check').length,0);
  assert.equal(checked(await b.auth.rpc('rag_chat_retrieve_v2',args),'Cross-user retrieval RPC check').length,0);
  assert.ok((await b.auth.storage.from('study-documents').download(storagePath)).error,'Cross-user file read must fail.');
  const deniedWorker=await a.auth.rpc('rag_replace_chunks_v1',{p_document_id:doc.id,p_owner_id:a.id,p_storage_path:storagePath,p_chunks:p.chunks});
  assert.ok(deniedWorker.error, 'Student must not call indexing RPC.');
  assert.equal(checked(await a.auth.from('document_chunks').select('id').eq('document_id',doc.id),'Verify stored index after denied worker').length,p.chunk_count);
  const report={localOnly:true,pages:p.page_count,chunks:p.chunk_count,
    retrievedPages:matches.map(x=>x.page_number),crossUserDocument:'PASS',crossUserChunks:'PASS',crossUserVectorSearch:'PASS',crossUserStorage:'PASS',workerPermission:'PASS',
    credentialsFile:'.env.local-preview-credentials',generation:'not requested'};
  if(extra==='--generate'){
    const reply=checked(await a.auth.functions.invoke('rag-chat',{body:{question:p.question,documentId:doc.id,history:[]}}),'RAG Edge Function');
    assert.equal(reply.mode,'rag');assert.equal(reply.status,'answered');assert.ok(reply.citations?.length>0);
    const denied=await b.auth.functions.invoke('rag-chat',{body:{question:p.question,documentId:doc.id,history:[]}});
    assert.ok(denied.error,'Cross-user Edge call must fail.');
    report.generation='PASS';report.citedPages=[...new Set(reply.citations.map(x=>x.page))];report.crossUserEdge='PASS';
  }
  console.log(JSON.stringify(report,null,2));
}
main().catch(err=>{ console.error('Local smoke test failed:',err?.message||'unknown error');process.exitCode=1;});
