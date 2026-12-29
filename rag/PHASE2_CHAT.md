# EduPrompt AI 2.0 — Phase 2: advanced RAG chat (staging only)

This is an opt-in feature-branch preview, not a production release. The existing
`gemini-ai` Edge Function, live Render deployment, student tables and pilot
`rag_dev` schema are not changed. Neither staging SQL file runs automatically.
The feature and worker explicitly reject the live Supabase project reference.

## Architecture

1. The existing PDF upload and chat history stay in place. The trusted staging
   indexing worker extracts page-specific chunks, embeds with Gemini
   `gemini-embedding-2` (768 dimensions), and atomically replaces an index.
2. With an indexed PDF selected, the chat sends the question, document ID and
   at most six recent, document-scoped messages (2,400 characters total) to
   the separate `rag-chat` Edge Function. Unscoped legacy history is excluded;
   switching the selected PDF stops using the previous PDF's conversation.
3. The function validates the student's JWT and uses it with the project's
   anon key for database RPCs. The RPCs use the caller's RLS permissions and
   derive the user ID from `auth.uid()`, not any user ID supplied by a client.
4. Only the query plus up to two earlier user questions is embedded. The scoped
   btree index and exact cosine ranking over a single document return at most
   five compatible chunks (not the entire PDF or the complete embedding table).
   For the current limit of 300 chunks/document, exact per-document ranking
   avoids ANN filtering misses. The existing HNSW index is preserved.
5. Gemini generates structured answer claims with exact source quotes.
   The function checks every quote against retrieved text, derives page numbers
   from database metadata and adds citation markers itself. Unsupported,
   malformed or empty evidence produces a refusal to answer from the sources.
   Citation checking establishes excerpt provenance, not guaranteed entailment
   or factual correctness; human accuracy review is still required.
6. The chat shows page badges and expandable source excerpts, with citations
   saved in the existing JSON messages. The original Gemini route continues
   handling general questions, all other AI tools, and explicitly unindexed
   owned PDFs (marked as full-PDF fallback, without RAG citations). Auth,
   quota, retrieval and provider errors do not silently trigger fallback.

## Test without connecting to production

Run from the repository root on Node 22.6+ (Node 24 recommended):

```sh
node --experimental-strip-types --test rag/tests/chat.test.mjs
npm ci
npm run build
```

Use your private Phase 1 export (do not commit it):

```sh
node rag/pilot_answer.mjs "$HOME/Downloads/eduprompt-rag-pilot.json" --dry-run
# Set GEMINI_API_KEY securely in this terminal, never in VITE_ variables.
node rag/pilot_answer.mjs "$HOME/Downloads/eduprompt-rag-pilot.json"
```

Dry run uses the already-generated query and document embeddings and does not
make network requests. The second command sends only the top five passages,
the question and an instruction to Gemini, not the PDF or raw vectors.
It returns the answer, cited pages and retrieval ranks; it does not connect to
Supabase. It may incur Gemini usage. Use only material you are authorized to
process. The export remains local; never add it to Git.

## Full staging integration (requires a separate non-production project)

Do not use the live project or the operator-only `rag_dev` pilot as a public API.
Create an isolated staging Supabase project and use only test accounts and PDFs.
Recreate the existing app schema, private bucket and ownership policies without
copying real student data. Verify RLS on documents, document_chunks and chat
history, plus authenticated SELECT for each user's own documents/chunks.
Enable pgvector in the extensions schema and match the existing column types.

1. Review and run `rag/sql/staging.sql`, then `rag/sql/chat_staging.sql` in
   that separate project's SQL Editor. Do not run on the original project.
2. In staging, deploy the existing legacy `gemini-ai` function (needed for
   baseline/fallback tests) and a separate `rag-chat` function from this
   branch; retain platform JWT verification. Set server-side secrets only:
   `GEMINI_API_KEY`, `RAG_CHAT_ENABLED=true`, and
   `RAG_STAGE_PROJECT_REF` equal to the staging project ref. Supabase injects
   `SUPABASE_URL` and `SUPABASE_ANON_KEY`.
3. In a fresh local clone or separate worktree, create a private local .env:
   `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` from staging,
   `VITE_ENABLE_RAG_CHAT=true`, and `VITE_RAG_STAGE_PROJECT_REF` from staging.
   Do not change the Render production environment or point it to staging.
4. Create test user A and B, upload a PDF as A. Use the trusted Phase 1
   `stage-index` command with staging-only variables
   `RAG_STAGING_PROJECT_REF`, `RAG_STAGING_SUPABASE_URL`,
   `RAG_STAGING_SERVICE_ROLE_KEY` and `GEMINI_API_KEY`:
   ```sh
   python rag/pipeline.py stage-index --document-id DOCUMENT_UUID --owner-id TEST_OWNER_UUID
   npm run dev
   ```
   No automatic indexing or indexing progress UI is provided in this phase.
   Never expose service-role credentials to a frontend or to Git.
5. Verify initial question and follow-up; open the cited PDF pages manually
   and compare exact statements. Reopen the saved chat and verify citations.
   Switch to another PDF, verify the earlier conversation is not included.
   Ask an unrelated question and verify it abstains. As B, attempt RPC and
   function access to A's doc (no rows/404); test unauthenticated access,
   an unindexed owned PDF fallback, malformed response, timeout and quota.
6. Benchmark representative indexed PDF questions against staging full-PDF mode
   (at least 20 pairs; record median/p95 total latency, retrieval time, maximum
   5 chunks, citation correctness and abstention quality). Speed improvement
   and answer quality have not yet been measured end-to-end.
7. Only after the owner approves these checks should a production release
   plan be prepared. No merge into main, SQL migrations, function deployment
   or Render changes are authorized by this preview.

## Current test record

- Local Vite/TypeScript production build: pass (existing large bundle warning).
- 15 Node automated tests: pass; mocked remote services cover authentication,
  ownership, response validation, bounded retrieval, memory, citations, error
  handling, feature flags and authenticated request construction. These are
  not a substitute for live PostgreSQL RLS and Edge Function tests.
- Private DSA pilot dry-run: 26 pages, 28 chunks, 768 dimensions; top five
  pages 1, 2, 7, 5, 9, consistent with the preceding Phase 1 retrieval.
- Actual Gemini generation, staging RPC/SQL execution, browser and full
  integration/latency tests: pending. No live changes made.

## Phase 2.2 browser-test refinement

A local browser test produced valid page citations and an on-topic follow-up,
but falsely abstained on a comparison whose source is in the PDF. The
updated Edge Function uses the following safeguards:

- The question embedding uses conversational context only for referential
  follow-ups, not every standalone question.
- In parallel with vector search, a bounded keyword lookup uses the caller's
  JWT, document ID, user ID and embedding model, selecting at most 30
  matching chunk records from the existing RLS-protected table.
  Server-generated terms only are allowed in the filter. Matching variants
  such as nonlinear/non-linear are normalized for lexical scoring.
- The merge retains semantic matches and high-coverage keyword evidence,
  deduplicating to at most five chunks supplied to Gemini. No database
  migration or new credentials are required.
- Passage whitespace is normalized for exact-quote verification. A claimed
  answer that fails that verification gets one constrained generation retry;
  explicit insufficient-evidence answers are not retried or silently answered
  from general knowledge. Every final cited quote still passes exact
  validation and page identifiers come from retrieved metadata.
- Response metrics now include keyword candidate count and generation
  attempts. This is not a measured latency improvement; real browser
  regression and timings remain to be verified.

Offline regression against the private 26-page DSA pilot: reusing the earlier
question's vector as a worst-case drift fixture retrieves pages 1, 2, 7, 5, 9
with vector-only search, versus pages 1, 2, 3, 4, 7 with hybrid search. All
pages containing the comparison (2–4) are included; this is not a new live
Gemini embedding or answer test. 21 automated chat tests passed. Re-test in
the existing local preview before deployment; no production changes.

## Phase 2.2 page-location follow-up

Browser retesting confirmed that the comparison and example answers now
include verified citations (pages 2–4), and the unrelated question abstains.
A separate false rejection appeared when the student asked which pages
contained the immediately preceding answer. Explicit referential page
questions now use a deterministic lookup rather than another Gemini call:
the frontend sends only the last answered same-document chunk indices and
excerpts, never a claimed page or file name. The signed-in user's JWT and
document ownership checks scope the lookup to the same PDF and model.
Every saved excerpt must still occur in the current referenced chunk;
page numbers and file names come from server records. Missing/stale
evidence abstains, invalid ownership or unexpected rows fail closed.
A page question naming a new topic continues to use ordinary RAG.
This path uses zero embedding or generation calls, returns at most 12
verified citations and requires no SQL changes. The 27 Node tests and
React build pass; an offline check with the user's existing PDF export
returns page 4, but browser confirmation on the Mac remains pending.
