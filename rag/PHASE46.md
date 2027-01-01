# Background study jobs • local preview

Use Node 24 in the existing unlinked preview with the generated .env.local, local Supabase and the existing Edge Functions running (bash rag/local_cache.sh in its own terminal). Stop the old Vite preview first to free port 5173.

```sh
cd "$HOME/eduprompt-phase2-preview"
node --test rag/tests/jobs.test.mjs
VITE_ENABLE_DASHBOARD_RPC=true VITE_ENABLE_FAST_CHAT=true node rag/jobs_preview.mjs
```

Open http://127.0.0.1:5173 and sign in with the local test account. Use material you may share with Gemini. Each PDF summary or lecture segment uses an AI request and retries can consume additional quota.

1. My Documents → choose an uploaded PDF → Queue PDF summary. Navigate away, return and open the result. Submitting the same ID again should reuse it. Remove the job to generate a fresh summary.
2. Video Learning → Full lecture → enter a public YouTube URL and choose 0:00 to 1:00 with 30-second segments. Use Queue lecture instead of the foreground button. Return after two chapters and open the results for notes and quizzes. Partial results show only processed chapters. Save individual chapters as usual.
3. Check a second local account cannot see the first account's jobs. Remove test results when done.

One local worker handles one request at a time with an 11-second gap, 12 retained jobs per account and 100 overall. Starting the same normalized job reuses the existing record. The worker retries 503 and recognized video cooldown errors at most twice after 15 and 30 seconds. Other failures require manual review. Resume continues at the first unfinished step. An interrupted request may be billed again. Remove during a gap to cancel remaining work.

Keep the preview terminal open. The worker checks the local session before each step. Tokens are held only in worker memory and can remain valid after closing the browser or signing out until expiry. On restart, sign back in and resume paused or interrupted jobs manually. This preview does not provide a hosted queue or distributed workers.

Local results, source identifiers and progress are in plaintext SQLite at ~/.eduprompt-local-jobs/preview.sqlite outside the project. Use a private device. Cleanup runs while the worker is active and on startup for jobs older than 24 hours, excluding active requests. Deleting the original PDF does not erase a local result. Remove it separately. No production migrations or new secrets are needed.
