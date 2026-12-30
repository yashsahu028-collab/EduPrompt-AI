# Restricted production Video Learning beta

Production uses the existing EduPrompt AI Supabase project and Render frontend. Only a verified, explicitly allowlisted user may open Video Learning or call the new Edge Function. Keep the original Gemini function, student tables, and contents unchanged. Advanced PDF RAG stays local-only; production chat uses its original implementation.

Apply the reviewed additive SQL in `rag/sql/production_video_beta.sql` once on the intended project (already applied to EduPrompt AI production). Deploy only `video-learning` with JWT verification enabled, bundling relative dependencies. It uses server-only Gemini configuration and the platform-provided service credential. Keep the membership table empty until checks pass. Grant access only to the verified owner. No local preview flags in Render.

Beta limits: 20 admitted requests per UTC day (one request can use multiple Gemini calls), one in-flight lease per member, 10-second cooldown, 90-second lease expiry, 12 chapters per lecture-note search. Upload clips remain limited to 3 MB/60 seconds; YouTube windows to 120 seconds. Saved chapters are private and owner-scoped. Timestamps are AI estimates.

To revoke: set membership enabled=false; refresh frontend to hide navigation. Emergency kill switch: VIDEO_BETA_DISABLED=true. Do not drop tables for rollback. Preserve the previous Render deployment.

Before merging: run npm run build and node --test rag/tests/*.test.mjs; check production owner membership, authenticated generation/save/restore, nonmember denial and original student flows. Do not open all students until quota/reliability review.
