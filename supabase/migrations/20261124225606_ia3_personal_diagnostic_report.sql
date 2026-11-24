-- Whole-session AI diagnosis. Browser reads only; server-authenticated writes.
create table public.diagnostic_ai_reports (
 session_id uuid primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 status text not null check(status in ('pending','completed','failed')),
 lease uuid not null default gen_random_uuid(),
 reserved_at timestamptz not null default now(),
 reflection text not null default '' check(length(reflection)<=2000),
 analysis jsonb,
 model text,
 reviewed_at timestamptz,
 foreign key(session_id,user_id) references public.diagnostic_sessions(id,user_id) on delete cascade
);
create index diagnostic_ai_reports_owner on public.diagnostic_ai_reports(user_id);
create index diagnostic_ai_reports_session_owner on public.diagnostic_ai_reports(session_id,user_id);
alter table public.diagnostic_ai_reports enable row level security;
revoke all on public.diagnostic_ai_reports from public,anon,authenticated;
grant select(session_id,user_id,status,reflection,analysis,model,reviewed_at) on public.diagnostic_ai_reports to authenticated;
create policy diagnostic_ai_reports_owner on public.diagnostic_ai_reports for select to authenticated using((select auth.uid())=user_id);

create function studyflow_diagnostic.ai_report(p_action text,p_session_id uuid,p_server_secret text,p_lease uuid,p_analysis jsonb,p_model text,p_reflection text,p_photo_question_ids text[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); s public.diagnostic_sessions; r public.diagnostic_ai_reports;
 expected_hash text; answers jsonb; questions jsonb; procedures integer; answer_count integer;
begin
 if uid is null then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
 if p_action is null or p_action not in ('read','prepare','complete','fail') then raise exception 'INVALID_ACTION'; end if;
 select * into s from public.diagnostic_sessions where id=p_session_id and user_id=uid;
 if not found then raise exception 'SESSION_NOT_FOUND' using errcode='42501'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'prompt',q.prompt,'has_procedure',length(trim(a.explanation))>=10) order by a.id),'[]'::jsonb) into questions from public.diagnostic_answers a join public.diagnostic_questions q on q.id=a.question_id where a.session_id=p_session_id and a.user_id=uid;
 if p_action='read' then
  select * into r from public.diagnostic_ai_reports where session_id=p_session_id and user_id=uid;
  if r.status='completed' then return jsonb_build_object('status','completed','analysis',r.analysis,'model',r.model,'reviewed_at',r.reviewed_at,'reflection',r.reflection,'questions',questions,'cached',true); end if;
  return jsonb_build_object('status',coalesce(r.status,'absent'),'reflection',coalesce(r.reflection,''),'questions',questions);
 end if;
 select server_secret_hash into expected_hash from studyflow_diagnostic.ai_settings where id;
 if expected_hash is null or p_server_secret is null or encode(sha256(convert_to(p_server_secret,'UTF8')),'hex')<>expected_hash then raise exception 'SERVER_AUTH_REQUIRED' using errcode='42501'; end if;
 if s.status<>'completed' then raise exception 'SESSION_NOT_COMPLETED'; end if;
 perform pg_advisory_xact_lock(hashtextextended('studyflow-ia2-global',0));
 select * into r from public.diagnostic_ai_reports where session_id=p_session_id for update;
 if p_action='prepare' then
  if r.status='completed' then return jsonb_build_object('status','completed','analysis',r.analysis,'model',r.model,'reviewed_at',r.reviewed_at,'cached',true); end if;
  if length(coalesce(p_reflection,''))>2000 then raise exception 'INVALID_REFLECTION'; end if;
  select count(*),count(*) filter(where length(trim(a.explanation))>=10) into answer_count,procedures from public.diagnostic_answers a where a.session_id=p_session_id and a.user_id=uid;
  if answer_count=0 then raise exception 'NO_ANSWERS'; end if;
  if cardinality(coalesce(p_photo_question_ids,'{}'::text[]))>10 or exists(select 1 from unnest(p_photo_question_ids) photo_id where not exists(select 1 from public.diagnostic_answers a where a.session_id=p_session_id and a.user_id=uid and a.question_id=photo_id)) then raise exception 'INVALID_PHOTO_REFERENCE'; end if;
  if procedures=0 and length(trim(coalesce(p_reflection,'')))<10 and cardinality(coalesce(p_photo_question_ids,'{}'::text[]))=0 then raise exception 'PROCEDURE_REQUIRED'; end if;
  if r.status='pending' and r.reserved_at>now()-interval '90 seconds' then raise exception 'REVIEW_IN_PROGRESS'; end if;
  if (select count(*) from studyflow_diagnostic.ai_attempts where user_id=uid and created_at>now()-interval '24 hours')>=10 then raise exception 'USER_DAILY_LIMIT'; end if;
  if (select count(*) from studyflow_diagnostic.ai_attempts where created_at>now()-interval '24 hours')>=50 then raise exception 'GLOBAL_DAILY_LIMIT'; end if;
  select jsonb_agg(jsonb_build_object('question_id',q.id,'topic',q.topic,'difficulty',q.difficulty,'question',q.prompt,'options',q.options,'selected_option',a.selected_option,'answer_correct',a.correct,'explanation',a.explanation,'hints_used',a.hints_used,'verified_solution',sol.solution,'correct_option',sol.correct_option) order by a.id) into answers
  from public.diagnostic_answers a join public.diagnostic_questions q on q.id=a.question_id join public.diagnostic_solutions sol on sol.question_id=q.id where a.session_id=p_session_id and a.user_id=uid;
  insert into studyflow_diagnostic.ai_attempts(user_id) values(uid);
  insert into public.diagnostic_ai_reports(session_id,user_id,status,reflection) values(p_session_id,uid,'pending',coalesce(p_reflection,''))
  on conflict(session_id) do update set status='pending',lease=gen_random_uuid(),reserved_at=now(),reflection=excluded.reflection returning * into r;
  return jsonb_build_object('status','pending','lease',r.lease,'context',jsonb_build_object('topics',s.topics,'minutes',s.duration_minutes,'answers',answers,'reflection',r.reflection,'procedure_count',procedures,'photo_question_ids',coalesce(to_jsonb(p_photo_question_ids),'[]'::jsonb)));
 end if;
 if r.user_id is distinct from uid or r.lease is distinct from p_lease or r.status is distinct from 'pending' then raise exception 'STALE_REVIEW'; end if;
 if p_action='fail' then update public.diagnostic_ai_reports set status='failed' where session_id=p_session_id;return jsonb_build_object('status','failed');end if;
 if p_analysis is null or jsonb_typeof(p_analysis)<>'object' or length(p_analysis::text)>40000
  or length(coalesce(p_analysis->>'summary','')) not between 1 and 1800
  or coalesce(p_analysis->>'evidence_level','') not in ('limited','sufficient')
  or jsonb_typeof(p_analysis->'strengths') is distinct from 'array'
  or jsonb_typeof(p_analysis->'improvements') is distinct from 'array'
  or jsonb_typeof(p_analysis->'study_plan') is distinct from 'array'
  or length(coalesce(p_model,'')) not between 1 and 100 then raise exception 'INVALID_ANALYSIS'; end if;
 if jsonb_array_length(p_analysis->'strengths')>3 or jsonb_array_length(p_analysis->'improvements') not between 1 and 3 or jsonb_array_length(p_analysis->'study_plan') not between 1 and 3 then raise exception 'INVALID_ANALYSIS'; end if;
 if exists(select 1 from jsonb_array_elements((p_analysis->'strengths')||(p_analysis->'improvements')) item where not exists(select 1 from public.diagnostic_answers a where a.session_id=p_session_id and a.question_id=item->>'question_id' and a.user_id=uid)) then raise exception 'INVALID_EVIDENCE'; end if;
 update public.diagnostic_ai_reports set status='completed',analysis=p_analysis,model=p_model,reviewed_at=now() where session_id=p_session_id returning * into r;
 return jsonb_build_object('status','completed','analysis',r.analysis,'model',r.model,'reviewed_at',r.reviewed_at,'cached',false);
end $$;
revoke all on function studyflow_diagnostic.ai_report(text,uuid,text,uuid,jsonb,text,text,text[]) from public,anon;
grant execute on function studyflow_diagnostic.ai_report(text,uuid,text,uuid,jsonb,text,text,text[]) to authenticated;
create function public.diagnostic_ai_report(p_action text,p_session_id uuid,p_server_secret text default null,p_lease uuid default null,p_analysis jsonb default null,p_model text default null,p_reflection text default '',p_photo_question_ids text[] default '{}'::text[])
returns jsonb language sql security invoker set search_path='' as $$
 select studyflow_diagnostic.ai_report(p_action,p_session_id,p_server_secret,p_lease,p_analysis,p_model,p_reflection,p_photo_question_ids);
$$;
revoke all on function public.diagnostic_ai_report(text,uuid,text,uuid,jsonb,text,text,text[]) from public,anon;
grant execute on function public.diagnostic_ai_report(text,uuid,text,uuid,jsonb,text,text,text[]) to authenticated;
