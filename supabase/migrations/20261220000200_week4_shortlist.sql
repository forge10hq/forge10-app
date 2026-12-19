-- Week 4: shortlist report, publish gate, builder feedback (spec §8.5, §9, §11 Week 4).
--
-- Flow (admin only): build_shortlist(role) queues a build_report job → the worker ranks by the scoring formula,
-- the Report Writer adds per-candidate lines, and a write_feedback job drafts feedback for every screened builder.
-- publish_shortlist(role) → the company sees names and details of the RANKED candidates only.
-- close_role(role) → builders see their own feedback (strengths + one improvement, never scores).

-- ── shortlists: who published, when, which model, last failure ─────────
alter table public.shortlists
  add column published_at timestamptz,
  add column published_by uuid references public.profiles (id) on delete set null,
  add column model text,
  add column last_error text,
  add column version int not null default 0;

-- ── builder feedback ─────────────────────────────────────────────────────
create table public.feedback (
  submission_id uuid primary key references public.submissions (id) on delete cascade,
  strengths text[] not null,
  improvement text not null,
  model text,
  created_at timestamptz not null default now(),
  released_at timestamptz
);
alter table public.feedback enable row level security;
-- Admins read and edit drafts; builders read only through my_feedback() (released + role closed); companies never.
create policy feedback_admin_all on public.feedback for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
revoke all on public.feedback from anon;

-- ── companies see only the candidates on their published shortlist ─────
-- (before Week 4 a published shortlist opened every submission of the role)
create or replace function public.company_can_see_submission(p_submission_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.owns_role(x.r) and public.role_published(x.r)
         and exists (select 1 from public.submissions s where s.id = p_submission_id and s.status = 'shortlisted')
  from (select public.submission_role_id(p_submission_id) as r) x;
$$;

-- "couldn't explain their own code": a completed interview with understanding_of_own_code under 40
-- (same threshold as FLAG_UNDERSTANDING in supabase/functions/_shared/report.ts)
create function public.interview_flagged(p_submission_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select (i.scores ->> 'understanding_of_own_code')::int < 40
    from public.interviews i
    where i.submission_id = p_submission_id and i.status = 'completed' and i.scores ? 'understanding_of_own_code'
    order by i.ended_at desc nulls last limit 1
  ), false);
$$;
revoke execute on function public.interview_flagged(uuid) from public, anon;

-- ── funnel: + flagged; the worker (service role) may read it for the report ──
create or replace function public.role_funnel(p_role_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v jsonb;
begin
  if not (public.owns_role(p_role_id) or public.is_admin() or coalesce(auth.role(), '') = 'service_role') then
    raise exception 'role not found' using errcode = 'P0002';
  end if;
  select jsonb_build_object(
    'registered',  (select count(*) from public.registrations g join public.challenges ch on ch.id = g.challenge_id where ch.role_id = p_role_id),
    'submitted',   count(*),
    'screened',    count(*) filter (where s.status in ('screened', 'invited', 'interviewed', 'shortlisted', 'rejected', 'flagged')),
    'invited',     count(*) filter (where s.status in ('invited', 'interviewed', 'shortlisted')
                                     or exists (select 1 from public.interviews i where i.submission_id = s.id)),
    'interviewed', count(*) filter (where exists (select 1 from public.interviews i where i.submission_id = s.id and i.status = 'completed')),
    'shortlisted', count(*) filter (where s.status = 'shortlisted'),
    'flagged',     count(*) filter (where public.interview_flagged(s.id))
  ) into v
  from public.submissions s join public.challenges ch on ch.id = s.challenge_id
  where ch.role_id = p_role_id;
  return v;
end $$;

-- ── admin: build / publish / unpublish / close ───────────────────────────
create function public.report_in_progress(p_role_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.jobs j
    where j.role_id = p_role_id and j.type in ('build_report', 'write_feedback') and j.status in ('queued', 'running')
  );
$$;
revoke execute on function public.report_in_progress(uuid) from public, anon;

create function public.build_shortlist(p_role_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if not exists (select 1 from public.roles where id = p_role_id) then
    raise exception 'role not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.shortlists where role_id = p_role_id and published) then
    raise exception 'Unpublish the shortlist before rebuilding it.' using errcode = '22023';
  end if;
  if public.report_in_progress(p_role_id) then
    return 'already building';
  end if;
  if not exists (
    select 1 from public.interviews i
    join public.submissions s on s.id = i.submission_id
    join public.challenges ch on ch.id = s.challenge_id
    where ch.role_id = p_role_id and i.status = 'completed' and i.scores ? 'interview'
  ) then
    raise exception 'No candidate has a scored interview yet.' using errcode = '22023';
  end if;
  update public.shortlists set last_error = null where role_id = p_role_id;
  insert into public.jobs (type, ref_id, role_id) values ('build_report', p_role_id, p_role_id);
  perform public.wake_worker();
  return 'queued';
end $$;
revoke execute on function public.build_shortlist(uuid) from public, anon;

create function public.publish_shortlist(p_role_id uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v public.shortlists;
  v_n int;
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  select * into v from public.shortlists where role_id = p_role_id;
  if not found or jsonb_array_length(v.ranking) = 0 then
    raise exception 'Build the report first.' using errcode = '22023';
  end if;
  if public.report_in_progress(p_role_id) then
    raise exception 'The report is still being written. Try again in a minute.' using errcode = '22023';
  end if;
  update public.shortlists
     set published = true, published_at = now(), published_by = auth.uid()
   where role_id = p_role_id;
  update public.submissions set status = 'shortlisted'
   where id in (select (e ->> 'submission_id')::uuid from jsonb_array_elements(v.ranking) e);
  get diagnostics v_n = row_count;
  update public.roles set status = 'shortlisted' where id = p_role_id and status <> 'closed';
  return v_n;
end $$;
revoke execute on function public.publish_shortlist(uuid) from public, anon;

create function public.unpublish_shortlist(p_role_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if exists (select 1 from public.roles where id = p_role_id and status = 'closed') then
    raise exception 'This role is closed; its shortlist stays published.' using errcode = '22023';
  end if;
  update public.shortlists set published = false, published_at = null, published_by = null where role_id = p_role_id;
  update public.submissions s set status = 'interviewed'
    from public.challenges ch
   where ch.id = s.challenge_id and ch.role_id = p_role_id and s.status = 'shortlisted';
  update public.roles set status = 'interviewing' where id = p_role_id and status = 'shortlisted';
end $$;
revoke execute on function public.unpublish_shortlist(uuid) from public, anon;

-- Close the role: release feedback to every builder who has it, and settle everyone not shortlisted.
create function public.close_role(p_role_id uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_n int;
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if not public.role_published(p_role_id) then
    raise exception 'Publish the shortlist before closing the role.' using errcode = '22023';
  end if;
  if public.report_in_progress(p_role_id) then
    raise exception 'Feedback is still being written. Try again in a minute.' using errcode = '22023';
  end if;
  update public.roles set status = 'closed' where id = p_role_id;
  update public.feedback f set released_at = now()
    from public.submissions s join public.challenges ch on ch.id = s.challenge_id
   where f.submission_id = s.id and ch.role_id = p_role_id and f.released_at is null;
  get diagnostics v_n = row_count;
  update public.submissions s set status = 'rejected'
    from public.challenges ch
   where ch.id = s.challenge_id and ch.role_id = p_role_id
     and s.status in ('screened', 'invited', 'interviewed', 'flagged');
  update public.interviews i set status = 'abandoned', last_error = 'The role closed before the interview.'
    from public.submissions s join public.challenges ch on ch.id = s.challenge_id
   where i.submission_id = s.id and ch.role_id = p_role_id and i.status = 'scheduled';
  return v_n;
end $$;
revoke execute on function public.close_role(uuid) from public, anon;

-- ── builder: own feedback, only after the role closes. Never scores. ─────
create function public.my_feedback() returns table (
  submission_id uuid, challenge_id uuid, strengths text[], improvement text, released_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select f.submission_id, s.challenge_id, f.strengths, f.improvement, f.released_at
  from public.feedback f
  join public.submissions s on s.id = f.submission_id
  join public.challenges ch on ch.id = s.challenge_id
  join public.roles r on r.id = ch.role_id
  where s.builder_id = auth.uid() and f.released_at is not null and r.status = 'closed';
$$;
revoke execute on function public.my_feedback() from public, anon;
