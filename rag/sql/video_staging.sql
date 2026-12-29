-- Local Phase 3.4 preview only. No changes to existing application tables.
-- CLI sends a prepared statement; keep all DDL inside one atomic DO block.
do $video_storage_setup$
begin
  create table if not exists public.video_study_chapters_v1 (
    user_id uuid not null references auth.users(id) on delete cascade,
    video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
    start_seconds integer not null check (start_seconds >= 0 and start_seconds < 7200),
    analysis_seconds integer not null check (analysis_seconds between 1 and 120),
    pack jsonb not null,
    chat jsonb not null default '[]'::jsonb,
    quiz_choices jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    primary key (user_id,video_id,start_seconds,analysis_seconds),
    check (start_seconds + analysis_seconds <= 7200),
    check (coalesce(jsonb_typeof(pack) = 'object'
      and pack->>'status' = 'ready' and pack->>'sourceKind' = 'youtube'
      and pack->>'sourceUrl' = 'https://www.youtube.com/watch?v=' || video_id
      and pack->>'model' = 'gemini-3.5-flash-lite'
      and pack->'startSeconds' = to_jsonb(start_seconds)
      and pack->'analysisSeconds' = to_jsonb(analysis_seconds)
      and jsonb_typeof(pack->'summary') = 'string'
      and jsonb_typeof(pack->'notes') = 'array' and jsonb_typeof(pack->'quiz') = 'array',false)),
    check (octet_length(pack::text) <= 50000),
    check (case when jsonb_typeof(chat) = 'array' then jsonb_array_length(chat) <= 12 else false end),
    check (octet_length(chat::text) <= 100000),
    check (jsonb_typeof(quiz_choices) = 'object' and octet_length(quiz_choices::text) <= 100)
  );
  create index if not exists video_study_chapters_v1_recent on public.video_study_chapters_v1 (user_id,updated_at desc);
  alter table public.video_study_chapters_v1 enable row level security;
  revoke all on public.video_study_chapters_v1 from public, anon, authenticated;
  grant select,insert,update,delete on public.video_study_chapters_v1 to authenticated;
  -- Only replace policies belonging to this dedicated preview table.
  drop policy if exists video_chapter_owner_read on public.video_study_chapters_v1;
  drop policy if exists video_chapter_owner_insert on public.video_study_chapters_v1;
  drop policy if exists video_chapter_owner_update on public.video_study_chapters_v1;
  drop policy if exists video_chapter_owner_delete on public.video_study_chapters_v1;
  create policy video_chapter_owner_read on public.video_study_chapters_v1 for select to authenticated
    using ((select auth.uid()) = user_id);
  create policy video_chapter_owner_insert on public.video_study_chapters_v1 for insert to authenticated
    with check ((select auth.uid()) = user_id);
  create policy video_chapter_owner_update on public.video_study_chapters_v1 for update to authenticated
    using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
  create policy video_chapter_owner_delete on public.video_study_chapters_v1 for delete to authenticated
    using ((select auth.uid()) = user_id);
  perform pg_catalog.pg_notify('pgrst', 'reload schema');
end;
$video_storage_setup$;
