-- Isolated operator-only RAG pilot. No public tables or functions are modified.
create schema rag_dev;
revoke all on schema rag_dev from public, anon, authenticated, service_role;

create table rag_dev.embedding_runs (
  run_id uuid primary key,
  model text not null check (model in ('gemini-embedding-2','synthetic-test-v1')),
  source_sha256 text not null check (source_sha256 ~ '^[0-9a-f]{64}$'),
  page_count integer not null check (page_count between 1 and 150),
  chunk_count integer not null check (chunk_count between 1 and 300),
  question text not null check (char_length(question) between 1 and 2000),
  query_embedding extensions.vector(768) not null
    check (abs(extensions.vector_norm(query_embedding) - 1) < 0.001),
  created_at timestamptz not null default now()
);

create table rag_dev.embedding_chunks (
  run_id uuid not null references rag_dev.embedding_runs(run_id) on delete cascade,
  chunk_index integer not null check (chunk_index between 0 and 299),
  page_number integer not null check (page_number between 1 and 150),
  content text not null check (char_length(content) between 1 and 2000),
  embedding extensions.vector(768) not null
    check (abs(extensions.vector_norm(embedding) - 1) < 0.001),
  primary key (run_id, chunk_index)
);

alter table rag_dev.embedding_runs enable row level security;
alter table rag_dev.embedding_chunks enable row level security;
revoke all on table rag_dev.embedding_runs, rag_dev.embedding_chunks from public, anon, authenticated, service_role;
