# Phase 4.1: AI speed optimization — staging candidate

Baseline: production log sample 25,131 ms (one request; not an average).
This branch introduces a new **fast-chat** Edge Function. It does not replace
the production gemini-ai or video-learning functions or apply any SQL.
The flag is off by default and both the browser and server reject the known
production Supabase project. No production rollout until the gates below pass.

## Architecture

- General chat: Gemini 3.5 Flash-Lite SSE, bounded conversation history,
  concise answers (1,800 output tokens), real incremental text, explicit
  STOP validation, client cancellation, 65-second server/75-second client
  deadline. Cancellation does not guarantee that upstream billing stops.
- Indexed PDF: existing 768-dimensional Gemini Embedding 2 hybrid retrieval,
  owner/document-scoped RPC, parallel keyword/vector path, five passages,
  existing citation validator. Emits progress immediately but **only displays
  the final verified answer**, never raw partial claim JSON. No second embedding
  or retry was added; the existing citation repair attempt remains.
- Unindexed PDF: only the existing explicitly labelled legacy full-PDF
  fallback after ownership checks; errors never trigger that fallback.
- Per-request telemetry: safe mode, total time, first text, auth, document,
  embedding, vector, keyword, generation and citation lookup stage durations
  (parallel timings overlap). Client displays end-to-end time and first text;
  server timings exclude network transit and chat history writes.
- No API keys in the browser. No raw prompts, answers, user IDs or vectors in
  new telemetry. No new package dependencies. Partial or invalid replies
  cannot be persisted as completed conversations.

## Test in the existing local preview worktree (Mac)

Use the worktree used in Phase 2, not the original project with uncommitted
changes. Start Docker Desktop and check that the worktree is not linked to
a hosted project. Stop existing frontend and function-serving commands first
(Ctrl+C in their terminals). Do not reset the database.

```sh
cd "$HOME/eduprompt-phase2-preview"
git status --short
git fetch origin
git switch --detach origin/feature/phase4-ai-speed
npm ci
supabase start
```

Existing local test accounts, PDFs, embeddings, database config and generated
local environment files are reused. If they do not exist, follow
`rag/LOCAL_PREVIEW.md` (do not rerun setup on an existing stack). Verify
`supabase/.env.local` already points to local RAG and has a Gemini key, without
printing its contents. Append the flag **once**, if absent:

```sh
grep -q '^FAST_CHAT_ENABLED=' supabase/.env.local || printf '\nFAST_CHAT_ENABLED=true\n' >> supabase/.env.local
supabase functions serve --env-file supabase/.env.local
```

If the flag already exists with false, edit that line to true in VS Code.
Leave this terminal running. Another terminal:

```sh
cd "$HOME/eduprompt-phase2-preview"
VITE_ENABLE_FAST_CHAT=true node rag/local_frontend.mjs
```

Use your local test account from the existing ignored
`.env.local-preview-credentials` file; do not paste it into chat. Open the
Vite URL. Select no document, ask "Explain stacks in simple words" and
confirm text appears progressively. Click Stop mid-generation, confirm that
partial output is discarded and the question is available to retry. Select
the indexed DSA PDF; ask about stacks, then a follow-up and a page question,
then an unrelated question. Check the source panel and saved conversations.
Fast chat only activates if both local RAG preview and the new flag are true.

## Compare actual latencies

With the local function serving and the DSA pilot still seeded:

```sh
node rag/benchmark_fast_chat.mjs --run 1
```

One trial invokes up to four Gemini paths, plus any existing citation repair
attempt. A larger sample (up to 5 trials per mode) costs more quota. The
script runs sequentially, stops on quota errors, reports no private content,
and includes client elapsed/first-text measurements and safe server timings.
It compares original general chat, streaming general chat, original full PDF
and indexed PDF. One request per mode is a smoke test, not an accuracy or
statistically sound p95 benchmark. Real cold/warm benchmark, citation accuracy
and quota/cost evaluation still required.

## Release gates

- Existing and new Node regression tests and TypeScript/Vite build pass.
- Real local Gemini general streaming, indexed PDF/citations, refusal, memory,
  unindexed fallback, cancellation, and sign-out/history checks.
- Verify cross-account access on the actual local Edge Runtime. Validate
  RAG citation correctness with curated educational questions, record
  meaningful speed baseline (same prompts, temperature and output constraints
  where possible; note that concise mode changes response length).
- Verify provider and gateway can deliver streaming through a separate hosted
  staging/preview deployment. No production feature flag can be enabled on
  this branch as currently designed.
- Prepare production-safe document indexing workflow, explicit rate/quota
  protections, reviewer-approved RLS/RPC migration and rollout flag on a
  subsequent change. Do not simply remove the staging guard or merge with
  enabled flags. Existing legacy chat remains usable without the new endpoint.

Rollback for local testing: stop Vite and restart
`node rag/local_frontend.mjs` without the fast flag (old RAG preview stays
available); do not deploy/alter production.
