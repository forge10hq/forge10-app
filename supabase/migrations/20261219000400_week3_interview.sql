-- Week 3: AI interview (voice via Gemini Live, text fallback) + Interview Scorer.
-- Builders never get table access to interviews: everything goes through the RPCs below, which
-- return no scores and only allow appending to their own running interview.

alter type public.job_type add value if not exists 'plan_interview';

alter table public.interviews
  add column consent_at timestamptz,
  add column invited_by uuid references public.profiles (id),
  add column expires_at timestamptz,
  -- 5–6 questions anchored to files/lines; server-side only (the browser never receives question text)
  add column plan jsonb,
  add column token_mints int not null default 0,
  add column turn_seq int not null default 0,
  add column question_number int not null default 0,
  add column last_event_at timestamptz,
  add column last_error text,
  add column scored_at timestamptz,
  add column model text;

-- One open interview per submission.
create unique index interviews_one_open on public.interviews (submission_id) where status in ('scheduled', 'in_progress');

-- ── helpers ──────────────────────────────────────────────────────────────
create function public.owns_interview(p_interview_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.interviews i join public.submissions s on s.id = i.submission_id
    where i.id = p_interview_id and s.builder_id = auth.uid()
  );
$$;
revoke execute on function public.owns_interview(uuid) from anon;

-- The status a submission returns to when an invite is cancelled.
create function public.screened_status(p_submission_id uuid) returns public.submission_status
language sql stable security definer set search_path = '' as $$
  select case when coalesce(array_length(sc.red_flags, 1), 0) > 0 then 'flagged'::public.submission_status
              else 'screened'::public.submission_status end
  from public.screenings sc where sc.submission_id = p_submission_id;
$$;
revoke execute on function public.screened_status(uuid) from anon, authenticated;

-- ── admin: invite, cancel, re-plan, re-score ─────────────────────────────
create function public.invite_to_interview(p_submission_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_status public.submission_status;
  v_role uuid := public.submission_role_id(p_submission_id);
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  select status into v_status from public.submissions where id = p_submission_id for update;
  if v_status is null then
    raise exception 'submission not found' using errcode = 'P0002';
  end if;
  if v_status not in ('screened', 'flagged') then
    raise exception 'only screened submissions can be invited' using errcode = '22023';
  end if;
  insert into public.interviews (submission_id, mode, status, invited_by, expires_at)
  values (p_submission_id, 'voice', 'scheduled', auth.uid(), now() + interval '7 days')
  returning id into v_id;
  update public.submissions set status = 'invited' where id = p_submission_id;
  insert into public.jobs (type, ref_id, role_id) values ('plan_interview', v_id, v_role);
  perform public.wake_worker();
  return v_id;
end $$;
revoke execute on function public.invite_to_interview(uuid) from anon;

-- Invite the top N screened (not flagged) submissions by pre-interview code score.
create function public.invite_top(p_role_id uuid, p_n int) returns int
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_count int := 0;
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if p_n is null or p_n < 1 or p_n > 50 then
    raise exception 'choose 1 to 50' using errcode = '22023';
  end if;
  for r in
    select s.id,
           (30 * (e ->> 'code_quality')::int + 30 * (e ->> 'problem_solving')::int + 15 * (e ->> 'tests_docs')::int) as w
    from public.submissions s
    join public.challenges ch on ch.id = s.challenge_id
    cross join lateral (select public.effective_code_scores(s.id) as e) x
    where ch.role_id = p_role_id and s.status = 'screened' and e ? 'code_quality'
    order by w desc, s.created_at
    limit p_n
  loop
    perform public.invite_to_interview(r.id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
revoke execute on function public.invite_top(uuid, int) from anon;

create function public.cancel_invite(p_interview_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_sub uuid;
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  update public.interviews set status = 'abandoned', ended_at = now(), last_error = 'Invite cancelled by admin'
   where id = p_interview_id and status = 'scheduled'
  returning submission_id into v_sub;
  if v_sub is null then
    raise exception 'only an interview that has not started can be cancelled' using errcode = '22023';
  end if;
  update public.submissions set status = public.screened_status(v_sub) where id = v_sub and status = 'invited';
end $$;
revoke execute on function public.cancel_invite(uuid) from anon;

create function public.rescore_interview(p_interview_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_sub uuid;
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  select submission_id into v_sub from public.interviews where id = p_interview_id and status = 'completed';
  if v_sub is null then
    raise exception 'only a completed interview can be scored' using errcode = '22023';
  end if;
  if exists (select 1 from public.jobs where ref_id = p_interview_id and status in ('queued', 'running')) then
    raise exception 'this interview is already being processed' using errcode = '22023';
  end if;
  insert into public.jobs (type, ref_id, role_id) values ('score_interview', p_interview_id, public.submission_role_id(v_sub));
  perform public.wake_worker();
end $$;
revoke execute on function public.rescore_interview(uuid) from anon;

create function public.replan_interview(p_interview_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_sub uuid;
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  select submission_id into v_sub from public.interviews where id = p_interview_id and status = 'scheduled';
  if v_sub is null then
    raise exception 'only an interview that has not started can be re-planned' using errcode = '22023';
  end if;
  if exists (select 1 from public.jobs where ref_id = p_interview_id and status in ('queued', 'running')) then
    raise exception 'this interview is already being processed' using errcode = '22023';
  end if;
  update public.interviews set plan = null, last_error = null where id = p_interview_id;
  insert into public.jobs (type, ref_id, role_id) values ('plan_interview', p_interview_id, public.submission_role_id(v_sub));
  perform public.wake_worker();
end $$;
revoke execute on function public.replan_interview(uuid) from anon;

-- ── builder: safe view + start / append / finish ─────────────────────────
-- Safe fields only: no plan, no scores, no summary.
create function public.my_interviews() returns table (
  id uuid, submission_id uuid, challenge_id uuid, challenge_title text, company_name text,
  status public.interview_status, mode public.interview_mode, ready boolean,
  expires_at timestamptz, started_at timestamptz, ended_at timestamptz,
  repo_url text, repo_sha text, files text[], question_number int, planned_questions int
)
language sql stable security definer set search_path = '' as $$
  select i.id, s.id, ch.id, ch.title, co.name, i.status, i.mode, i.plan is not null,
         i.expires_at, i.started_at, i.ended_at, s.repo_url,
         sc.repo_manifest ->> 'sha',
         coalesce(array(select jsonb_array_elements(sc.repo_manifest -> 'files') ->> 'path'), '{}'),
         i.question_number,
         coalesce(jsonb_array_length(i.plan -> 'questions'), 0)
  from public.interviews i
  join public.submissions s on s.id = i.submission_id
  join public.challenges ch on ch.id = s.challenge_id
  join public.roles r on r.id = ch.role_id
  join public.companies co on co.id = r.company_id
  left join public.screenings sc on sc.submission_id = s.id
  where s.builder_id = auth.uid()
  order by i.created_at desc;
$$;
revoke execute on function public.my_interviews() from anon;

create function public.start_interview(p_interview_id uuid, p_mode public.interview_mode, p_consent boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.interviews;
begin
  if not public.owns_interview(p_interview_id) then
    raise exception 'interview not found' using errcode = 'P0002';
  end if;
  if p_consent is not true then
    raise exception 'please confirm consent to start' using errcode = '22023';
  end if;
  select * into v from public.interviews where id = p_interview_id for update;
  if v.status = 'in_progress' then
    -- reconnect / switch to text after a voice failure: allowed while the time window is open
    if v.started_at < now() - interval '20 minutes' then
      raise exception 'this interview has ended' using errcode = '22023';
    end if;
    update public.interviews set mode = p_mode where id = p_interview_id;
    return;
  end if;
  if v.status <> 'scheduled' then
    raise exception 'this interview has already finished' using errcode = '22023';
  end if;
  if v.expires_at is not null and v.expires_at < now() then
    raise exception 'this invite has expired' using errcode = '22023';
  end if;
  if v.plan is null then
    raise exception 'your interview is still being prepared, try again in a minute' using errcode = '22023';
  end if;
  update public.interviews
     set status = 'in_progress', mode = p_mode, started_at = now(), consent_at = now(), last_event_at = now()
   where id = p_interview_id;
end $$;
revoke execute on function public.start_interview(uuid, public.interview_mode, boolean) from anon;

-- Voice mode: the browser reports transcript turns. Append-only, ordered by seq, server-timestamped.
-- p_turns: [{seq int, role 'interviewer'|'candidate', text, q int?, t int? (ms since start)}]
-- p_integrity: {blur_count, paste_count, long_silences, answer_delays_ms[], ...} (client totals)
create function public.append_interview_events(p_interview_id uuid, p_turns jsonb, p_integrity jsonb default null) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v public.interviews;
  t jsonb;
  v_seq int;
  v_added int := 0;
  v_role text;
  v_q int;
begin
  if not public.owns_interview(p_interview_id) then
    raise exception 'interview not found' using errcode = 'P0002';
  end if;
  select * into v from public.interviews where id = p_interview_id for update;
  if v.status <> 'in_progress' then
    raise exception 'this interview is not running' using errcode = '22023';
  end if;
  if v.started_at < now() - interval '20 minutes' then
    raise exception 'the interview time is over' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_turns, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_turns, '[]'::jsonb)) > 50 then
    raise exception 'bad turns' using errcode = '22023';
  end if;
  v_seq := v.turn_seq;
  for t in select value from jsonb_array_elements(coalesce(p_turns, '[]'::jsonb)) order by (value ->> 'seq')::int loop
    -- already stored (retry after a network blip): skip
    continue when (t ->> 'seq')::int <= v_seq;
    v_role := t ->> 'role';
    if v_role not in ('interviewer', 'candidate') or coalesce(trim(t ->> 'text'), '') = '' then
      continue;
    end if;
    if jsonb_array_length(v.transcript) + v_added >= 400 then
      exit;
    end if;
    v_q := nullif(t ->> 'q', '')::int;
    update public.interviews set transcript = transcript || jsonb_build_array(jsonb_build_object(
      'seq', (t ->> 'seq')::int,
      'role', v_role,
      'text', left(t ->> 'text', 4000),
      'q', v_q,
      't', least(greatest(coalesce((t ->> 't')::int, 0), 0), 3600000),
      'at', now()
    )) where id = p_interview_id;
    v_seq := (t ->> 'seq')::int;
    v_added := v_added + 1;
    if v_q is not null and v_q > v.question_number and v_q <= 10 then
      v.question_number := v_q;
    end if;
  end loop;
  update public.interviews
     set turn_seq = v_seq,
         question_number = v.question_number,
         last_event_at = now(),
         integrity = case when p_integrity is null or jsonb_typeof(p_integrity) <> 'object' then integrity
                          else (select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from jsonb_each(p_integrity)
                                where key in ('blur_count', 'blur_ms', 'paste_count', 'paste_chars', 'long_silences',
                                              'answer_delays_ms', 'nudges', 'reconnects', 'mode_switches', 'mic_ok')) end
   where id = p_interview_id;
  return v_seq;
end $$;
revoke execute on function public.append_interview_events(uuid, jsonb, jsonb) from anon;

create function public.finish_interview(p_interview_id uuid, p_reason text default 'finished') returns public.interview_status
language plpgsql security definer set search_path = '' as $$
declare
  v public.interviews;
  v_answers int;
  v_status public.interview_status;
begin
  if not (public.owns_interview(p_interview_id) or coalesce(auth.role(), '') = 'service_role') then
    raise exception 'interview not found' using errcode = 'P0002';
  end if;
  select * into v from public.interviews where id = p_interview_id for update;
  if v.status <> 'in_progress' then
    return v.status; -- already finished: idempotent
  end if;
  select count(*) into v_answers from jsonb_array_elements(v.transcript) e where e ->> 'role' = 'candidate';
  v_status := case when v_answers >= 2 then 'completed'::public.interview_status else 'abandoned'::public.interview_status end;
  update public.interviews
     set status = v_status, ended_at = now(),
         last_error = case when v_status = 'abandoned' then left('Ended with fewer than 2 answers: ' || coalesce(p_reason, ''), 200) end
   where id = p_interview_id;
  if v_status = 'completed' then
    update public.submissions set status = 'interviewed' where id = v.submission_id;
    insert into public.jobs (type, ref_id, role_id) values ('score_interview', p_interview_id, public.submission_role_id(v.submission_id));
    perform public.wake_worker();
  end if;
  return v_status;
end $$;
revoke execute on function public.finish_interview(uuid, text) from anon;

-- ── scores: interview joins the override + effective-score helpers ───────
create function public.effective_scores(p_submission_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select
    coalesce(sc.code_scores, '{}'::jsonb)
    || coalesce((
      select jsonb_build_object('interview', (i.scores ->> 'interview')::int)
      from public.interviews i
      where i.submission_id = p_submission_id and i.status = 'completed' and i.scores ? 'interview'
      order by i.ended_at desc nulls last limit 1
    ), '{}'::jsonb)
    || coalesce((
      select jsonb_object_agg(o.field, o.new_value)
      from (
        select distinct on (field) field, new_value from public.score_overrides
        where submission_id = p_submission_id
        order by field, created_at desc
      ) o
    ), '{}'::jsonb)
  from public.screenings sc where sc.submission_id = p_submission_id
  and (public.is_admin() or public.company_can_see_submission(p_submission_id) or coalesce(auth.role(), '') = 'service_role');
$$;
revoke execute on function public.effective_scores(uuid) from anon;

create or replace function public.override_score(p_submission_id uuid, p_field text, p_value int, p_reason text)
returns public.score_overrides
language plpgsql security definer set search_path = '' as $$
declare
  v_old int;
  v_row public.score_overrides;
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if p_field not in ('code_quality', 'problem_solving', 'tests_docs', 'interview') then
    raise exception 'unknown score field' using errcode = '22023';
  end if;
  if p_value is null or p_value < 0 or p_value > 100 then
    raise exception 'score must be 0 to 100' using errcode = '22023';
  end if;
  if char_length(trim(coalesce(p_reason, ''))) < 10 then
    raise exception 'write a reason of at least 10 characters' using errcode = '22023';
  end if;
  if not exists (select 1 from public.screenings where submission_id = p_submission_id) then
    raise exception 'this submission has not been screened yet' using errcode = '22023';
  end if;
  if p_field = 'interview' and not exists (
    select 1 from public.interviews where submission_id = p_submission_id and status = 'completed'
  ) then
    raise exception 'there is no completed interview to override' using errcode = '22023';
  end if;
  v_old := (public.effective_scores(p_submission_id) ->> p_field)::int;
  insert into public.score_overrides (submission_id, field, old_value, new_value, reason, admin_id)
  values (p_submission_id, p_field, v_old, p_value, trim(p_reason), auth.uid())
  returning * into v_row;
  return v_row;
end $$;

-- ── funnel: invited ──────────────────────────────────────────────────────
create or replace function public.role_funnel(p_role_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v jsonb;
begin
  if not (public.owns_role(p_role_id) or public.is_admin()) then
    raise exception 'role not found' using errcode = 'P0002';
  end if;
  select jsonb_build_object(
    'registered',  (select count(*) from public.registrations g join public.challenges ch on ch.id = g.challenge_id where ch.role_id = p_role_id),
    'submitted',   count(*),
    'screened',    count(*) filter (where s.status in ('screened', 'invited', 'interviewed', 'shortlisted', 'rejected', 'flagged')),
    'invited',     count(*) filter (where s.status in ('invited', 'interviewed', 'shortlisted')),
    'interviewed', count(*) filter (where s.status in ('interviewed', 'shortlisted')),
    'shortlisted', count(*) filter (where s.status = 'shortlisted')
  ) into v
  from public.submissions s join public.challenges ch on ch.id = s.challenge_id
  where ch.role_id = p_role_id;
  return v;
end $$;

-- ── interview progress for the admin table ───────────────────────────────
create function public.role_interviews(p_role_id uuid) returns table (
  id uuid, submission_id uuid, status public.interview_status, mode public.interview_mode,
  ready boolean, created_at timestamptz, started_at timestamptz, ended_at timestamptz,
  scores jsonb, last_error text, answers int
)
language sql stable security definer set search_path = '' as $$
  select distinct on (i.submission_id)
         i.id, i.submission_id, i.status, i.mode, i.plan is not null, i.created_at, i.started_at, i.ended_at,
         i.scores, i.last_error,
         (select count(*)::int from jsonb_array_elements(i.transcript) e where e ->> 'role' = 'candidate')
  from public.interviews i
  join public.submissions s on s.id = i.submission_id
  join public.challenges ch on ch.id = s.challenge_id
  where ch.role_id = p_role_id and public.is_admin()
  order by i.submission_id, i.created_at desc;
$$;
revoke execute on function public.role_interviews(uuid) from anon;
