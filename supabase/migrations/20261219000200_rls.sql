-- Forge10 app: row-level security, helper functions, guard triggers, RPCs, storage.
-- Summary (spec §6):
--   company owners: full access to their companies/roles/challenges; candidate data only after the
--                   role's shortlist is published (before that, counts only via role_funnel()).
--   builders:       read live challenges; read/write only their own builder row and submissions.
--   admins:         everything. Admin = auth email listed in admin_emails (locked table).

-- ── Helper functions (security definer, so policies don't recurse through RLS) ──
create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.admin_emails a
    where a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

create function public.is_admin_email(p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_emails a where a.email = lower(coalesce(p_email, '')));
$$;
revoke execute on function public.is_admin_email(text) from anon;

create function public.is_privileged() returns boolean
language sql stable set search_path = '' as $$
  -- service role (Edge Functions), migrations and definer functions bypass the guard triggers
  select coalesce(auth.role(), '') = 'service_role'
      or current_user in ('postgres', 'supabase_admin', 'service_role');
$$;

create function public.owns_company(p_company_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.companies c where c.id = p_company_id and c.owner_id = auth.uid());
$$;

create function public.owns_role(p_role_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.roles r join public.companies c on c.id = r.company_id
    where r.id = p_role_id and c.owner_id = auth.uid()
  );
$$;

create function public.role_published(p_role_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.shortlists s where s.role_id = p_role_id and s.published);
$$;

-- public visibility (definer: anon cannot read roles, so policies must not query it directly)
create function public.role_is_public(p_role_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.roles r
    where r.id = p_role_id and r.status in ('live', 'screening', 'interviewing', 'shortlisted', 'closed')
  );
$$;

create function public.company_is_public(p_company_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.roles r
    where r.company_id = p_company_id and r.status in ('live', 'screening', 'interviewing', 'shortlisted', 'closed')
  );
$$;

create function public.role_is_live(p_role_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.roles r where r.id = p_role_id and r.status = 'live');
$$;

-- role of a submission, for policies on submission-scoped tables
create function public.submission_role_id(p_submission_id uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select ch.role_id from public.submissions s join public.challenges ch on ch.id = s.challenge_id
  where s.id = p_submission_id;
$$;

create function public.owns_submission(p_submission_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.submissions s where s.id = p_submission_id and s.builder_id = auth.uid());
$$;

-- company owner may see candidate data for this submission (shortlist published)
create function public.company_can_see_submission(p_submission_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.owns_role(r) and public.role_published(r)
  from (select public.submission_role_id(p_submission_id) as r) x;
$$;

-- ── Enable RLS everywhere ──────────────────────────────────────────────
alter table public.admin_emails enable row level security;
alter table public.profiles     enable row level security;
alter table public.companies    enable row level security;
alter table public.roles        enable row level security;
alter table public.challenges   enable row level security;
alter table public.builders     enable row level security;
alter table public.submissions  enable row level security;
alter table public.screenings   enable row level security;
alter table public.interviews   enable row level security;
alter table public.shortlists   enable row level security;
alter table public.jobs         enable row level security;
alter table public.ai_logs      enable row level security;

-- admin_emails: no policies at all (locked). Also remove API grants.
revoke all on public.admin_emails from anon, authenticated;

-- ── profiles ───────────────────────────────────────────────────────────
-- Inserted only through create_profile(). Users may edit their own full_name.
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- Guard: nobody promotes themselves. role/email/id change only for admins or privileged contexts;
-- an 'admin' profile can only exist for an admin_emails address.
-- security invoker on purpose: current_user must be the caller for is_privileged() to mean anything
create function public.profiles_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE'
     and (new.role is distinct from old.role or new.email is distinct from old.email or new.id is distinct from old.id)
     and not (public.is_privileged() or public.is_admin()) then
    raise exception 'profile role and email cannot be changed' using errcode = '42501';
  end if;
  if new.role = 'admin' and not public.is_admin_email(new.email) then
    raise exception 'admin role requires an admin email' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger profiles_guard before insert or update on public.profiles
  for each row execute function public.profiles_guard();

-- Onboarding: create (or return) the caller's profile. Admin emails always get 'admin'.
create function public.create_profile(p_role public.user_role, p_full_name text default null)
returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_role public.user_role;
  v_row public.profiles;
begin
  if v_uid is null or v_email = '' then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select * into v_row from public.profiles where id = v_uid;
  if found then
    return v_row;
  end if;
  if exists (select 1 from public.admin_emails a where a.email = v_email) then
    v_role := 'admin';
  elsif p_role in ('company', 'builder') then
    v_role := p_role;
  else
    raise exception 'choose company or builder' using errcode = '22023';
  end if;
  insert into public.profiles (id, role, full_name, email)
  values (v_uid, v_role, nullif(trim(p_full_name), ''), v_email)
  returning * into v_row;
  return v_row;
end $$;
revoke execute on function public.create_profile(public.user_role, text) from anon;

-- ── companies ──────────────────────────────────────────────────────────
create policy companies_owner_all on public.companies for all to authenticated
  using (owner_id = auth.uid() or public.is_admin())
  with check (
    public.is_admin()
    or (owner_id = auth.uid()
        and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('company', 'admin')))
  );
-- public: companies that have a live (or later) role are visible on the challenge board
create policy companies_public_read on public.companies for select to anon, authenticated
  using (public.company_is_public(id));

-- ── roles ──────────────────────────────────────────────────────────────
-- Role details (problem statement, first-month work) stay private to the owner; the public board
-- reads the approved challenge instead (Week 2 adds a public view with title/company only).
create policy roles_owner_select on public.roles for select to authenticated
  using (public.owns_company(company_id) or public.is_admin());
create policy roles_owner_insert on public.roles for insert to authenticated
  with check (public.owns_company(company_id) or public.is_admin());
create policy roles_owner_update on public.roles for update to authenticated
  using (public.owns_company(company_id) or public.is_admin())
  with check (public.owns_company(company_id) or public.is_admin());
create policy roles_owner_delete on public.roles for delete to authenticated
  using ((public.owns_company(company_id) and status in ('draft', 'challenge_ready')) or public.is_admin());

-- Guard: owners never set status directly (it moves via generate-challenge / approve_challenge),
-- and cannot move a role to another company.
-- security invoker on purpose: current_user must be the caller for is_privileged() to mean anything
create function public.roles_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if public.is_privileged() or public.is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' and new.status <> 'draft' then
    raise exception 'new roles start as draft' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (new.status is distinct from old.status or new.company_id is distinct from old.company_id) then
    raise exception 'role status changes through the challenge flow' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger roles_guard before insert or update on public.roles
  for each row execute function public.roles_guard();

-- ── challenges ─────────────────────────────────────────────────────────
-- Written by the generate-challenge Edge Function (service role). Owners edit drafts only.
create policy challenges_owner_select on public.challenges for select to authenticated
  using (public.owns_role(role_id) or public.is_admin());
create policy challenges_owner_update on public.challenges for update to authenticated
  using ((public.owns_role(role_id) and status = 'draft') or public.is_admin())
  with check (public.owns_role(role_id) or public.is_admin());
create policy challenges_admin_write on public.challenges for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy challenges_public_read on public.challenges for select to anon, authenticated
  using (status = 'approved' and public.role_is_public(role_id));

-- security invoker on purpose: current_user must be the caller for is_privileged() to mean anything
create function public.challenges_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if public.is_privileged() or public.is_admin() then
    return new;
  end if;
  if new.status is distinct from old.status
     or new.ai_version is distinct from old.ai_version
     or new.approved_at is distinct from old.approved_at
     or new.role_id is distinct from old.role_id then
    raise exception 'use approve_challenge to approve' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger challenges_guard before update on public.challenges
  for each row execute function public.challenges_guard();

-- Approve the draft and set the role live (owner or admin).
create function public.approve_challenge(p_challenge_id uuid, p_deadline date default null)
returns public.challenges
language plpgsql security definer set search_path = '' as $$
declare
  v_ch public.challenges;
begin
  select * into v_ch from public.challenges where id = p_challenge_id for update;
  if not found or not (public.owns_role(v_ch.role_id) or public.is_admin()) then
    raise exception 'challenge not found' using errcode = 'P0002';
  end if;
  if v_ch.status <> 'draft' then
    raise exception 'challenge is already approved' using errcode = '22023';
  end if;
  if coalesce(trim(v_ch.title), '') = '' or coalesce(trim(v_ch.brief_md), '') = '' or coalesce(trim(v_ch.deliverables_md), '') = '' then
    raise exception 'title, brief and deliverables are required' using errcode = '22023';
  end if;
  if p_deadline is not null and p_deadline < current_date then
    raise exception 'deadline must be in the future' using errcode = '22023';
  end if;

  update public.challenges set status = 'approved', approved_at = now()
  where id = p_challenge_id returning * into v_ch;
  update public.roles set status = 'live', deadline = coalesce(p_deadline, deadline)
  where id = v_ch.role_id;
  return v_ch;
end $$;
revoke execute on function public.approve_challenge(uuid, date) from anon;

-- ── builders ───────────────────────────────────────────────────────────
create policy builders_own on public.builders for all to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (
    public.is_admin()
    or (id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'builder'))
  );
create policy builders_company_read on public.builders for select to authenticated
  using (exists (
    select 1 from public.submissions s
    where s.builder_id = builders.id and public.company_can_see_submission(s.id)
  ));

-- ── submissions ────────────────────────────────────────────────────────
create policy submissions_builder_select on public.submissions for select to authenticated
  using (builder_id = auth.uid() or public.is_admin() or public.company_can_see_submission(id));
create policy submissions_builder_insert on public.submissions for insert to authenticated
  with check (
    builder_id = auth.uid()
    and consent_at is not null
    and status = 'submitted'
    and exists (
      select 1 from public.challenges ch
      where ch.id = challenge_id and ch.status = 'approved' and public.role_is_live(ch.role_id)
    )
  );
create policy submissions_admin_write on public.submissions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ── screenings / interviews (AI output: admin + published-shortlist owners; builder sees own interview) ──
create policy screenings_read on public.screenings for select to authenticated
  using (public.is_admin() or public.company_can_see_submission(submission_id));
create policy screenings_admin_write on public.screenings for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy interviews_read on public.interviews for select to authenticated
  using (public.is_admin() or public.owns_submission(submission_id) or public.company_can_see_submission(submission_id));
create policy interviews_admin_write on public.interviews for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ── shortlists ─────────────────────────────────────────────────────────
create policy shortlists_read on public.shortlists for select to authenticated
  using (public.is_admin() or (published and public.owns_role(role_id)));
create policy shortlists_admin_write on public.shortlists for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ── jobs / ai_logs (written by service role only; admins read) ────────
create policy jobs_admin_read on public.jobs for select to authenticated using (public.is_admin());
create policy ai_logs_admin_read on public.ai_logs for select to authenticated using (public.is_admin());

-- ── Funnel counts: what a company sees before its shortlist is published ──
create function public.role_funnel(p_role_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v jsonb;
begin
  if not (public.owns_role(p_role_id) or public.is_admin()) then
    raise exception 'role not found' using errcode = 'P0002';
  end if;
  select jsonb_build_object(
    'submitted',   count(*),
    'screened',    count(*) filter (where s.status in ('screened', 'invited', 'interviewed', 'shortlisted', 'rejected', 'flagged')),
    'interviewed', count(*) filter (where s.status in ('interviewed', 'shortlisted')),
    'shortlisted', count(*) filter (where s.status = 'shortlisted')
  ) into v
  from public.submissions s join public.challenges ch on ch.id = s.challenge_id
  where ch.role_id = p_role_id;
  return v;
end $$;
revoke execute on function public.role_funnel(uuid) from anon;

-- ── Storage: private resumes bucket. Path convention: <builder uid>/<submission or file>.pdf ──
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('resumes', 'resumes', false, 5242880, array['application/pdf'])
on conflict (id) do nothing;

create policy resumes_builder_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);
create policy resumes_builder_rw on storage.objects for select to authenticated
  using (bucket_id = 'resumes' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
create policy resumes_builder_update on storage.objects for update to authenticated
  using (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);
create policy resumes_builder_delete on storage.objects for delete to authenticated
  using (bucket_id = 'resumes' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
-- Companies get signed URLs from an Edge Function (Week 4) after the shortlist is published.
