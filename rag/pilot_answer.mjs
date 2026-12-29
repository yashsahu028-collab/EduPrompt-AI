// Operator-only local retrieval/generation smoke test. Never uploads data to Supabase.
import { readFile, stat } from 'node:fs/promises';
import { EMBEDDING_MODEL, TOP_K, normalizeVector, validateSources,
  generationRequest, groundedAnswer } from '../supabase/functions/rag-chat/core.mjs';
import { geminiProvider } from '../supabase/functions/rag-chat/http.mjs';

async function main() {
  const args=process.argv.slice(2);
  const file=args[0];
  if (!file || args.slice(1).some(a=>a!=='--dry-run')) throw new Error('Usage: node rag/pilot_answer.mjs <private-pilot.json> [--dry-run]');
  const dry=args.includes('--dry-run');
  if ((await stat(file)).size > 10_000_000) throw new Error('Pilot export exceeds size limit.');
  const data=JSON.parse(await readFile(file,'utf8'));
  if(data.format_version!==1 || data.model!==EMBEDDING_MODEL || typeof data.run_id!=='string' ||
     !/^[a-f0-9-]{36}$/.test(data.run_id) || !Number.isInteger(data.page_count) || data.page_count<1 || data.page_count>150 ||
     typeof data.question!=='string' || !data.question.trim() || data.question.length>2000 ||
     !Array.isArray(data.chunks) || data.chunk_count!==data.chunks.length || data.chunks.length<1 || data.chunks.length>300)
    throw new Error('Unexpected pilot format.');
  const q=normalizeVector(data.query_embedding);
  const rows=data.chunks.map((c,i)=>{
    if(c.chunk_index!==i || !Number.isInteger(c.page_number) || c.page_number>data.page_count) throw new Error('Invalid chunk order or page.');
    const v=normalizeVector(c.embedding);
    const similarity=v.reduce((sum,n,j)=>sum+n*q[j],0);
    return {document_id:data.run_id,chunk_index:i,page_number:c.page_number,content:c.content,similarity};
  });
  const sources=validateSources(rows.sort((a,b)=>b.similarity-a.similarity||a.chunk_index-b.chunk_index).slice(0,TOP_K),data.run_id);
  const report={model:data.model,dimensions:q.length,pages:data.page_count,chunks:rows.length,
    retrieved:sources.map(s=>({page:s.page,chunkIndex:s.chunkIndex,similarity:s.similarity}))};
  if(dry){console.log(JSON.stringify({...report,generation:'not run (dry-run)'},null,2));return;}
  if(!process.env.GEMINI_API_KEY) throw new Error('Set GEMINI_API_KEY securely in this terminal, or use --dry-run.');
  const result=await geminiProvider(process.env.GEMINI_API_KEY).generate(generationRequest(data.question,[],sources));
  const reply=groundedAnswer(result,sources,{id:data.run_id,fileName:'Pilot PDF'});
  // Report only answer and page numbers; keep raw PDF chunks, excerpts, vectors and secrets private.
  console.log(JSON.stringify({...report,status:reply.status,answer:reply.answer,citedPages:[...new Set(reply.citations.map(c=>c.page))]},null,2));
  if(reply.status!=='answered')process.exitCode=2;
}
main().catch(err=>{console.error(err?.name==='SyntaxError'?'Invalid pilot JSON.':err?.message||'Pilot failed.');process.exitCode=1;});
