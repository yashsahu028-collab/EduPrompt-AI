-- Hosted production beta: additive only. No existing student tables altered.
begin;
create table public.video_beta_access_v1 (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  added_at timestamptz not null default now()
);
alter table public.video_beta_access_v1 enable row level security;
revoke all on public.video_beta_access_v1 from public, anon, authenticated;
grant select on public.video_beta_access_v1 to authenticated;
grant select on public.video_beta_access_v1 to service_role;
create policy video_beta_read_own on public.video_beta_access_v1 for select to authenticated
  using ((select auth.uid())=user_id);
  create table public.video_study_chapters_v1 (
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
  create index video_study_chapters_v1_recent on public.video_study_chapters_v1 (user_id,updated_at desc);
  alter table public.video_study_chapters_v1 enable row level security;
  revoke all on public.video_study_chapters_v1 from public, anon, authenticated;
  grant select,insert,update,delete on public.video_study_chapters_v1 to authenticated;

-- An enabled membership is required in addition to ownership. Browser
-- credentials cannot grant membership or write request budgets.
create policy video_chapter_owner_read on public.video_study_chapters_v1 for select to authenticated
  using ((select auth.uid())=user_id and exists(select 1 from public.video_beta_access_v1 a where a.user_id=(select auth.uid()) and a.enabled));
create policy video_chapter_owner_insert on public.video_study_chapters_v1 for insert to authenticated
  with check ((select auth.uid())=user_id and exists(select 1 from public.video_beta_access_v1 a where a.user_id=(select auth.uid()) and a.enabled));
create policy video_chapter_owner_update on public.video_study_chapters_v1 for update to authenticated
  using ((select auth.uid())=user_id and exists(select 1 from public.video_beta_access_v1 a where a.user_id=(select auth.uid()) and a.enabled))
  with check ((select auth.uid())=user_id and exists(select 1 from public.video_beta_access_v1 a where a.user_id=(select auth.uid()) and a.enabled));
create policy video_chapter_owner_delete on public.video_study_chapters_v1 for delete to authenticated
  using ((select auth.uid())=user_id and exists(select 1 from public.video_beta_access_v1 a where a.user_id=(select auth.uid()) and a.enabled));

create schema video_beta_private;
revoke all on schema video_beta_private from public, anon, authenticated;
grant usage on schema video_beta_private to service_role;
create table video_beta_private.request_budget (
  user_id uuid primary key references public.video_beta_access_v1(user_id) on delete cascade,
  day date not null,
  requests integer not null check(requests>=0),
  lease uuid not null,
  next_allowed_at timestamptz not null
);
alter table video_beta_private.request_budget enable row level security;
revoke all on video_beta_private.request_budget from public, anon, authenticated;
grant select,insert,update on video_beta_private.request_budget to service_role;

-- Service-only, atomic admission across worker instances. Lease expires
-- after 90 seconds if a worker crashes. No student can mutate the budget.
create function public.video_beta_reserve_v1(p_user_id uuid,p_lease uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare accepted boolean;
begin
  if not exists(select 1 from public.video_beta_access_v1 a where a.user_id=p_user_id and a.enabled) then
    return false;
  end if;
  insert into video_beta_private.request_budget as b(user_id,day,requests,lease,next_allowed_at)
    values (p_user_id,(now() at time zone 'UTC')::date,1,p_lease,now()+interval '90 seconds')
  on conflict(user_id) do update set
    day=excluded.day,
    requests=case when b.day=excluded.day then b.requests+1 else 1 end,
    lease=excluded.lease,next_allowed_at=excluded.next_allowed_at
  where b.next_allowed_at<=now() and (b.day<>excluded.day or b.requests<20)
  returning true into accepted;
  return coalesce(accepted,false);
end;
$$;
create function public.video_beta_release_v1(p_user_id uuid,p_lease uuid)
returns void language sql security invoker set search_path='' as $$
  update video_beta_private.request_budget set next_allowed_at=now()+interval '10 seconds'
  where user_id=p_user_id and lease=p_lease;
$$;
revoke all on function public.video_beta_reserve_v1(uuid,uuid) from public,anon,authenticated;
revoke all on function public.video_beta_release_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.video_beta_reserve_v1(uuid,uuid) to service_role;
grant execute on function public.video_beta_release_v1(uuid,uuid) to service_role;
notify pgrst, 'reload schema';
commit;
