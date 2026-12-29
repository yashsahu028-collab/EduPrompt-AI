#!/usr/bin/env bash
# Initialize a new LOCAL Supabase stack, never link any hosted project.
set -euo pipefail
cd "$(dirname "$0")/.."
command -v supabase >/dev/null || { echo "Install the Supabase CLI first."; exit 1; }
command -v docker >/dev/null && docker info >/dev/null 2>&1 || { echo "Start Docker Desktop or a compatible runtime first."; exit 1; }
if [[ -f supabase/.temp/project-ref || -n "${SUPABASE_PROJECT_ID:-}" ]]; then
  echo "Refusing to run from a hosted-project-linked directory. Use the separate preview worktree."
  exit 1
fi
if [[ -f supabase/config.toml || -f supabase/config.jsonc || -f supabase/config.json ]]; then
  echo "A Supabase configuration already exists; this helper is for a fresh local stack. See rag/LOCAL_PREVIEW.md."
  exit 1
fi
if [[ -d supabase/migrations ]] && [[ -n "$(find supabase/migrations -type f -print -quit)" ]]; then
  echo "Existing migration files found. Refusing to change them."
  exit 1
fi
# Avoid accidental overrides inherited from the original project.
if find . supabase -maxdepth 1 -type f -name ".env*" ! -name ".env.example" -print | grep -q .; then
  echo "Existing environment file found. Use a clean preview worktree first."
  exit 1
fi
supabase init
# Keep the generated migration local; all three reviewed source SQL files are tracked.
cat rag/sql/local_bootstrap.sql rag/sql/staging.sql rag/sql/chat_staging.sql | supabase migration new local_rag_preview
mkdir -p supabase/functions/gemini-ai
cp rag/local-functions/gemini-ai/index.ts supabase/functions/gemini-ai/index.ts
supabase start
