# Production Video Learning beta (all verified accounts)

Production uses the existing EduPrompt AI Supabase project and Render frontend. Every verified nonanonymous account is automatically enrolled in Video Learning. The original Gemini function, student tables, and contents are unchanged. Advanced PDF RAG stays local-only; production chat uses its original implementation.

## Deployment

Apply the reviewed additive SQL in `rag/sql/production_video_beta.sql` once on the intended project. After the restricted owner beta is validated, apply `rag/sql/video_learning_verified_accounts_rollout.sql` to backfill existing verified accounts and automatically enroll future verified accounts. Both migrations have been applied to EduPrompt AI production. Explicit disabled membership is preserved. The private trigger cannot be called by browser roles; failure logs a warning and retries on a subsequent signup/confirmation/sign-in update rather than blocking Auth.

Deploy only `video-learning` with JWT verification enabled, bundling relative dependencies. It uses server-only Gemini configuration and the platform-provided service credential. No local preview flags in Render.

Beta limits: 20 admitted requests per user per UTC day (one request can use multiple Gemini calls), one in-flight lease per member, 10-second cooldown, 90-second lease expiry, 12 chapters per lecture-note search. Upload clips remain limited to 3 MB/60 seconds; YouTube windows to 120 seconds. Saved chapters are private and owner-scoped. Timestamps are AI estimates. Shared Gemini service quotas can still limit overall availability.

To revoke for a particular account: set membership enabled=false; refresh frontend to hide navigation. Emergency server kill switch: VIDEO_BETA_DISABLED=true. Do not drop tables for rollback. Preserve the previous Render deployment.

Verification: user confirmed owner beta works in production; production migration checks actual enrollment function with temporary probe rows; verify counts for verified and unverified accounts, and check trigger and execute privileges. Continue to monitor shared Gemini quota and validate actual new signup and multi-account flows. Automated frontend/backend tests remain in rag/tests.
