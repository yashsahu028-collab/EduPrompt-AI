import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {readFileSync,existsSync,mkdirSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {backend,queue} from './jobs.mjs';

const env=Object.fromEntries(readFileSync('.env.local','utf8').split(/\r?\n/).map(line=>{
  const at=line.indexOf('=');return [line.slice(0,at),line.slice(at+1)];
}));
if(existsSync('supabase/.temp/project-ref')||process.env.SUPABASE_PROJECT_ID||
   env.VITE_SUPABASE_URL!=='http://127.0.0.1:54321'||env.VITE_RAG_STAGE_PROJECT_REF!=='local-eduprompt'||
   env.VITE_ENABLE_RAG_CHAT!=='true'||!env.VITE_SUPABASE_PUBLISHABLE_KEY)
  throw new Error('Use the unlinked local EduPrompt preview.');
for(const key of ['VITE_SUPABASE_URL','VITE_SUPABASE_PUBLISHABLE_KEY','VITE_ENABLE_RAG_CHAT','VITE_RAG_STAGE_PROJECT_REF'])
  process.env[key]=env[key];
process.env.VITE_ENABLE_LOCAL_JOBS='true';
const host='127.0.0.1:5173';
let worker;
const jobs={name:'local-jobs',configureServer(server){
  server.middlewares.use('/__study_jobs',async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Type','application/json');
    const reject=status=>{res.statusCode=status;res.end('{}')};
    if(req.method!=='POST'||req.headers.host!==host||req.headers.origin!=='http://'+host||
       req.headers['content-type']!=='application/json')return reject(403);
    if(!worker)return reject(503);
    try{
      let raw='';
      for await(const chunk of req){raw+=chunk;if(raw.length>4096)return reject(413)}
      const result=await worker.request(req.headers.authorization,JSON.parse(raw));
      res.end(JSON.stringify(result));
    }catch(e){reject([400,401,403,404,409,429].includes(e?.status)?e.status:503)}
  });
}};
const server=await createServer({configFile:false,plugins:[jobs,react()],
  server:{host:'127.0.0.1',port:5173,strictPort:true,cors:false}});
await server.listen();
const dir=join(homedir(),'.eduprompt-local-jobs');
mkdirSync(dir,{recursive:true,mode:0o700});
worker=queue(join(dir,'preview.sqlite'),backend(env.VITE_SUPABASE_PUBLISHABLE_KEY));
setInterval(()=>worker.tick().catch(()=>console.error('Job worker error. Check local storage.')),1000);
setInterval(()=>worker.clean(),60000);
server.printUrls();
