-- One-time, for databases seeded before 2026-12-28 (hosted): give the demo company owner an address that receives
-- email, so its magic link works. Links arrive in the forge10hq@gmail.com inbox. Safe to run twice.
-- Hosted (ask before running): npx supabase db query --remote --file supabase/setup/demo_owner_email.sql
do $$
declare
  v_id constant uuid := '00000000-0000-4000-8000-000000000001';
  v_old constant text := 'demo-founder@example.com';
  v_new constant text := 'forge10hq+demo@gmail.com';
begin
  if not exists (select 1 from auth.users where id = v_id and email in (v_old, v_new)) then
    raise exception 'demo owner not found: nothing changed';
  end if;
  update auth.users set email = v_new, updated_at = now() where id = v_id;
  update auth.identities set identity_data = identity_data || jsonb_build_object('email', v_new), updated_at = now()
   where user_id = v_id and provider = 'email';
  update public.profiles set email = v_new where id = v_id;
end $$;
