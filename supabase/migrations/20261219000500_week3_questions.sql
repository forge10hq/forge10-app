-- Week 3 (part 2): the per-question view the room shows, the scorer's report, and text-mode guards.

alter table public.interviews
  -- scorer output beyond the 4 numbers: evidence quotes, concerns, dropped quotes, talk ratio, model
  add column report jsonb,
  -- text mode: one interviewer call in flight per interview
  add column turn_lock_until timestamptz;

-- The room shows the current question next to the builder's own code. Questions are revealed one at a
-- time and only in order, so the full list never reaches the browser up front.
create function public.reveal_question(p_interview_id uuid, p_number int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.interviews;
  v_total int;
  q jsonb;
begin
  if not public.owns_interview(p_interview_id) then
    raise exception 'interview not found' using errcode = 'P0002';
  end if;
  select * into v from public.interviews where id = p_interview_id for update;
  if v.status <> 'in_progress' then
    raise exception 'this interview is not running' using errcode = '22023';
  end if;
  v_total := coalesce(jsonb_array_length(v.plan -> 'questions'), 0);
  if p_number is null or p_number < 1 or p_number > v_total or p_number > v.question_number + 1 then
    raise exception 'that question is not open yet' using errcode = '22023';
  end if;
  q := v.plan -> 'questions' -> (p_number - 1);
  if p_number > v.question_number then
    update public.interviews set question_number = p_number, last_event_at = now() where id = p_interview_id;
  end if;
  return jsonb_build_object(
    'number', p_number, 'total', v_total,
    'question', q ->> 'question', 'file', q ->> 'file',
    'start_line', (q ->> 'start_line')::int, 'end_line', (q ->> 'end_line')::int
  );
end $$;
revoke execute on function public.reveal_question(uuid, int) from anon;

-- Text mode is written by the server only: the browser may report integrity counters, never turns.
create or replace function public.append_interview_events(p_interview_id uuid, p_turns jsonb, p_integrity jsonb default null) returns int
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
  if v.mode = 'text' and jsonb_array_length(coalesce(p_turns, '[]'::jsonb)) > 0 then
    raise exception 'text interviews are saved by the server' using errcode = '22023';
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
  end loop;
  update public.interviews
     set turn_seq = v_seq,
         last_event_at = now(),
         integrity = case when p_integrity is null or jsonb_typeof(p_integrity) <> 'object' then integrity
                          else (select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from jsonb_each(p_integrity)
                                where key in ('blur_count', 'blur_ms', 'paste_count', 'paste_chars', 'long_silences',
                                              'answer_delays_ms', 'nudges', 'reconnects', 'mode_switches', 'mic_ok')) end
   where id = p_interview_id;
  return v_seq;
end $$;

-- An interview that ends with fewer than 2 answers is abandoned: the submission goes back to screened/flagged,
-- so an admin can invite again.
create or replace function public.finish_interview(p_interview_id uuid, p_reason text default 'finished') returns public.interview_status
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
     set status = v_status, ended_at = now(), turn_lock_until = null,
         last_error = case when v_status = 'abandoned' then left('Ended with fewer than 2 answers: ' || coalesce(p_reason, ''), 200) end
   where id = p_interview_id;
  if v_status = 'completed' then
    update public.submissions set status = 'interviewed' where id = v.submission_id;
    insert into public.jobs (type, ref_id, role_id) values ('score_interview', p_interview_id, public.submission_role_id(v.submission_id));
    perform public.wake_worker();
  else
    update public.submissions set status = public.screened_status(v.submission_id) where id = v.submission_id and status = 'invited';
  end if;
  return v_status;
end $$;
