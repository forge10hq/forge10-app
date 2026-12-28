-- Interview guest links: an admin-made link that opens one builder's AI interview without a sign-in email.
-- Only a SHA-256 hash of the token is stored; the token itself is returned once, to the admin who made it.
-- The `guest` Edge Function (service role) is the only reader of this table.

create table public.interview_guest_links (
  id uuid primary key default gen_random_uuid(),
  interview_id uuid not null references public.interviews (id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  last_used_at timestamptz,
  use_count int not null default 0
);
create index interview_guest_links_interview_idx on public.interview_guest_links (interview_id);
alter table public.interview_guest_links enable row level security;
-- no policies: anon and signed-in users cannot read or write it
revoke all on public.interview_guest_links from anon, authenticated;

-- Admin: make a guest link for a builder's interview that has not finished. Returns the raw token (43 chars,
-- URL-safe). Reusable until it expires or is revoked; the invite is kept open at least as long as the link.
create function public.create_guest_link(p_interview_id uuid, p_days int default 7) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_status public.interview_status;
  v_role public.user_role;
  v_token text;
  v_expires timestamptz;
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if p_days is null or p_days not between 1 and 14 then
    raise exception 'a guest link lasts 1 to 14 days' using errcode = '22023';
  end if;
  select i.status, p.role into v_status, v_role
    from public.interviews i
    join public.submissions s on s.id = i.submission_id
    join public.profiles p on p.id = s.builder_id
   where i.id = p_interview_id
     for update of i;
  if v_status is null then
    raise exception 'interview not found' using errcode = 'P0002';
  end if;
  if v_role <> 'builder' then
    raise exception 'guest links are only for builder accounts' using errcode = '22023';
  end if;
  if v_status not in ('scheduled', 'in_progress') then
    raise exception 'this interview has already finished' using errcode = '22023';
  end if;

  v_token := rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
  v_expires := now() + make_interval(days => p_days);
  update public.interviews set expires_at = v_expires
   where id = p_interview_id and status = 'scheduled' and expires_at is not null and expires_at < v_expires;
  insert into public.interview_guest_links (interview_id, token_hash, expires_at, created_by)
  values (p_interview_id, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), v_expires, auth.uid());
  return v_token;
end $$;
revoke execute on function public.create_guest_link(uuid, int) from public, anon;
grant execute on function public.create_guest_link(uuid, int) to authenticated;

-- Admin: stop every guest link of an interview from working. Returns how many were revoked.
create function public.revoke_guest_links(p_interview_id uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_count int;
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  update public.interview_guest_links set revoked_at = now()
   where interview_id = p_interview_id and revoked_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke execute on function public.revoke_guest_links(uuid) from public, anon;
grant execute on function public.revoke_guest_links(uuid) to authenticated;
