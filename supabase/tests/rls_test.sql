-- RLS + guard tests. Run with `npm run test:db` (supabase test db). Needs the seed data.
begin;
create extension if not exists pgtap with schema extensions;
select plan(35);

-- ── fixtures (rolled back at the end) ──
-- a test-only admin, so the tests never collide with a real local admin account
insert into public.admin_emails (email) values ('test-admin@example.com');
insert into auth.users (id, email, aud, role) values
  ('11111111-1111-4111-8111-111111111111', 'other-co@example.com', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'test-admin@example.com', 'authenticated', 'authenticated'),
  ('33333333-3333-4333-8333-333333333333', 'sneaky@example.com', 'authenticated', 'authenticated');

-- a draft challenge on the demo draft role (as the Edge Function would write it)
insert into public.challenges (id, role_id, title, brief_md, deliverables_md)
values ('44444444-4444-4444-8444-444444444444', '00000000-0000-4000-8000-00000000a002', 'Payout recon', 'Brief', '- Repo');
update public.roles set status = 'challenge_ready' where id = '00000000-0000-4000-8000-00000000a002';

-- live counts before the tests run (local data may include more than the seed, e.g. E2E test builders)
create temp table baseline as select
  (select count(*) from public.submissions) as submissions,
  (select count(*) from public.submissions s join public.challenges c on c.id = s.challenge_id
    where c.role_id = '00000000-0000-4000-8000-00000000a001') as a001_submissions,
  (select count(*) from public.registrations where challenge_id = '00000000-0000-4000-8000-0000000c4a01') as c4a01_registrations;
grant select on baseline to anon, authenticated;

create function pg_temp.as_user(p_id uuid, p_email text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'email', p_email, 'role', 'authenticated')::text, true),
         set_config('role', 'authenticated', true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', '{"role":"anon"}', true), set_config('role', 'anon', true);
$$;

-- ── anon ──
select pg_temp.as_anon();
select is((select count(*) from public.roles), 0::bigint, 'anon cannot read roles');
select is((select count(*) from public.challenges), 1::bigint, 'anon sees the one approved challenge of a live role');
select is((select count(*) from public.companies), 1::bigint, 'anon sees companies with a live role');
select is((select count(*) from public.submissions), 0::bigint, 'anon sees no submissions');
select throws_ok($$ select * from public.admin_emails $$, '42501', null, 'anon cannot read admin_emails');

-- ── a fresh user: profile creation + no self-promotion ──
select pg_temp.as_user('33333333-3333-4333-8333-333333333333', 'sneaky@example.com');
select throws_ok($$ select public.create_profile('admin') $$, '22023', null, 'cannot choose admin at onboarding');
select is((public.create_profile('company', 'Sneaky')).role, 'company'::public.user_role, 'create_profile makes a company profile');
select is((public.create_profile('builder')).role, 'company'::public.user_role, 'create_profile is idempotent (role unchanged)');
select throws_ok($$ update public.profiles set role = 'admin' where id = auth.uid() $$, '42501', null, 'cannot promote self to admin');
select throws_ok($$ update public.profiles set role = 'builder' where id = auth.uid() $$, '42501', null, 'cannot switch own role');
select lives_ok($$ update public.profiles set full_name = 'Renamed' where id = auth.uid() $$, 'can edit own name');
select throws_ok($$ insert into public.profiles (id, role, email) values (auth.uid(), 'admin', 'sneaky@example.com') $$, '42501', null, 'cannot insert a profile directly');
select throws_ok($$ select * from public.admin_emails $$, '42501', null, 'users cannot read admin_emails');
select is(public.is_admin(), false, 'regular user is not admin');

-- ── another company owner cannot see the demo company's data ──
select pg_temp.as_user('11111111-1111-4111-8111-111111111111', 'other-co@example.com');
select public.create_profile('company');
select is((select count(*) from public.roles), 0::bigint, 'other company sees no roles');
select is((select count(*) from public.challenges where status = 'draft'), 0::bigint, 'other company sees no draft challenges');
select throws_ok($$ select public.role_funnel('00000000-0000-4000-8000-00000000a001') $$, 'P0002', null, 'other company cannot read the funnel');
select throws_ok(
  $$ insert into public.roles (company_id, title) values ('00000000-0000-4000-8000-00000000c001', 'Hijack') $$,
  '42501', null, 'cannot create a role in someone else''s company');

-- ── demo company owner ──
select pg_temp.as_user('00000000-0000-4000-8000-000000000001', 'demo-founder@example.com');
select is((select count(*) from public.roles), 2::bigint, 'owner sees both own roles');
select is((select count(*) from public.submissions), 0::bigint, 'owner sees no submissions before the shortlist is published');
select is((select count(*) from public.screenings), 0::bigint, 'owner sees no screenings before publish');
select is((public.role_funnel('00000000-0000-4000-8000-00000000a001') ->> 'submitted')::bigint, (select a001_submissions from baseline), 'owner sees funnel counts');
select throws_ok($$ update public.roles set status = 'live' where id = '00000000-0000-4000-8000-00000000a002' $$, '42501', null, 'owner cannot set role status directly');
select throws_ok($$ update public.roles set generation_status = 'generating' where id = '00000000-0000-4000-8000-00000000a002' $$, '42501', null, 'owner cannot set generation state');
select throws_ok($$ update public.roles set generation_run = gen_random_uuid() where id = '00000000-0000-4000-8000-00000000a002' $$, '42501', null, 'owner cannot hijack a generation run');
select lives_ok($$ update public.roles set title = title where id = '00000000-0000-4000-8000-00000000a002' $$, 'owner can still edit role details');
update public.challenges set title = 'Changed after approval' where role_id = '00000000-0000-4000-8000-00000000a001';
select isnt((select title from public.challenges where role_id = '00000000-0000-4000-8000-00000000a001'), 'Changed after approval', 'owner cannot edit an approved challenge');
select is((select count(*) from public.ai_logs), 0::bigint, 'owner cannot read ai_logs');
select lives_ok($$ update public.challenges set title = 'Payout reconciliation' where id = '44444444-4444-4444-8444-444444444444' $$, 'owner can edit a draft challenge');
select throws_ok($$ update public.challenges set ai_version = 'fake' where id = '44444444-4444-4444-8444-444444444444' $$, '42501', null, 'owner cannot forge ai_version');
select throws_ok($$ select public.approve_challenge('44444444-4444-4444-8444-444444444444', current_date - 1) $$, '22023', null, 'approve rejects a past deadline');
select is((public.approve_challenge('44444444-4444-4444-8444-444444444444', current_date + 10)).status, 'approved'::public.challenge_status, 'owner can approve a draft');
select is((select status from public.roles where id = '00000000-0000-4000-8000-00000000a002'), 'live'::public.role_status, 'approving sets the role live');

-- ── admin ──
select pg_temp.as_user('22222222-2222-4222-8222-222222222222', 'test-admin@example.com');
select is((public.create_profile('company')).role, 'admin'::public.user_role, 'admin email always gets the admin role');
select is((select count(*) from public.submissions), (select submissions from baseline), 'admin sees all submissions');

select * from finish();
rollback;
