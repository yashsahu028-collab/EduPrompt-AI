#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -f supabase/.temp/project-ref || -n "${SUPABASE_PROJECT_ID:-}" ]]; then
  echo 'Refusing a hosted-project-linked directory.' >&2
  exit 1
fi
if ! grep -qx 'VITE_SUPABASE_URL=http://127.0.0.1:54321' .env.local ||
   ! grep -qx 'VITE_RAG_STAGE_PROJECT_REF=local-eduprompt' .env.local; then
  echo 'Use the verified local preview worktree.' >&2
  exit 1
fi
status="$(supabase status -o env)"
if ! printf '%s\n' "$status" | grep -Eq '^API_URL="?http://(127\.0\.0\.1|localhost):54321"?$'; then
  echo 'Local Supabase API not confirmed. Start Docker and local Supabase.' >&2
  exit 1
fi
help="$(supabase db query --help)"
if [[ "$help" != *--file* ]]; then
  echo 'This CLI does not expose SQL file execution. Stop and check the CLI version.' >&2
  exit 1
fi
supabase db query --local --file rag/sql/video_staging.sql
# Verify the isolated table is visible and RLS was enabled before reporting success.
supabase db query --local "select c.relname as table_name, c.relrowsecurity as rls_enabled, (select count(*) from pg_policies where schemaname = 'public' and tablename = c.relname) as policy_count from pg_class c where c.oid = 'public.video_study_chapters_v1'::regclass"
echo 'Local video chapter table applied. No production changes.'
