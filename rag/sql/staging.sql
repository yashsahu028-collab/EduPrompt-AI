-- MANUAL STAGING-ONLY CANDIDATE. Do not run against the production project.
-- Requires existing public.documents, public.document_chunks and extensions.vector.
-- Check the current schema and permissions on the separate staging project first.
begin;

alter table public.document_chunks
  add column if not exists embedding_model text;

-- A single transaction per document; failure preserves the previous complete index.
-- Keep service credentials in the trusted worker; never invoke from the frontend.
create or replace function public.rag_replace_chunks_v1(
  p_document_id uuid,
  p_owner_id uuid,
  p_storage_path text,
  p_chunks jsonb
) returns integer
language plpgsql security invoker
set search_path = ''
as $$
declare
  n integer;
  inserted integer;
begin
  if p_chunks is null or jsonb_typeof(p_chunks) <> 'array' then
    raise exception 'Expected a chunk array';
  end if;
  n := jsonb_array_length(p_chunks);
  if n < 1 or n > 300 then
    raise exception 'Unexpected chunk count';
  end if;

  -- Serialize indexing calls for this document; verify ownership and source path.
  perform 1 from public.documents d
    where d.id = p_document_id and d.user_id = p_owner_id
      and d.storage_path = p_storage_path and d.mime_type = 'application/pdf'
    for update;
  if not found then
    raise exception 'Document not found for owner and path';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_chunks) with ordinality as c(item, ord)
    where jsonb_typeof(item->'content') is distinct from 'string'
      or char_length(btrim(item->>'content')) not between 1 and 2000
      or jsonb_typeof(item->'page_number') is distinct from 'number'
      or (item->>'page_number')::integer not between 1 and 150
      or jsonb_typeof(item->'chunk_index') is distinct from 'number'
      or (item->>'chunk_index')::integer <> ord - 1
      or jsonb_typeof(item->'embedding') is distinct from 'array'
  ) then
    raise exception 'Invalid chunk metadata';
  end if;

  delete from public.document_chunks
    where document_id = p_document_id and user_id = p_owner_id;

  insert into public.document_chunks
    (document_id, user_id, page_number, chunk_index, content, embedding, embedding_model)
  select p_document_id, p_owner_id,
    (item->>'page_number')::integer, (item->>'chunk_index')::integer,
    item->>'content', (item->'embedding')::text::extensions.vector(768),
    'gemini-embedding-2'
  from jsonb_array_elements(p_chunks) as c(item);
  get diagnostics inserted = row_count;
  if inserted <> n then
    raise exception 'Incomplete chunk insert';
  end if;
  -- Reject zero or unnormalized vectors in staging (worker normalizes each one).
  if exists (
    select 1 from public.document_chunks c
    where c.document_id = p_document_id and c.user_id = p_owner_id
      and (c.embedding is null or abs(extensions.vector_norm(c.embedding) - 1) > 0.001)
  ) then
    raise exception 'Invalid vector norm';
  end if;
  return inserted;
end;
$$;

create or replace function public.rag_match_chunks_v1(
  p_document_id uuid,
  p_owner_id uuid,
  p_query extensions.vector,
  p_limit integer default 5
) returns table(chunk_index integer, page_number integer, similarity double precision)
language sql stable security invoker
set search_path = ''
as $$
  select c.chunk_index, c.page_number,
    1 - (c.embedding operator(extensions.<=>) p_query) as similarity
  from public.document_chunks c
  join public.documents d on d.id = c.document_id and d.user_id = c.user_id
  where c.document_id = p_document_id and c.user_id = p_owner_id
    and c.embedding_model = 'gemini-embedding-2'
    and c.embedding is not null
    and extensions.vector_dims(p_query) = 768
    and extensions.vector_norm(p_query) > 0
  order by c.embedding operator(extensions.<=>) p_query, c.chunk_index
  limit least(greatest(coalesce(p_limit, 5), 1), 20);
$$;

-- Revoke the default PUBLIC execute privilege, even on repeated applications.
revoke all on function public.rag_replace_chunks_v1(uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.rag_match_chunks_v1(uuid, uuid, extensions.vector, integer) from public, anon, authenticated;
grant execute on function public.rag_replace_chunks_v1(uuid, uuid, text, jsonb) to service_role;
grant execute on function public.rag_match_chunks_v1(uuid, uuid, extensions.vector, integer) to service_role;

commit;
