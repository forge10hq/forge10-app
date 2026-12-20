-- Challenge generation runs in the background (generate-challenge answers 202 at once), so the role
-- carries its state: the UI polls it, and a failed run is recorded instead of silently lost.
--   generation_status: null (idle) | 'generating' | 'failed'
--   generation_run:    id of the current run; a superseded run (user pressed Retry) never writes.
alter table public.roles
  add column generation_status text check (generation_status in ('generating', 'failed')),
  add column generation_error text check (char_length(generation_error) <= 300),
  add column generation_started_at timestamptz,
  add column generation_run uuid;

-- Owners never write generation state; only the Edge Function (service role) does.
create or replace function public.roles_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if public.is_privileged() or public.is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' and (new.status <> 'draft' or new.generation_status is not null or new.generation_run is not null) then
    raise exception 'new roles start as draft' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (
    new.status is distinct from old.status or new.company_id is distinct from old.company_id
    or new.generation_status is distinct from old.generation_status
    or new.generation_error is distinct from old.generation_error
    or new.generation_started_at is distinct from old.generation_started_at
    or new.generation_run is distinct from old.generation_run
  ) then
    raise exception 'role status changes through the challenge flow' using errcode = '42501';
  end if;
  return new;
end $$;
