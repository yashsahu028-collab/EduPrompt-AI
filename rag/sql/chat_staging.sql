-- STAGING ONLY. Apply after rag/sql/staging.sql in an isolated project.
-- Do not apply to the live EduPrompt AI project; do not expose rag_dev.
-- Uses the signed-in user's RLS and derives ownership from auth.uid().
begin;

create index if not exists document_chunks_rag_scope_idx
  on public.document_chunks(user_id, document_id, embedding_model);

create or replace function public.rag_chat_document_v2(p_document_id uuid)
returns table(document_id uuid, file_name text, mime_type text, indexed boolean)
language sql stable security invoker set search_path = ''
as $$
  select d.id, d.file_name, d.mime_type,
    exists (select 1 from public.document_chunks c
      where c.user_id = (select auth.uid()) and c.document_id = d.id
        and c.embedding_model = 'gemini-embedding-2' and c.embedding is not null)
  from public.documents d
  where d.id = p_document_id and d.user_id = (select auth.uid());
$$;

create or replace function public.rag_chat_retrieve_v2(
  p_document_id uuid, p_query extensions.vector, p_limit integer default 5
)
returns table(document_id uuid, chunk_index integer, page_number integer, content text, similarity double precision)
language plpgsql stable security invoker set search_path = ''
as $$
begin
  if p_query is null or extensions.vector_dims(p_query) <> 768
      or abs(extensions.vector_norm(p_query) - 1) >= 0.001 then
    raise exception 'Invalid query embedding';
  end if;
  -- Materialize the owner/document/model filter before exact cosine ranking.
  -- For the capped per-document index (<=300 chunks), this avoids approximate
  -- HNSW filtering misses while returning only the small retrieval context.
  return query
  with candidates as materialized (
    select c.document_id, c.chunk_index, c.page_number, c.content, c.embedding
    from public.document_chunks c
    join public.documents d on d.id = c.document_id and d.user_id = c.user_id
    where c.document_id = p_document_id and c.user_id = (select auth.uid())
      and c.embedding_model = 'gemini-embedding-2' and c.embedding is not null and d.mime_type = 'application/pdf'
  )
  select c.document_id, c.chunk_index, c.page_number, c.content,
      1-(c.embedding operator(extensions.<=>) p_query)
  from candidates c
  order by c.embedding operator(extensions.<=>) p_query, c.chunk_index
  limit least(greatest(coalesce(p_limit,5),1),5);
end;
$$;

revoke all on function public.rag_chat_document_v2(uuid) from public, anon, authenticated, service_role;
revoke all on function public.rag_chat_retrieve_v2(uuid,extensions.vector,integer) from public, anon, authenticated, service_role;
grant execute on function public.rag_chat_document_v2(uuid) to authenticated;
grant execute on function public.rag_chat_retrieve_v2(uuid,extensions.vector,integer) to authenticated;
commit;
