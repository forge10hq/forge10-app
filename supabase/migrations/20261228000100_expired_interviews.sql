-- Fix: an interview left mid-way stayed 'in_progress' forever. After 20 minutes the builder could not continue,
-- and the admin could neither cancel it nor invite again (one open interview per submission).
-- pg_cron now settles interviews whose 20-minute window is over, with the same rule as a normal finish:
-- 2+ answers → completed and scored; fewer → abandoned, and the submission can be invited again.

-- The one place an interview ends. Internal: callers check access first.
create function public.settle_interview(p_interview_id uuid, p_reason text) returns public.interview_status
language plpgsql security definer set search_path = '' as $$
declare
  v public.interviews;
  v_answers int;
  v_status public.interview_status;
  v_role uuid;
begin
  select * into v from public.interviews where id = p_interview_id for update;
  if v.status <> 'in_progress' then
    return v.status; -- already finished: idempotent
  end if;
  v_role := public.submission_role_id(v.submission_id);
  select count(*) into v_answers from jsonb_array_elements(v.transcript) e where e ->> 'role' = 'candidate';
  v_status := case when v_answers >= 2 then 'completed'::public.interview_status else 'abandoned'::public.interview_status end;
  update public.interviews
     set status = v_status, ended_at = now(), turn_lock_until = null,
         last_error = case when v_status = 'abandoned' then left('Ended with fewer than 2 answers: ' || coalesce(p_reason, ''), 200) end
   where id = p_interview_id;
  if exists (select 1 from public.roles where id = v_role and status = 'closed') then
    return v_status; -- the role closed meanwhile: submissions are settled, nothing left to score
  end if;
  if v_status = 'completed' then
    update public.submissions set status = 'interviewed' where id = v.submission_id;
    insert into public.jobs (type, ref_id, role_id) values ('score_interview', p_interview_id, v_role);
    perform public.wake_worker();
  else
    update public.submissions set status = public.screened_status(v.submission_id) where id = v.submission_id and status = 'invited';
  end if;
  return v_status;
end $$;
revoke execute on function public.settle_interview(uuid, text) from public, anon, authenticated;

create or replace function public.finish_interview(p_interview_id uuid, p_reason text default 'finished') returns public.interview_status
language plpgsql security definer set search_path = '' as $$
begin
  if not (public.owns_interview(p_interview_id) or coalesce(auth.role(), '') = 'service_role') then
    raise exception 'interview not found' using errcode = 'P0002';
  end if;
  return public.settle_interview(p_interview_id, p_reason);
end $$;

-- Same 20 minutes as start_interview, append_interview_events and the `interview` function (HARD_STOP_MIN).
-- turn_lock_until: a text answer sent just before the limit may still be waiting for the interviewer's reply.
create function public.finish_expired_interviews() returns int
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_count int := 0;
begin
  for r in
    select id from public.interviews
    where status = 'in_progress' and started_at < now() - interval '20 minutes'
      and (turn_lock_until is null or turn_lock_until < now())
    for update skip locked
  loop
    begin
      perform public.settle_interview(r.id, 'time ran out');
      v_count := v_count + 1;
    exception when others then
      raise warning 'could not settle interview %: %', r.id, sqlerrm; -- one bad row must not block the rest
    end;
  end loop;
  return v_count;
end $$;
revoke execute on function public.finish_expired_interviews() from public, anon, authenticated;

select cron.schedule('forge10-expired-interviews', '* * * * *', $$ select public.finish_expired_interviews(); $$);
