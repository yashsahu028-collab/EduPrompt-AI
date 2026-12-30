# Phase 4.2 dashboard preview

The opt-in path replaces 12 dashboard statistics requests with one authenticated
snapshot. The document provider still loads separately. Recent lists retain
their ten-row limit and the existing activity count and streak semantics.
Weekly counts cover all records in seven local calendar days. The latest five
scored quizzes return totals without question bodies. No change to chat,
embeddings, RLS policies or storage. Index creation can block writes, so this
script is for the isolated local preview only.

## Test on the existing local preview

With Docker, local Supabase and the existing preview accounts ready, stop
only the Vite process. From the preview checkout run

    bash rag/local_dashboard.sh
    VITE_ENABLE_DASHBOARD_RPC=true node rag/local_frontend.mjs

Open Dashboard and check Network for dashboard_v1. Confirm a successful
response and no fallback statistics requests. Compare counts and quiz
percentages before and after switching test users. Restart without the flag
to use legacy reads. The SQL objects remain in the local database.
Measure repeated warm and cold loads before making latency claims.

## Automated checks

Use Node 24, npm ci, npm run build and node --test rag/tests/*.test.mjs.
Run the disposable PostgreSQL test from the repo root without altering the
application dependencies.

    tmp=$(mktemp -d)
    npm install --prefix "$tmp" @electric-sql/pglite@0.6.4
    cp rag/test_dashboard_db.mjs "$tmp/"
    cp -R rag/sql "$tmp/"
    node "$tmp/test_dashboard_db.mjs"

The test substitutes an array for the unused vector column and simulates
Auth identity. Hosted PostgREST and actual JWT handling require staging QA.
