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
# VS Code on macOS may start with a different PATH than Terminal.
if [[ "$(uname -s)" == Darwin ]] && ! command -v docker >/dev/null && [[ -x /Applications/Docker.app/Contents/Resources/bin/docker ]]; then
  export PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH"
fi
if ! docker info >/dev/null 2>&1; then
  echo 'Docker is unavailable. Start Docker Desktop and wait for the engine to be ready.' >&2
  exit 1
fi
status="$(supabase status -o env)"
if ! printf '%s\n' "$status" | grep -Eq '^API_URL="?http://(127\.0\.0\.1|localhost):54321"?$'; then
  echo 'Local Supabase API not confirmed. Start Docker and local Supabase.' >&2
  exit 1
fi
# Only the existing local preview. No exposed ports, volumes or permanent secrets.
if ! grep -qx 'RAG_STAGE_PROJECT_REF=local-eduprompt' supabase/.env.local ||
   ! grep -qx 'RAG_CHAT_ENABLED=true' supabase/.env.local; then
  echo 'Check RAG_STAGE_PROJECT_REF and RAG_CHAT_ENABLED in supabase/.env.local.' >&2
  exit 1
fi
if docker inspect edu43-redis >/dev/null 2>&1; then
  echo 'edu43-redis already exists. Check the other serving terminal before starting a second instance.' >&2
  exit 1
fi
network=$(docker inspect -f '{{range $key, $value := .NetworkSettings.Networks}}{{$key}}{{end}}' supabase_kong_eduprompt-phase2-preview)
[[ "$network" == supabase_network_eduprompt-phase2-preview ]] || { echo 'Expected the isolated preview network.' >&2; exit 1; }
umask 077
envfile=$(mktemp)
cid=''
cleanup() {
  rm -f "$envfile"
  if [[ -n "$cid" ]]; then docker stop "$cid" >/dev/null || true; fi
}
trap cleanup EXIT
export EDU_REDIS_PASSWORD=$(openssl rand -hex 32)
[[ ${#EDU_REDIS_PASSWORD} == 64 ]]
grep -vE '^(FAST_CHAT_ENABLED|EDU_REDIS_PASSWORD)=' supabase/.env.local > "$envfile"
printf '\nFAST_CHAT_ENABLED=true\nEDU_REDIS_PASSWORD=%s\n' "$EDU_REDIS_PASSWORD" >> "$envfile"
cid=$(docker run -d --rm --network "$network" --name edu43-redis -e EDU_REDIS_PASSWORD redis:7-alpine \
  sh -c 'exec redis-server --requirepass "$EDU_REDIS_PASSWORD" --save "" --appendonly no --maxmemory 64mb --maxmemory-policy noeviction')
unset EDU_REDIS_PASSWORD
echo 'Keep this terminal open. After functions start, run node rag/benchmark_fast_chat.mjs --check in another terminal.'
if supabase functions serve --env-file "$envfile"; then exit 0; else
  code=$?
  echo "Local function server stopped (CLI status $code). Stop the benchmark." >&2
  docker inspect -f 'Edge status={{.State.Status}} exit={{.State.ExitCode}} OOMKilled={{.State.OOMKilled}}' supabase_edge_runtime_eduprompt-phase2-preview 2>/dev/null || true
  exit "$code"
fi
