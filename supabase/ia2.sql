-- IA2: persistent reasoning reviews, restricted server writes and shared quotas.
create table studyflow_diagnostic.ai_settings (
 id boolean primary key default true check(id),
 server_secret_hash text check(server_secret_hash ~ '^[a-f0-9]{64}$')
);
insert into studyflow_diagnostic.ai_settings(id) values(true);
alter table studyflow_diagnostic.ai_settings enable row level security;
revoke all on studyflow_diagnostic.ai_settings from public,anon,authenticated;
create table public.diagnostic_ai_reviews (
 session_id uuid not null,
 question_id text not null references public.diagnostic_questions(id),
 user_id uuid not null references auth.users(id) on delete cascade,
 status text not null check(status in ('pending','completed','failed')),
 lease uuid not null default gen_random_uuid(),
 reserved_at timestamptz not null default now(),
 analysis jsonb,
 model text,
 reviewed_at timestamptz,
 primary key(session_id,question_id),
 foreign key(session_id,question_id) references public.diagnostic_answers(session_id,question_id) on delete cascade,
 foreign key(session_id,user_id) references public.diagnostic_sessions(id,user_id) on delete cascade
);
create index diagnostic_ai_reviews_owner on public.diagnostic_ai_reviews(user_id);
create index diagnostic_ai_reviews_question on public.diagnostic_ai_reviews(question_id);
create index diagnostic_ai_reviews_session_owner on public.diagnostic_ai_reviews(session_id,user_id);
alter table public.diagnostic_ai_reviews enable row level security;
revoke all on public.diagnostic_ai_reviews from anon,authenticated;
grant select(session_id,question_id,user_id,status,analysis,model,reviewed_at) on public.diagnostic_ai_reviews to authenticated;
create policy diagnostic_ai_review_owner on public.diagnostic_ai_reviews for select to authenticated using ((select auth.uid())=user_id);
create table studyflow_diagnostic.ai_attempts (
 id bigint generated always as identity primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 created_at timestamptz not null default now()
);
create index diagnostic_ai_attempts_user_date on studyflow_diagnostic.ai_attempts(user_id,created_at);
create index diagnostic_ai_attempts_date on studyflow_diagnostic.ai_attempts(created_at);
alter table studyflow_diagnostic.ai_attempts enable row level security;
revoke all on studyflow_diagnostic.ai_attempts from public,anon,authenticated;
create function studyflow_diagnostic.ai_review(p_action text,p_session_id uuid,p_question_id text,p_server_secret text,p_lease uuid,p_analysis jsonb,p_model text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); answer_row public.diagnostic_answers; review_row public.diagnostic_ai_reviews;
 q public.diagnostic_questions; sol public.diagnostic_solutions; expected_hash text;
begin
 if uid is null then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
 if p_action not in ('read','list','prepare','complete','fail') or p_action is null then raise exception 'INVALID_ACTION'; end if;
 if p_action='list' then
  if not exists(select 1 from public.diagnostic_sessions where id=p_session_id and user_id=uid) then raise exception 'ANSWER_NOT_FOUND' using errcode='42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('question',catalog.prompt,'analysis',r.analysis,'model',r.model,'reviewed_at',r.reviewed_at) order by r.reviewed_at),'[]'::jsonb)
    from public.diagnostic_ai_reviews r join public.diagnostic_questions catalog on catalog.id=r.question_id where r.session_id=p_session_id and r.user_id=uid and r.status='completed');
 end if;
 select * into answer_row from public.diagnostic_answers where session_id=p_session_id and question_id=p_question_id and user_id=uid;
 if not found then raise exception 'ANSWER_NOT_FOUND' using errcode='42501'; end if;
 if p_action<>'read' then
  select server_secret_hash into expected_hash from studyflow_diagnostic.ai_settings where id;
  if expected_hash is null or p_server_secret is null or encode(sha256(convert_to(p_server_secret,'UTF8')),'hex')<>expected_hash then
   raise exception 'SERVER_AUTH_REQUIRED' using errcode='42501';
  end if;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('studyflow-ia2-global',0));
 select * into review_row from public.diagnostic_ai_reviews where session_id=p_session_id and question_id=p_question_id for update;
 if p_action='read' then
  if review_row.status='completed' then return jsonb_build_object('status','completed','analysis',review_row.analysis,'model',review_row.model,'reviewed_at',review_row.reviewed_at,'cached',true); end if;
  return jsonb_build_object('status',coalesce(review_row.status,'absent'));
 end if;
 if p_action='prepare' then
  if review_row.status='completed' then return jsonb_build_object('status','completed','analysis',review_row.analysis,'model',review_row.model,'reviewed_at',review_row.reviewed_at,'cached',true); end if;
  if length(trim(answer_row.explanation))<10 then raise exception 'EXPLANATION_REQUIRED'; end if;
  if review_row.status='pending' and review_row.reserved_at>now()-interval '90 seconds' then raise exception 'REVIEW_IN_PROGRESS'; end if;
  if (select count(*) from studyflow_diagnostic.ai_attempts where user_id=uid and created_at>now()-interval '24 hours')>=10 then raise exception 'USER_DAILY_LIMIT'; end if;
  if (select count(*) from studyflow_diagnostic.ai_attempts where created_at>now()-interval '24 hours')>=50 then raise exception 'GLOBAL_DAILY_LIMIT'; end if;
  insert into studyflow_diagnostic.ai_attempts(user_id) values(uid);
  insert into public.diagnostic_ai_reviews(session_id,question_id,user_id,status) values(p_session_id,p_question_id,uid,'pending')
  on conflict(session_id,question_id) do update set status='pending',lease=gen_random_uuid(),reserved_at=now() returning * into review_row;
  select * into strict q from public.diagnostic_questions where id=p_question_id;
  select * into strict sol from public.diagnostic_solutions where question_id=p_question_id;
  return jsonb_build_object('status','pending','lease',review_row.lease,'context',jsonb_build_object(
   'question',q.prompt,'topic',q.topic,'options',q.options,'selected_option',answer_row.selected_option,
   'answer_correct',answer_row.correct,'explanation',answer_row.explanation,'verified_solution',sol.solution,'correct_option',sol.correct_option,'hints_used',answer_row.hints_used));
 end if;
 if review_row.user_id is distinct from uid or review_row.lease is distinct from p_lease or review_row.status<>'pending' then raise exception 'STALE_REVIEW'; end if;
 if p_action='fail' then
  update public.diagnostic_ai_reviews set status='failed' where session_id=p_session_id and question_id=p_question_id;
  return jsonb_build_object('status','failed');
 end if;
 if p_analysis is null or jsonb_typeof(p_analysis)<>'object' or coalesce(p_analysis->>'reasoning_status','') not in ('correct','partial','incorrect','unclear')
    or length(coalesce(p_analysis->>'summary','')) not between 1 and 1200
    or length(coalesce(p_analysis->>'next_step','')) not between 1 and 1200
    or length(coalesce(p_analysis->>'practice','')) not between 1 and 1200
    or length(coalesce(p_analysis->>'first_error',''))>1200 or length(coalesce(p_model,'')) not between 1 and 100 then raise exception 'INVALID_ANALYSIS'; end if;
 update public.diagnostic_ai_reviews set status='completed',analysis=p_analysis,model=p_model,reviewed_at=now()
 where session_id=p_session_id and question_id=p_question_id returning * into review_row;
 return jsonb_build_object('status','completed','analysis',review_row.analysis,'model',review_row.model,'reviewed_at',review_row.reviewed_at,'cached',false);
end $$;
revoke all on function studyflow_diagnostic.ai_review(text,uuid,text,text,uuid,jsonb,text) from public,anon;
grant execute on function studyflow_diagnostic.ai_review(text,uuid,text,text,uuid,jsonb,text) to authenticated;
create function public.diagnostic_ai_review(p_action text,p_session_id uuid,p_question_id text,p_server_secret text default null,p_lease uuid default null,p_analysis jsonb default null,p_model text default null)
returns jsonb language sql security invoker set search_path='' as $$
 select studyflow_diagnostic.ai_review(p_action,p_session_id,p_question_id,p_server_secret,p_lease,p_analysis,p_model);
$$;
revoke all on function public.diagnostic_ai_review(text,uuid,text,text,uuid,jsonb,text) from public,anon;
grant execute on function public.diagnostic_ai_review(text,uuid,text,text,uuid,jsonb,text) to authenticated;

create policy diagnostic_ai_settings_no_direct_read on studyflow_diagnostic.ai_settings for select to authenticated using(false);
create policy diagnostic_ai_attempts_no_direct_read on studyflow_diagnostic.ai_attempts for select to authenticated using(false);
