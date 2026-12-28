-- The challenge text while the AI is still writing it, so the page can show it live.
-- Written only by generate-challenge (service role) and cleared when the run ends.
alter table public.roles add column generation_preview text check (char_length(generation_preview) <= 20000);

create or replace function public.roles_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if public.is_privileged() or public.is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' and (new.status <> 'draft' or new.generation_status is not null or new.generation_run is not null
                           or new.generation_preview is not null) then
    raise exception 'new roles start as draft' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (
    new.status is distinct from old.status or new.company_id is distinct from old.company_id
    or new.generation_status is distinct from old.generation_status
    or new.generation_error is distinct from old.generation_error
    or new.generation_started_at is distinct from old.generation_started_at
    or new.generation_run is distinct from old.generation_run
    or new.generation_preview is distinct from old.generation_preview
  ) then
    raise exception 'role status changes through the challenge flow' using errcode = '42501';
  end if;
  return new;
end $$;
