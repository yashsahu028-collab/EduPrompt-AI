-- Local preview only. Run as one statement with the local Supabase CLI.
do $setup$
begin
  create index if not exists documents_user_recent_idx on public.documents(user_id,created_at desc,id desc);
  create index if not exists summaries_user_recent_idx on public.summaries(user_id,created_at desc,id desc);
  create index if not exists study_notes_user_recent_idx on public.study_notes(user_id,created_at desc,id desc);
  create index if not exists quizzes_user_recent_idx on public.quizzes(user_id,created_at desc,id desc);
  create index if not exists chat_history_user_recent_idx on public.chat_history(user_id,updated_at desc,id desc);
  create index if not exists summaries_document_idx on public.summaries(document_id);
  if to_regclass('public.document_chunks_rag_scope_idx') is null then
    create index if not exists chunks_user_doc_idx on public.document_chunks(user_id,document_id);
  end if;

  create or replace function public.dashboard_v1(p_bounds timestamptz[])
  returns jsonb language plpgsql stable security invoker set search_path = ''
  as $fn$
  declare
    owner_id uuid := (select auth.uid());
  begin
    if owner_id is null then raise insufficient_privilege; end if;
    if array_ndims(p_bounds) is distinct from 1 or array_lower(p_bounds,1) <> 1
       or cardinality(p_bounds) <> 8 or array_position(p_bounds,null) is not null
       or exists (select 1 from generate_series(1,7) i where
         p_bounds[i+1]-p_bounds[i] not between interval '22 hours' and interval '26 hours')
    then raise invalid_parameter_value; end if;

    return (
      with events(t) as (
        select created_at from public.documents where user_id=owner_id and created_at>=p_bounds[1] and created_at<p_bounds[8]
        union all select created_at from public.summaries where user_id=owner_id and created_at>=p_bounds[1] and created_at<p_bounds[8]
        union all select created_at from public.quizzes where user_id=owner_id and created_at>=p_bounds[1] and created_at<p_bounds[8]
        union all select created_at from public.study_notes where user_id=owner_id and created_at>=p_bounds[1] and created_at<p_bounds[8]
        union all select updated_at from public.chat_history where user_id=owner_id and updated_at>=p_bounds[1] and updated_at<p_bounds[8]
      ), daily as (
        select width_bucket(t,p_bounds) as day_no,count(*) as n from events group by 1
      )
      select jsonb_build_object(
        'weekly', (select jsonb_agg(coalesce(n,0) order by i) from generate_series(1,7) i left join daily on day_no=i),
        'profile', (select jsonb_build_object('full_name',full_name) from public.profiles where user_id=owner_id),
        'completedCount', (select count(*) from public.quizzes where user_id=owner_id and score is not null),
        'summaries', array(select to_jsonb(r) from (select id,title,created_at from public.summaries where user_id=owner_id order by created_at desc,id desc limit 10) r),
        'quizzes', array(select to_jsonb(r) from (select id,title,created_at from public.quizzes where user_id=owner_id order by created_at desc,id desc limit 10) r),
        'notes', array(select to_jsonb(r) from (select id,title,created_at from public.study_notes where user_id=owner_id order by created_at desc,id desc limit 10) r),
        'chats', array(select to_jsonb(r) from (select id,title,updated_at,created_at from public.chat_history where user_id=owner_id order by updated_at desc,id desc limit 10) r),
        'completed', array(select to_jsonb(r) from (
          select id,title,score,case when jsonb_typeof(questions::jsonb)='array'
            then jsonb_array_length(questions::jsonb) else 0 end as total
          from public.quizzes where user_id=owner_id and score is not null order by created_at desc,id desc limit 5
        ) r)
      )
    );
  end;
  $fn$;
  revoke all on function public.dashboard_v1(timestamptz[]) from public,anon;
  grant execute on function public.dashboard_v1(timestamptz[]) to authenticated;
  notify pgrst, 'reload schema';
end;
$setup$;
