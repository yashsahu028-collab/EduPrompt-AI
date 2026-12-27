# EduPrompt AI 2.0 — RAG foundation pilot

This is an isolated Python operator tool, not a user-facing feature or a new
production backend. It works with the existing React/Vite app and Supabase
`documents` / `document_chunks` schema. No frontend files, Render configuration,
existing `gemini-ai` function or production Supabase data were changed.

## What is implemented

- Local PDF text extraction, 1-based page mapping and globally sequential
  chunk indices. Maximum 15 MiB, 150 pages and 300 chunks in this pilot; about
  1,000 characters per chunk and 150-character overlap, preserving page boundaries.
- `gemini-embedding-2` REST `embedContent`, with `outputDimensionality: 768`.
  Separate request per chunk, the document/query prompt formats recommended by
  Google for question answering, strict finite-number length checks and unit
  normalization. The older embedding model's taskType field is not used.
- Cosine-ranked local retrieval, with page numbers for future source citations.
- Explicitly opt-in staging-only Supabase storage download, document/owner
  validation, atomic replace RPC (one complete index per document), model-labelled
  rows and owner/document/model-scoped vector search. The existing production
  project ref is blocked in the worker.
- HTTP timeouts, limited transient Gemini retries, and no upstream body/credential
  logging. No automatic embedding on upload, no chat integration yet.
- Staging SQL is a manual candidate, deliberately outside auto-applied migrations.
  It assumes the schema observed in the earlier foundation audit; validate it
  on the isolated staging database before applying it.

## Run on your Mac

From your repository folder:

```bash
git fetch origin
git switch feature/rag-foundation
git pull --ff-only
python3 -m venv rag/.venv
source rag/.venv/bin/activate
python -m pip install -r rag/requirements.txt
python -m unittest discover -s rag -p 'test_*.py' -v
python rag/pipeline.py inspect "/path/to/Unit 1 DSA Notes.pdf"
```

Use a valid Gemini API key from Google AI Studio. Do not put it in GitHub,
Vite environment variables, ChatGPT messages or the terminal command history.
With the default macOS zsh shell, enter the key at a hidden prompt:

```zsh
read -rs 'GEMINI_API_KEY?Gemini API key: '; echo
export GEMINI_API_KEY
python rag/pipeline.py probe
```

The probe only sends a synthetic question and returns model, vector length and
norm. Expected dimensions: 768. A 401/403/404/429 is a real provider/API access
or quota failure, not a successful embedding.

After the probe passes, use a PDF that you are permitted to send to Gemini
(the entire extracted text of every chunk is sent to Google):

```bash
python rag/pipeline.py local-search "/path/to/Unit 1 DSA Notes.pdf" \
  --question "What is a data structure?"
unset GEMINI_API_KEY
```

Output is metadata and ranked page/chunk IDs, not the PDF text or raw vectors.
The local search makes one embedding call per chunk plus one for the question.
There is no fallback to a different embedding model and no automatic Gemini
billing setup. Check quota and pricing before testing large PDFs.

## Isolated Supabase integration (NOT live yet)

Use a separate development project or an approved Supabase preview branch.
Do not use the current live project or its credentials. Branches/projects may
incur charges; confirm availability and cost before creating one. The worker
uses a staging-only legacy service_role key and must run as a trusted operator
tool, never via the browser.

1. Confirm staging schema: `public.documents` has uuid `id`, `user_id`,
   `storage_path`, `mime_type`, `file_name`, `size_bytes` and
   `public.document_chunks` has `document_id`, `user_id`, `page_number`,
   `chunk_index`, `content`, `embedding extensions.vector(768)` with a
   unique(document_id, chunk_index) constraint. Confirm pgvector supports
   `vector_dims` and `vector_norm`, owner RLS, service role table permissions,
   and private `study-documents` bucket.
2. Apply `rag/sql/staging.sql` in the SQL editor **of the staging project only**.
   It adds a model tag and creates two service-role-only invoker RPCs. Existing
   legacy RPCs and RLS policies are not changed. Do not run on production.
3. Sign up a test user in staging, upload a permitted PDF through the existing
   workspace configured for staging, and note the document and owner UUID.
4. Export `RAG_STAGING_PROJECT_REF` (20-character staging ref),
   `RAG_STAGING_SUPABASE_URL` (exact https://{staging-ref}.supabase.co),
   `RAG_STAGING_SERVICE_ROLE_KEY` (staging legacy secret, using a hidden input),
   plus `GEMINI_API_KEY` as above. Then:

```bash
python rag/pipeline.py stage-index --document-id DOCUMENT_UUID --owner-id OWNER_UUID
python rag/pipeline.py stage-search --document-id DOCUMENT_UUID --owner-id OWNER_UUID \
  --question "What is a data structure?"
```

5. Verify in the staging SQL editor:

```sql
select embedding_model, count(*) as chunks,
       min(extensions.vector_dims(embedding)) as min_dims,
       max(extensions.vector_dims(embedding)) as max_dims
from public.document_chunks
where document_id = 'DOCUMENT_UUID'::uuid
group by embedding_model;
select has_function_privilege('anon',
  'public.rag_replace_chunks_v1(uuid,uuid,text,jsonb)', 'EXECUTE') as anon_can_write,
  has_function_privilege('authenticated',
  'public.rag_match_chunks_v1(uuid,uuid,extensions.vector,integer)', 'EXECUTE') as client_can_search;
```

Expected: one model group with every vector 768 dimensions and both permissions
false. Repeat indexing: identical chunk count, no duplicate indices. Query with
an unrelated owner: must return no matches. Index with an unrelated owner: must
fail before Gemini calls. Test rollback by sending a malformed embedding to the
staging RPC as the trusted worker and verifying the prior complete index remains.
Run Supabase security/performance advisors before considering a production migration.
Never rely on model similarity alone as proof of answer correctness.

## Test evidence — 2026-12-27

- Local automated tests: 14 passed, independent mocked network responses.
- User's Unit 1 DSA Notes PDF: 26 pages, 26 text-bearing pages, 28 chunks,
  longest chunk 995 characters. No user PDF/text or embeddings committed.
- Google documentation confirms the model and dimensionality; real Gemini API
  probe pending because no API key was available inside this execution environment.
- Supabase project metadata and deployed function metadata were readable, but
  the database connector returned PostgreSQL authentication failures for both
  raw SQL and table inspection. No Supabase staging branches were listed.
  No remote database writes, SQL application or Edge Function deployments
  were attempted.
- Local synthetic vectors verify the pipeline shape and ranking logic, not
  Gemini's actual semantic quality. The SQL candidate and private Storage/Data
  API integration still require real staging verification.

## Next release gate

Real model probe → real PDF retrieval evaluation → staging SQL and ownership
integration tests → authenticated server-side ingestion and retrieval API with
quota/rate limits → add citations and a fallback to the current AI flow → user
acceptance and production rollout. Re-index if the model changes: embedding
spaces are not interchangeable even when dimensions match. No production
migration, auto-deploy or merge is authorized by this pilot.

References:
- https://ai.google.dev/gemini-api/docs/embeddings
- https://supabase.com/docs/guides/deployment/branching/working-with-branches
- https://supabase.com/docs/guides/database/postgres/row-level-security
