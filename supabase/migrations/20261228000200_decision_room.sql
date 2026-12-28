-- Decision room: the role's owner marks each shortlisted candidate (call / maybe / pass), keeps a private
-- note and can request an intro. A candidate's email is shown only if they opted in when submitting;
-- otherwise the request is recorded and Forge10 makes the introduction by hand.

alter table public.submissions add column contact_consent boolean not null default false;

create table public.shortlist_decisions (
  submission_id uuid primary key references public.submissions (id) on delete cascade,
  role_id uuid not null references public.roles (id) on delete cascade,
  decision text check (decision in ('call', 'maybe', 'pass')),
  note text not null default '' check (char_length(note) <= 2000),
  intro_requested_at timestamptz,
  updated_at timestamptz not null default now()
);
create index shortlist_decisions_role on public.shortlist_decisions (role_id);
-- No policies: reached only through the functions below. Builders can never see a decision.
alter table public.shortlist_decisions enable row level security;
revoke all on public.shortlist_decisions from anon, authenticated;

create function public.shortlist_room(p_role_id uuid)
returns table (submission_id uuid, decision text, note text, intro_requested_at timestamptz, email text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.owns_role(p_role_id) or public.is_admin()) then
    raise exception 'role not found' using errcode = 'P0002';
  end if;
  return query
    select d.submission_id, d.decision, d.note, d.intro_requested_at,
           case when d.intro_requested_at is not null and s.contact_consent then p.email end
    from public.shortlist_decisions d
    join public.submissions s on s.id = d.submission_id
    join public.profiles p on p.id = s.builder_id
    where d.role_id = p_role_id and (public.is_admin() or public.company_can_see_submission(d.submission_id));
end $$;

create function public.save_decision(p_submission_id uuid, p_decision text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.company_can_see_submission(p_submission_id) then
    raise exception 'candidate not found' using errcode = 'P0002';
  end if;
  insert into public.shortlist_decisions as d (submission_id, role_id, decision, note)
  values (p_submission_id, public.submission_role_id(p_submission_id), nullif(p_decision, ''), coalesce(p_note, ''))
  on conflict (submission_id) do update set decision = excluded.decision, note = excluded.note, updated_at = now();
end $$;

create function public.request_intro(p_submission_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_at timestamptz;
begin
  if not public.company_can_see_submission(p_submission_id) then
    raise exception 'candidate not found' using errcode = 'P0002';
  end if;
  insert into public.shortlist_decisions as d (submission_id, role_id, intro_requested_at)
  values (p_submission_id, public.submission_role_id(p_submission_id), now())
  on conflict (submission_id) do update
    set intro_requested_at = coalesce(d.intro_requested_at, now()), updated_at = now()
  returning d.intro_requested_at into v_at;
  return (
    select jsonb_build_object('intro_requested_at', v_at, 'email', case when s.contact_consent then p.email end)
    from public.submissions s join public.profiles p on p.id = s.builder_id
    where s.id = p_submission_id
  );
end $$;

revoke execute on function public.shortlist_room(uuid), public.save_decision(uuid, text, text), public.request_intro(uuid) from public, anon;
grant execute on function public.shortlist_room(uuid), public.save_decision(uuid, text, text), public.request_intro(uuid) to authenticated;
