# EduPrompt AI

A responsive React + TypeScript frontend starter for an AI-powered study companion.

## Run locally
1. Install Node.js 20+.
2. In this folder run `npm install`.
3. Copy `.env.example` to `.env` and add your Supabase project URL and anon key when ready.
4. Run `npm run dev` and open the local URL printed by Vite.

## What's included
- All requested routes: landing, login, signup, dashboard, documents, chat, summarizer, quiz generator, quiz, study notes, history and settings.
- Responsive dashboard shell, sidebar navigation, mobile navigation, cards, empty/loading/notice states.
- Local-only demo interactions for UI preview (e.g. upload selection, quiz flow, settings toggles).
- Supabase client placeholder in `src/lib/supabase.ts`.

## Important integration notes
This project does **not** pretend that AI or Supabase features are connected. Uploads are local UI previews only; generated content is not fabricated. Connect Supabase Auth, Storage, database tables and server-side/Edge Function Gemini calls before production use. Keep Gemini secrets off the browser.

## Suggested backend contracts
- `documents`: id, user_id, name, size_bytes, storage_path, status, created_at
- `study_sessions`: id, user_id, type, title, source_document_id, created_at
- `chat_threads`: id, user_id, title, created_at
- `chat_messages`: id, thread_id, role, content, created_at
- `generated_content`: id, user_id, document_id, content_type, settings, content, created_at

Use Row Level Security so users can only access their own records.
