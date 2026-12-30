// Force the dev server to the verified local API; inherited VITE variables cannot point it at production.
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
const file=Object.fromEntries(readFileSync('.env.local','utf8').trim().split(/\r?\n/).map(line=>{
  const at=line.indexOf('='); return [line.slice(0,at),line.slice(at+1)];
}));
if (file.VITE_SUPABASE_URL!=='http://127.0.0.1:54321' ||
    file.VITE_RAG_STAGE_PROJECT_REF!=='local-eduprompt' ||
    file.VITE_ENABLE_RAG_CHAT!=='true' || !file.VITE_SUPABASE_PUBLISHABLE_KEY)
  throw new Error('Missing verified local preview environment. Run the local smoke test first.');
const env={...process.env,...file,VITE_ENABLE_FAST_CHAT:process.env.VITE_ENABLE_FAST_CHAT==='true'?'true':'false'};
const child=spawn('npm',['run','dev','--','--host','127.0.0.1'],{env,stdio:'inherit'});
child.on('exit',code=>{process.exitCode=code??0;});
child.on('error',()=>{console.error('Could not start npm dev server.');process.exitCode=1;});
