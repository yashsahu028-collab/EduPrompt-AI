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
