-- Open the existing production Video Learning beta to verified accounts.
-- Keep membership opt-out/revocation, rate limits, and per-user RLS intact.
begin;
create function video_beta_private.enroll_verified_video_user_v1()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email_confirmed_at is not null and not coalesce(new.is_anonymous,false) then
    insert into public.video_beta_access_v1(user_id,enabled)
    values(new.id,true)
    on conflict(user_id) do nothing;
  end if;
  return new;
exception when others then
  -- Video access must not block an otherwise valid Auth signup or login.
  -- A subsequent successful login retries enrollment.
  raise warning 'Video Learning auto-enrollment failed (SQLSTATE %)', SQLSTATE;
  return new;
end;
$$;
revoke all on function video_beta_private.enroll_verified_video_user_v1()
  from public, anon, authenticated, service_role;

-- Exercise the actual trigger function in a temporary table with only
-- existing account IDs. No changes to auth.users or existing study content.
create temporary table video_enrollment_probe (
  id uuid not null, email_confirmed_at timestamptz, is_anonymous boolean
) on commit drop;
create trigger probe_enrollment after insert or update of email_confirmed_at,is_anonymous
on video_enrollment_probe for each row
execute function video_beta_private.enroll_verified_video_user_v1();
do $$
declare
  eligible uuid;
  unverified uuid;
begin
  select u.id into eligible from auth.users u
    where u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
      and not exists(select 1 from public.video_beta_access_v1 v where v.user_id=u.id)
    limit 1;
  select u.id into unverified from auth.users u
    where u.email_confirmed_at is null
      and not exists(select 1 from public.video_beta_access_v1 v where v.user_id=u.id)
    limit 1;
  if eligible is not null then
    -- An anonymous account, even with a confirmation timestamp, is denied.
    insert into pg_temp.video_enrollment_probe values(eligible,now(),true);
    if exists(select 1 from public.video_beta_access_v1 where user_id=eligible) then
      raise exception 'Video enrollment test failed: anonymous account enrolled';
    end if;
    -- Conversion to a verified, nonanonymous account enrolls once.
    update pg_temp.video_enrollment_probe set is_anonymous=false where id=eligible;
    if not exists(select 1 from public.video_beta_access_v1 where user_id=eligible and enabled) then
      raise exception 'Video enrollment test failed: verified account not enrolled';
    end if;
    -- The row is a legitimate grant to an already verified account.
  end if;
  if unverified is not null then
    insert into pg_temp.video_enrollment_probe values(unverified,null,false);
    if exists(select 1 from public.video_beta_access_v1 where user_id=unverified) then
      raise exception 'Video enrollment test failed: unverified account enrolled';
    end if;
  end if;
end;
$$;

create trigger eduprompt_video_enroll_verified_v1
after insert or update of email_confirmed_at,is_anonymous,last_sign_in_at on auth.users
for each row
when (new.email_confirmed_at is not null and not coalesce(new.is_anonymous,false))
execute function video_beta_private.enroll_verified_video_user_v1();

-- Include all currently verified nonanonymous accounts. Don't re-enable
-- entries explicitly disabled by the administrator.
insert into public.video_beta_access_v1(user_id,enabled)
select id,true from auth.users
where email_confirmed_at is not null and not coalesce(is_anonymous,false)
on conflict(user_id) do nothing;
commit;
