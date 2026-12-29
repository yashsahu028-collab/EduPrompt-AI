# Phase 2.1 — isolated local Supabase preview (no new cloud project)

Supabase declined creation of a third free project. Do not pause, delete,
upgrade, link to, or deploy anything to the hosted projects. The local
preview uses a separate stack with test-only accounts, private storage and
the existing branch. It does not require a Supabase account login or new
cloud project. Gemini API calls may count toward your existing Gemini quota.

## One-time setup (Mac)
Install and start an appropriate Docker-compatible runtime (Docker Desktop
or OrbStack), and install the Supabase CLI, e.g. with Homebrew:
```sh
brew install supabase/tap/supabase
docker --version
supabase --version
```
Use the **separate preview worktree** created in Phase 2, not the original
project containing uncommitted work and production configuration:
```sh
cd "$HOME/eduprompt-phase2-preview"
git fetch origin
git switch --detach origin/feature/rag-foundation
npm ci
bash rag/local_setup.sh
```
The helper refuses a linked project, existing local configuration/migrations
or environment files. It initializes a fresh local stack, creates a locally
ignored migration from the three reviewed SQL sources, copies the explicitly
local-only legacy fallback function, and starts the Supabase Docker services.
First startup can take several minutes. Local Studio: http://127.0.0.1:54323.
Do not run `supabase link`, `supabase functions deploy`, or remote DB commands.
Do not expose the local stack to others on the network.
If initialization succeeds but startup fails, resolve the error and use
`supabase start` again from the same preview; do not rerun initialization.
If the local API port is occupied by another local project, stop and resolve
that separately rather than silently using the wrong project.

## Test actual RAG generation
In the preview terminal enter your existing Gemini key securely (zsh):
```sh
read -rs 'GEMINI_API_KEY?Gemini API key: '; echo
umask 077
printf 'GEMINI_API_KEY=%s\nRAG_CHAT_ENABLED=true\nRAG_STAGE_PROJECT_REF=local-eduprompt\n' "$GEMINI_API_KEY" > supabase/.env.local
unset GEMINI_API_KEY
supabase functions serve --env-file supabase/.env.local
```
Leave serving running. This uses the internal local gateway http://kong:8000;
the browser uses http://127.0.0.1:54321. Both guards explicitly reject hosted URLs.
In a second terminal:
```sh
cd "$HOME/eduprompt-phase2-preview"
node rag/local_preview.mjs "$HOME/Downloads/Unit 1 DSA Notes.pdf" "$HOME/Downloads/eduprompt-rag-pilot.json" --generate
node rag/local_frontend.mjs
```
The smoke script reads keys directly from LOCAL CLI status, checks the
original PDF hash against the Phase 1 export, creates two confirmed local-only
test students, uploads the PDF privately as student A, and reuses the 28
existing embeddings. It performs actual RLS/RPC, cross-user storage and
service-only worker checks, and with --generate calls the local Edge Function
to check page citations and access denial through that endpoint. No production
files/data, keys or endpoints are used. It generates the local frontend env
automatically; .env.local-preview-credentials contains the generated test
login for the browser. Keep both files local and do not share them.
If --generate is omitted, only the DB/storage security and retrieval tests
run. Each run creates fresh local-only test data. No Gemini key is required
for the smoke script itself; the Edge Function reads it from its own local env.

Open the Vite URL, sign in with the generated local Student A credentials,
select the PDF in Chat, and ask "What is a data structure?" and a follow-up
"Give an example." Verify citations, saved history and source excerpts. For
other PDFs, the Phase 1 trusted local indexing worker can use
RAG_STAGING_PROJECT_REF=local-eduprompt and the exact local loopback API URL.
Keep a local service key in the operator terminal only, never VITE variables.

## Current verification boundary

The React build, Node guard/citation tests, syntax checks and local PDF/export
hash comparison can be run without Docker. The actual Docker services, SQL,
RLS, local Edge Runtime and browser require the Mac environment; they have
not yet been run there. Do not promote to production until all tests pass.
