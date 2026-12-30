# Phase 3.1 — local Video Learning pilot
This adds a separate, local-only route and Edge Function to the existing
feature/rag-foundation branch. It does not alter the original Gemini Edge
Function, production database, student history, PDF indexing, or Render.
No database migration, cloud project or API key change is needed.

Gemini 3.5 Flash-Lite supports multimodal video and structured output.
The pilot uses generateContent with a public YouTube URI or an inline
MP4/WebM file; it requests clips of up to 60 seconds. See:
- https://ai.google.dev/gemini-api/docs/video-understanding
- https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite

Uploaded files are limited to 3 MiB and the browser checks a duration of at
most 60 seconds. The server validates the encoding/type and bounds the
requested clip, but does not independently decode the media or know the
actual duration. The Gemini provider determines whether a clip can be
processed. YouTube URL input is preview functionality and may fail on
certain videos, including videos that are unavailable. Actual timing and
provider quota are not yet benchmarked. Use short educational clips you
are authorized to submit; requests may use your Gemini quota.
No local database records or Storage objects are written; the source
is sent to Gemini and results remain in the browser page until leaving
or reloading it. Provider data handling follows your Gemini account terms.
Timestamps are AI estimates, not verified citations. This preview has no
video RAG indexing, persistence, unrestricted lecture length or follow-up
video chat. Temporary in-memory cooldown is not a production quota system.

## Update your existing isolated Mac preview
Keep Docker running. Stop the Vite and Edge Function serving terminals
with Ctrl+C (do not stop the database).
```sh
cd "$HOME/eduprompt-phase2-preview"
git fetch origin
git switch --detach origin/feature/rag-foundation
# Add the local-only video flag without displaying or replacing your key:
grep -q '^VIDEO_LEARNING_ENABLED=true$' supabase/.env.local || printf '\nVIDEO_LEARNING_ENABLED=true\n' >> supabase/.env.local
supabase functions serve --env-file supabase/.env.local
```
Open a second terminal:
```sh
cd "$HOME/eduprompt-phase2-preview"
node rag/local_frontend.mjs
```
Go to http://127.0.0.1:5173/video-learning while signed in with the **local**
test account. The nav link appears only in the local preview. No new
dependency install, database reset or migration is required for this patch.
If port 5173 is already in use, stop the other dev process.

## Acceptance tests (real local API/browser)
1. Submit a short public educational YouTube URL. Confirm summary, timestamped
   notes and quiz. Check accuracy against the video itself.
2. Submit a 3 MB or smaller MP4/WebM of <=60 seconds that you own. Confirm the
   same outputs; answer an MCQ and check feedback.
3. Try a non-YouTube URL and a file that exceeds limits; confirm rejection.
4. Test missing authentication, and check that the production website does
   not acquire a video menu.
5. Test the same Phase 2 PDF question, example follow-up and page lookup again.

Automated mock-provider/security tests: `node --test rag/tests/video.test.mjs`.
Actual Gemini video calls are not covered by mocked tests. Do not promote
this pilot to production until both video paths, quota/latency, privacy, and
operational limits have been tested.

## Troubleshooting Gemini errors (Phase 3.1.1)
The YouTube form now lets you choose 5, 15, 30 or 60 seconds (15 default).
Pick a window shorter than the video. The provider may still reject a URL,
clip, permission or schema. The app displays a fixed category and HTTP status
(e.g. HTTP 400 [CLIP_RANGE]); raw upstream responses and secrets are not shown.
A successful HTML page is not proof of live video generation. If a request
fails, report the displayed code and whether an authorized short MP4 works.
No change has been made to the model, hosting or source media handling.


## Phase 3.2 — chapter-based lecture preview
The same local-only route now supports YouTube chapter start times (MM:SS or
HH:MM:SS) and analysis windows up to 120 seconds. The validated requested
start + window cannot exceed 7,200 seconds. The uploaded-file path is
unchanged: MP4/WebM, at most 3 MiB and 60 seconds, start at zero.

The request uses Gemini videoMetadata.startOffset/endOffset; clip boundaries
are derived server-side. Gemini is instructed to describe only that window
and provide timestamps relative to its start; the server validates the
relative seconds and converts them to absolute video seconds. The source
URL and requested range are attached by the server, never taken from AI
output. Timestamp links open a validated canonical YouTube URL in a new tab.
These are estimates, not verified citations or guaranteed clip durations.
Gemini might process/bill more media than the requested window depending on
provider behavior; no guaranteed upstream input-token cap is claimed.

The page retains up to 24 generated chapters for a single YouTube source
in memory, reuses a chapter on selection, and replaces a duplicate range
with its latest result. A different successful video starts a new session.
Prepare next chapter updates the form only: every AI call requires the user
to click Generate. There is no automatic batch or background job, and
quiz selections reset when switching chapters. Do not refresh or leave
the page if you need to retain the generated packs. Persistent video study
materials, full-length lecture ingestion, and source-grounded video
questions are still separate planned features.

### Local acceptance test
Use a public, authorized educational video longer than 3 minutes.
1. Choose start 0:00 and chapter length 30 seconds; generate a pack.
2. Wait at least 10 seconds (existing preview cooldown), then Prepare next
   chapter, confirm start 0:30, and click Generate. Two chapters should appear.
3. Click a timestamp from the second chapter. Verify the link opens the
   source video at an estimated absolute time in the requested 0:30–1:00
   window. Select the first chapter again; no AI request should be needed.
4. Select 1:00 and 2 minutes. Verify generation and content against the
   actual video. If it times out or Gemini rejects it, try a shorter window.
5. Verify short video upload separately; the user confirmed YouTube
   generation on 2026-12-30 but has not yet confirmed a real MP4 upload.
6. Repeat PDF chat/citation regression checks.

Automated tests: node --test rag/tests/video.test.mjs
rag/tests/videoChapters.test.mjs rag/tests/chat.test.mjs (one command).
Actual nonzero video offsets and 120-second calls require
live local browser/provider testing. No migrations or deployment needed.


### Phase 3.2.1 — temporary Gemini 503 recovery
A live test generated the first two 30-second chapters (0:00–0:30 and
0:30–1:00). A subsequent 120-second request returned Gemini HTTP 503
(UPSTREAM_TEMPORARY); success for that longer window remains unverified.
The direct REST adapter now retries an explicit 503 at most once, using
a short jittered delay and honoring Retry-After when it fits the original
55-second provider deadline. It does not retry timeouts, quota or client
errors, and does not switch models. The retry can consume additional
Gemini quota. If both attempts fail, try a 30-second chapter using the
new form shortcut; it does not initiate an additional request itself.
Prior successfully generated chapters are retained after a failed call.
No production endpoint, schema, or database changes.


## Phase 3.3 — Ask this chapter
Live verification on 2026-12-30 shows four successful 30-second chapter
packs (0:00–0:30, 0:30–1:00, 1:00–1:30 and 1:30–2:00); a single
120-second request and a real MP4 upload remain unverified.

After generating a YouTube study pack, select its chapter and scroll to
Ask this chapter. The same authenticated local-only Edge Function
accepts action=ask. It sends the original public video URL with the
validated chapter window, a question of at most 500 characters, and up
to three prior answered exchanges as untrusted context only. It does not
answer from the generated summary alone, and does not use chat history
as source evidence. The structured response contains up to four claims
with a paraphrased observation and an estimated relative timestamp.
The server converts relative timestamps to absolute seconds, verifies
bounds, and supplies the canonical source URL itself. An unsupported
answer should abstain. Output shape and timestamps are validated;
factual observations remain Gemini estimates, not verified citations.

Chats are kept per source and exact chapter interval in browser memory,
up to 12 turns per chapter; switching sources/pruning a chapter removes
its corresponding chat. Clear chat removes the selected chapter's
temporary conversation. Refreshing or leaving clears the study session.
One request per question with the existing 10-second cooldown, and the
existing one bounded retry on explicit 503. No automatic requests on
chapter selection. Repeated questions may consume additional Gemini quota.
The feature is for YouTube chapters only; file-based video chat, indexed
video retrieval, permanent notes/chat storage, and full-lecture background
processing are pending. Production and database remain unchanged.

### Live acceptance test
1. Generate a 30-second public educational video chapter.
2. Wait 10 seconds. Ask a question about the actual chapter and inspect
   the answer and timestamp against the video itself.
3. Wait 10 seconds. Ask a contextual follow-up ("Explain it simply").
4. Ask an unrelated question after the cooldown and check that it abstains.
5. Generate another chapter, then return to the first; the chat should be
   unchanged for the first and empty for the new chapter.
6. Test one real short MP4 separately. Do not deploy to production yet.

Automated regression command:
```sh
node --test rag/tests/video.test.mjs rag/tests/videoChapters.test.mjs rag/tests/videoChat.test.mjs rag/tests/chat.test.mjs
```

## Phase 3.4 — saved video chapters (local only)

The dedicated `video_study_chapters_v1` table stores ready YouTube study
packs, up to 12 chapter-specific exchanges and quiz choices per account.
The composite key is owner, video ID, start and duration. Row-level
security and explicit grants restrict all four operations to the owner.
No video bytes, Gemini secrets or production tables are involved.
Saving is explicit; save again after chatting, clearing chat or taking
a quiz. Opening a saved chapter replaces its temporary copy with the last
saved version and makes no Gemini call. The library lists the 100 most
recent saved entries. File-based packs are still temporary. The data
persists across browser refresh/login while the local database persists;
resetting or deleting the local database removes it.

For an existing running local preview, from the isolated worktree:
```sh
bash rag/local_video_storage.sh
node rag/test_video_storage.mjs
```
The helper checks the local preview environment, rejects a hosted link,
and uses the explicit local CLI query flag. It applies only the additive
preview SQL. The SQL runs as a single atomic PostgreSQL DO block because
the CLI uses prepared statements and rejects multiple top-level commands.
The helper then reports the table's RLS and policy count (expected: true
and four); run the integration test below to verify access behavior.
No database reset, remote migration or Edge deployment.
The integration test uses two synthetic local users, exercises owner
save/reload/update/delete, anonymous and cross-user denials, owner
reassignment and metadata validation; it removes its test users.
If the CLI flags are not supported, stop rather than use a remote target.
Restart the local frontend after updating the worktree. Generate a
30-second chapter, ask a question, select a quiz answer, save, refresh,
and open the chapter from Saved video chapters. Check the three pieces
of progress, then sign out/in with the same local test account and repeat.
Existing unsaved session data will not survive a refresh.

## Phase 3.5 — automatic lecture study (local preview)

Phase 3.4 local database security tests passed on the student's Mac
(RLS enabled; four owner policies, all eight integration checks PASS).
The student also confirmed that the save/reopen frontend test works.

The Full lecture tab accepts a public YouTube URL, an explicit start
and end time from the video player, and segments of 30, 60 or 120 seconds.
It plans contiguous, nonoverlapping requested windows with a shorter
last window if necessary. The range is capped at the first two hours,
and a batch is capped at 60 chapters; at 30 seconds that is 30 minutes,
at 60 seconds one hour, and at 120 seconds up to two hours. Longer
segments are not yet live-verified; start with a 30-second segment.
More than 12 chapters requires confirmation because the requests may
consume substantial AI quota. Video duration is not discovered or
verified by the application.

A temporary client-side queue reuses the existing authenticated,
local-only video-learning Edge Function without schema or function
changes. It makes one request at a time, waits 11 seconds after each
request, and validates each pack and exact chapter identity. It records
ready, insufficient-content and failed windows separately. The existing
Edge Function retries one explicit upstream 503 when its time budget
permits; the queue retries a local cooldown rejection once, but does
not automatically retry provider quota, timeouts or other final errors.
It pauses on quota/access/range/configuration failures or two consecutive
failed windows. Resume operates only on waiting windows; Retry failed
chapters operates only on failed windows. A user pause allows the
in-flight request to finish but prevents the next request. Closing the
page stops scheduling new work and does not cancel an in-flight request.

The overview combines ready summaries and chronological, estimated
timestamp notes; it explicitly reports incomplete coverage. The combined
quiz uses ready chapter questions without another model call. Opening a
chapter links it to existing manual chapter chat and quiz features; save
individual chapters through Phase 3.4. The batch and combined quiz
selections themselves are temporary; auto-save, background/persistent
jobs, full uploaded lecture support and cross-video RAG are not included.
Production remains disabled by the existing local-only route/API guards.

### Local acceptance test
1. Update only the isolated preview worktree; no migration is needed.
2. Keep the local Edge Functions running; restart the local frontend.
3. On Video Learning, select Full lecture and enter a public educational
   video you can share, with a known duration of at least two minutes.
   Set 0:00–2:00 and 30 seconds (four requests, plus possible retries).
4. Process and observe per-chapter status, pause during a request,
   then Continue remaining. Check the completed chapter is not repeated.
5. Check the source-linked summary and note sections and combined quiz.
   If a failed chapter occurs, use Retry failed chapters once after
   checking the error. A quota warning is a reason to stop and wait.
6. Open a ready chapter; ask a relevant question, answer the chapter quiz,
   and save it. Refresh to verify saved chapter restoration (the batch
   is expected to clear). Do not attempt a long batch until the short
   multi-chapter preview succeeds.

Automated tests simulate chapter generation, wrong-source rejection,
nonoverlap, cooldown, pause/resume, quota protection, incomplete
coverage and retry without calling Gemini. Live multi-chapter queue
testing on the student's local backend remains required.

## Phase 3.6 — lecture-wide note RAG (local preview)

Phase 3.5's second manual batch succeeded on the student's Mac:
0:00–1:00, two 30-second ready chapters, zero failed windows,
seven notes and three combined quiz questions. The earlier four-window
batch failed and long-lecture reliability remains an acceptance item.

The new **Ask the lecture** panel searches across ready chapter packs in
the current full-lecture batch. Opening a saved/manual YouTube chapter
also exposes the panel for available saved and session chapters belonging
to that same canonical video. Exact duplicate windows prefer the latest
session version. Up to 60 available windows are searchable; other videos,
uploaded clips, failed and missing windows are not included.

This is RAG over AI-generated notes, not a verified transcript or direct
video embedding pipeline. The browser sends the selected source URL,
chapter summaries/notes, and question to the authenticated local
video-learning function (action lecture_ask). The function sends text
only to Gemini, using the existing gemini-embedding-2 768-dimensional
model and the asymmetric retrieval prefixes documented at
https://ai.google.dev/gemini-api/docs/embeddings. A cold search requests
separate chapter vectors plus the query in one batchEmbedContents call,
then normalizes them and retrieves at most five chapters by cosine
similarity with a small lexical overlap boost. The existing
gemini-3.5-flash-lite generation model receives only notes from retrieved
chapters and the question. Its answers must cite an actual note ID and
exact excerpt; the server attaches the existing estimated timestamp
and the browser revalidates source identity, timestamp and excerpt.
This prevents fabricated citation IDs/quotes from being displayed, but
does not guarantee that claims are semantically correct or timestamps
match the video. Insufficient or invalid evidence fails closed.

A bounded, best-effort in-memory index (eight entries, 15-minute TTL)
is scoped to the Auth-verified user and exact source, notes and embedding
model. A cache hit embeds only the new question. Cold starts, restarts,
worker eviction and note changes may require reindexing. No persistent
vector or conversation table is created; lecture questions are independent
and the answer is temporary. The original single-chapter chat and PDF RAG
remain unchanged. Both study and retrieval actions share the existing
local-only access gates and cooldown; no automatic extra retries for the
new action. Embedding batches can still consume quota, especially for
long lectures. No production changes, migrations, API key changes or
new dependencies are required.

### Local acceptance test
- Stop the frontend and Edge serve (Ctrl+C in their own terminals).
- In the detached preview worktree fetch and switch to the feature branch:
  `git fetch origin && git switch --detach origin/feature/rag-foundation`.
- Restart `supabase functions serve --env-file supabase/.env.local` and,
  in another terminal from the same folder, `node rag/local_frontend.mjs`.
  Keep Docker running. No database reset or schema changes.
- Generate 0:00–1:00 with 30-second chapters from the same authorized
  educational video used for the successful Phase 3.5 test. Wait at least
  11 seconds after completion. Ask how AI evolved from chatbots to agents.
  Review the answer and click its timestamp, checking the cited note and
  original video. The panel must search only the two ready chapters.
- Wait at least 11 seconds, ask a second relevant question and observe
  the cache indicator (cache reuse is not guaranteed across workers).
  Then ask an unrelated question in a separate request; it should report
  insufficient evidence rather than claim knowledge from the lecture.
- Save a ready chapter and reopen it from the library. Test the same
  panel with available chapters from that video without regenerating it.
- If Gemini reports quota/access/network errors, stop and report the
  exact safe message; do not repeatedly retry or change production keys.

Automated Node tests use mocked Gemini HTTP responses and Auth, including
dimension/count validation, cold/warm index, user/source isolation,
citation integrity, ranking, auth/production guard, cooldown and browser
validation. Real Gemini batch embedding, Edge runtime and UI acceptance
remain to be verified locally on the student's Mac. No latency benchmark
or broad accuracy claim is made.
