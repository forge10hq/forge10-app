-- Week 2: builder side (registrations, public challenge board, submissions) and the AI screening
-- queue (jobs worker, progress, score overrides).

-- ── Helpers ────────────────────────────────────────────────────────────
-- A challenge accepts registrations/submissions: approved, role live, deadline not passed (IST).
create function public.challenge_open(p_challenge_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.challenges ch join public.roles r on r.id = ch.role_id
    where ch.id = p_challenge_id
      and ch.status = 'approved'
      and r.status = 'live'
      and (r.deadline is null or r.deadline >= (now() at time zone 'Asia/Kolkata')::date)
  );
$$;

-- ── Registrations ("registered" in the funnel = builder clicked Start) ──
create table public.registrations (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  builder_id uuid not null references public.builders (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (challenge_id, builder_id)
);
create index registrations_challenge_idx on public.registrations (challenge_id);
alter table public.registrations enable row level security;

create policy registrations_own_read on public.registrations for select to authenticated
  using (builder_id = auth.uid() or public.is_admin());
create policy registrations_own_insert on public.registrations for insert to authenticated
  with check (builder_id = auth.uid() and public.challenge_open(challenge_id));
create policy registrations_admin_write on public.registrations for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ── Public challenge board (safe columns only; never the role's private problem statement) ──
create function public.public_challenges()
returns table (
  id uuid, title text, time_limit_hours int, approved_at timestamptz,
  role_title text, level text, location_type text, stack text[], must_have_skills text[],
  deadline date, company_name text
)
language sql stable security definer set search_path = '' as $$
  select ch.id, ch.title, ch.time_limit_hours, ch.approved_at,
         r.title, r.level, r.location_type, r.stack, r.must_have_skills, r.deadline, c.name
  from public.challenges ch
  join public.roles r on r.id = ch.role_id
  join public.companies c on c.id = r.company_id
  where ch.status = 'approved' and r.status = 'live'
    and (r.deadline is null or r.deadline >= (now() at time zone 'Asia/Kolkata')::date)
  order by r.deadline nulls last, ch.approved_at desc;
$$;

create function public.public_challenge(p_id uuid)
returns table (
  id uuid, title text, brief_md text, deliverables_md text, starter_notes_md text, time_limit_hours int,
  role_title text, level text, location_type text, stack text[], must_have_skills text[], nice_to_have text[],
  deadline date, company_name text, company_website text, company_about text, is_open boolean
)
language sql stable security definer set search_path = '' as $$
  select ch.id, ch.title, ch.brief_md, ch.deliverables_md, ch.starter_notes_md, ch.time_limit_hours,
         r.title, r.level, r.location_type, r.stack, r.must_have_skills, r.nice_to_have,
         r.deadline, c.name, c.website, c.about, public.challenge_open(ch.id)
  from public.challenges ch
  join public.roles r on r.id = ch.role_id
  join public.companies c on c.id = r.company_id
  where ch.id = p_id and ch.status = 'approved'
    and r.status in ('live', 'screening', 'interviewing', 'shortlisted', 'closed');
$$;
grant execute on function public.public_challenges() to anon, authenticated;
grant execute on function public.public_challenge(uuid) to anon, authenticated;

-- ── Submissions: must be registered, challenge open; builders edit only while 'submitted' ──
drop policy submissions_builder_insert on public.submissions;
create policy submissions_builder_insert on public.submissions for insert to authenticated
  with check (
    builder_id = auth.uid()
    and consent_at is not null
    and status = 'submitted'
    and (resume_path is null or resume_path like auth.uid()::text || '/%')
    and public.challenge_open(challenge_id)
    and exists (select 1 from public.registrations g where g.challenge_id = submissions.challenge_id and g.builder_id = auth.uid())
  );
create policy submissions_builder_update on public.submissions for update to authenticated
  using (builder_id = auth.uid() and status = 'submitted' and public.challenge_open(challenge_id))
  with check (
    builder_id = auth.uid() and status = 'submitted'
    and (resume_path is null or resume_path like auth.uid()::text || '/%')
  );

-- security invoker on purpose (see is_privileged)
create function public.submissions_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if public.is_privileged() or public.is_admin() then
    return new;
  end if;
  if new.status is distinct from old.status or new.challenge_id is distinct from old.challenge_id
     or new.builder_id is distinct from old.builder_id or new.consent_at is distinct from old.consent_at
     or new.created_at is distinct from old.created_at then
    raise exception 'only the repo, resume and notes can be changed' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger submissions_guard before update on public.submissions
  for each row execute function public.submissions_guard();

-- ── Fix: builders must never see interview scores. Week 3 adds a builder-safe view of their own interview. ──
drop policy interviews_read on public.interviews;
create policy interviews_read on public.interviews for select to authenticated
  using (public.is_admin() or public.company_can_see_submission(submission_id));

-- ── Screenings: what the code screener actually read, and how much was redacted ──
alter table public.screenings
  add column repo_manifest jsonb,         -- { sha, files: [{path,bytes}], skipped: [{path,reason}], truncated }
  add column resume_redactions int,
  add column updated_at timestamptz not null default now();

-- ── Jobs: backoff, per-role batches ────────────────────────────────────
alter table public.jobs
  add column role_id uuid references public.roles (id) on delete cascade,
  add column batch_id uuid,
  add column run_after timestamptz not null default now(),
  add column started_at timestamptz;
create index jobs_queue_idx on public.jobs (status, run_after);
create index jobs_role_batch_idx on public.jobs (role_id, batch_id);

-- Claim the next due job. Global one-at-a-time: refuses while another job is running.
-- Jobs stuck in 'running' for 10+ minutes are requeued (or failed after 3 attempts).
create function public.claim_next_job() returns setof public.jobs
language plpgsql security definer set search_path = '' as $$
declare
  v public.jobs;
begin
  perform pg_advisory_xact_lock(hashtext('forge10.jobs'));
  update public.jobs
     set status = case when attempts >= 3 then 'failed'::public.job_status else 'queued'::public.job_status end,
         run_after = now(),
         last_error = 'Worker stopped mid-job; requeued.'
   where status = 'running' and updated_at < now() - interval '10 minutes';
  if exists (select 1 from public.jobs where status = 'running') then
    return;
  end if;
  select * into v from public.jobs
   where status = 'queued' and run_after <= now()
   order by run_after, created_at
   limit 1 for update skip locked;
  if not found then
    return;
  end if;
  update public.jobs set status = 'running', attempts = attempts + 1, started_at = now()
   where id = v.id returning * into v;
  return next v;
end $$;
revoke execute on function public.claim_next_job() from public, anon, authenticated;

-- Wake the worker (async HTTP via pg_net). URL + secret live in Vault, set by supabase/setup/worker_cron.sql.
create extension if not exists pg_net with schema extensions;

create function public.wake_worker() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'forge10_worker_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'forge10_worker_secret';
  if v_url is null or v_secret is null then
    return; -- worker not configured in this environment
  end if;
  if not exists (select 1 from public.jobs where status = 'queued' and run_after <= now()) then
    return;
  end if;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('content-type', 'application/json', 'x-worker-secret', v_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 5000
  );
end $$;
revoke execute on function public.wake_worker() from public, anon, authenticated;

-- Admin: queue screening for every 'submitted' submission of a role (one batch). Returns the batch id.
create function public.enqueue_screening(p_role_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_batch uuid := gen_random_uuid();
  v_count int;
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  with picked as (
    select s.id from public.submissions s join public.challenges ch on ch.id = s.challenge_id
    where ch.role_id = p_role_id and s.status = 'submitted'
      and not exists (select 1 from public.jobs j where j.ref_id = s.id and j.type = 'screen' and j.status in ('queued', 'running'))
    for update of s
  ), queued as (
    insert into public.jobs (type, ref_id, role_id, batch_id)
    select 'screen', id, p_role_id, v_batch from picked
    returning ref_id
  )
  update public.submissions set status = 'screening' where id in (select ref_id from queued);
  get diagnostics v_count = row_count;
  if v_count > 0 then
    perform public.wake_worker();
  end if;
  return jsonb_build_object('batch_id', case when v_count > 0 then v_batch end, 'queued', v_count);
end $$;
revoke execute on function public.enqueue_screening(uuid) from anon;

-- Admin: re-run screening for one submission (any status except mid-screening).
create function public.rescreen_submission(p_submission_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_role uuid := public.submission_role_id(p_submission_id);
  v_batch uuid := gen_random_uuid();
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if v_role is null then
    raise exception 'submission not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.jobs where ref_id = p_submission_id and type = 'screen' and status in ('queued', 'running')) then
    raise exception 'this submission is already being screened' using errcode = '22023';
  end if;
  insert into public.jobs (type, ref_id, role_id, batch_id) values ('screen', p_submission_id, v_role, v_batch);
  update public.submissions set status = 'screening' where id = p_submission_id;
  perform public.wake_worker();
  return jsonb_build_object('batch_id', v_batch, 'queued', 1);
end $$;
revoke execute on function public.rescreen_submission(uuid) from anon;

-- Admin: progress of the latest screening batch for a role ("Screening 12 / 41").
create function public.screening_progress(p_role_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_batch uuid;
  v jsonb;
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  select batch_id into v_batch from public.jobs
   where role_id = p_role_id and type = 'screen' and batch_id is not null
   order by created_at desc limit 1;
  if v_batch is null then
    return jsonb_build_object('total', 0, 'done', 0, 'failed', 0, 'queued', 0, 'running', 0);
  end if;
  select jsonb_build_object(
    'batch_id', v_batch,
    'total',   count(*),
    'done',    count(*) filter (where status = 'done'),
    'failed',  count(*) filter (where status = 'failed'),
    'queued',  count(*) filter (where status = 'queued'),
    'running', count(*) filter (where status = 'running'),
    'current', (array_agg(ref_id) filter (where status = 'running'))[1],
    'next_run_after', min(run_after) filter (where status = 'queued'),
    'errors', coalesce(jsonb_agg(jsonb_build_object('submission_id', ref_id, 'error', last_error)) filter (where status = 'failed'), '[]'::jsonb)
  ) into v
  from public.jobs where batch_id = v_batch;
  return v;
end $$;
revoke execute on function public.screening_progress(uuid) from anon;

-- ── Score overrides (audit trail; the AI's original scores stay in screenings) ──
create table public.score_overrides (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions (id) on delete cascade,
  field text not null check (field in ('code_quality', 'problem_solving', 'tests_docs', 'interview')),
  old_value int check (old_value between 0 and 100),
  new_value int not null check (new_value between 0 and 100),
  reason text not null check (char_length(trim(reason)) between 10 and 1000),
  admin_id uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);
create index score_overrides_submission_idx on public.score_overrides (submission_id, field, created_at desc);
alter table public.score_overrides enable row level security;
create policy score_overrides_admin_read on public.score_overrides for select to authenticated using (public.is_admin());
-- writes only through override_score()

-- Code scores with the latest override per field applied.
create function public.effective_code_scores(p_submission_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(sc.code_scores, '{}'::jsonb) || coalesce((
    select jsonb_object_agg(o.field, o.new_value)
    from (
      select distinct on (field) field, new_value from public.score_overrides
      where submission_id = p_submission_id and field in ('code_quality', 'problem_solving', 'tests_docs')
      order by field, created_at desc
    ) o
  ), '{}'::jsonb)
  from public.screenings sc where sc.submission_id = p_submission_id
  -- note: is_privileged() is always true inside a definer function, so check the service role by name
  and (public.is_admin() or public.company_can_see_submission(p_submission_id) or coalesce(auth.role(), '') = 'service_role');
$$;

create function public.override_score(p_submission_id uuid, p_field text, p_value int, p_reason text)
returns public.score_overrides
language plpgsql security definer set search_path = '' as $$
declare
  v_old int;
  v_row public.score_overrides;
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if p_field not in ('code_quality', 'problem_solving', 'tests_docs') then
    raise exception 'unknown score field' using errcode = '22023';
  end if;
  if p_value is null or p_value < 0 or p_value > 100 then
    raise exception 'score must be 0 to 100' using errcode = '22023';
  end if;
  if char_length(trim(coalesce(p_reason, ''))) < 10 then
    raise exception 'write a reason of at least 10 characters' using errcode = '22023';
  end if;
  v_old := (public.effective_code_scores(p_submission_id) ->> p_field)::int;
  if v_old is null and not exists (select 1 from public.screenings where submission_id = p_submission_id) then
    raise exception 'this submission has not been screened yet' using errcode = '22023';
  end if;
  insert into public.score_overrides (submission_id, field, old_value, new_value, reason, admin_id)
  values (p_submission_id, p_field, v_old, p_value, trim(p_reason), auth.uid())
  returning * into v_row;
  return v_row;
end $$;
revoke execute on function public.override_score(uuid, text, int, text) from anon;

-- ── Funnel now counts registrations ────────────────────────────────────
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
    'interviewed', count(*) filter (where s.status in ('interviewed', 'shortlisted')),
    'shortlisted', count(*) filter (where s.status = 'shortlisted')
  ) into v
  from public.submissions s join public.challenges ch on ch.id = s.challenge_id
  where ch.role_id = p_role_id;
  return v;
end $$;

-- ── Cron: poke the worker every minute (no-op until Vault holds the URL + secret) ──
create extension if not exists pg_cron;
select cron.schedule('forge10-worker', '* * * * *', $$ select public.wake_worker(); $$);
