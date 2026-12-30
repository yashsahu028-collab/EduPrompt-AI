import type {SupabaseClient} from '@supabase/supabase-js'

export async function documentPages(client:SupabaseClient, owner:string, signal:AbortSignal) {
  const rows=new Map<string,{id:string;file_name:string;storage_path:string;size_bytes:number;created_at:string}>()
  // Preserve every document for selectors and search. Use an immutable ID
  // cursor rather than offsets so inserts cannot shift the following pages.
  let cursor=''
  for (;;) {
    signal.throwIfAborted()
    let query=client.from('documents').select('id,file_name,storage_path,size_bytes,created_at')
      .eq('user_id',owner).order('id',{ascending:true}).limit(100)
    if(cursor) query=query.gt('id',cursor)
    const {data,error}=await query.abortSignal(signal)
    signal.throwIfAborted()
    if(error) throw new Error(error.message)
    if(!data?.length) break
    for(const row of data) rows.set(row.id,row)
    if(data.length<100) break
    const last=data[data.length-1].id
    if(last===cursor) throw new Error('Document pagination stalled. Please refresh.')
    cursor=last
  }
  return [...rows.values()].sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)||b.id.localeCompare(a.id))
}
