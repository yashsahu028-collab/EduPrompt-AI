# Phase 4.3 local chat cache

Start Docker Desktop and the existing isolated Supabase preview. Stop the old
functions serve and frontend processes only. Preserve the database and use
the existing unlinked eduprompt-phase2-preview checkout with the Phase 4.1
DSA pilot, local accounts and Phase 4.2 dashboard already installed.

1. Run `bash rag/local_cache.sh` in the preview root. It expects the default
   supabase_network_eduprompt-phase2-preview Docker network and local Kong
   container. It starts a password-protected disposable Redis container
   with no host ports, creates a temporary server environment and serves
   functions. First use needs Docker image and npm registry access.
2. In a separate terminal in the same directory, run
   `VITE_ENABLE_DASHBOARD_RPC=true VITE_ENABLE_FAST_CHAT=true node rag/local_frontend.mjs`.
3. In a third terminal, run `node rag/benchmark_fast_chat.mjs --check` first. This authenticates and pings Redis without Gemini. Once READY, run `node rag/benchmark_fast_chat.mjs --cache`.
   Six sequential requests with 11-second gaps can consume Gemini quota,
   including evidence repair and at most one extra 502/503 retry per request.
   No provider keys, chat text or identifiers should appear in benchmark output.
   Expect backend redis and answer hit on general-repeat and pdf-repeat,
   plus embedding hit on pdf-repeat. The comparison checks PDF pages 2 and 3,
   definition page 1, and gravity must return insufficient context. These
   are smoke checks for this exact PDF, not a factual accuracy percentage.
   Compare first and repeat elapsedMs separately. Restart the helper to
   clear cache before a cold run. Avoid mixing hits with cold latency samples.
4. Check new chats, different accounts, follow-ups, changed or removed PDFs,
   Stop during generation, and dashboard network requests on refresh.
   Ctrl+C in the helper terminal stops the ephemeral container. Restart
   the original functions command with supabase/.env.local and Vite without
   flags for rollback. No migration, hosted Redis or production rollout.

## Behavior and limits

Every Fast Chat request authenticates before cache access. Keys hash user,
document, model and exact inputs. General responses require a completed stream.
PDF requests recheck access, rerun retrieval, key on fresh source text and
revalidate cached claims. History changes intentionally miss. Answer TTL is
300 seconds, embedding TTL 900 seconds. Redis values include sensitive text
or vectors in memory. Use synthetic test accounts and local test documents.
No cache for legacy, video or file uploads. No automatic retry after deltas,
on rate limits or on database failures.

Limits are 12 attempts per authenticated user per 60 seconds and a 70-second
duplicate lease (409 on overlap). Redis failure degrades to bounded per-worker
memory, so limits and duplicate protection are best effort during an outage.
This preview does not protect production endpoints. Stage timings overlap.
Auth includes the rate and lease checks. The frontend shares concurrent
dashboard reads by owner and date and uses AuthProvider for the menu identity.

## Regression

Run npm run build and node --test rag/tests/*.test.mjs with Node 24.
For an isolated integration test, start a disposable Redis on loopback
port 16439. Copy rag/test_cache_redis.mjs and supabase/functions to a
temporary directory preserving their paths, install @redis/client@5.8.2
there and run node rag/test_cache_redis.mjs from that directory.
