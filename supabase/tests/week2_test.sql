-- Week 2 access rules: registrations, submissions, resumes, scores, queue and overrides.
-- Run against the seeded DB; everything rolls back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(34);

-- fixtures
-- a test-only admin, so the tests never collide with a real local admin account
insert into public.admin_emails (email) values ('test-admin@example.com');
insert into auth.users (id, email, aud, role) values
  ('55555555-5555-4555-8555-555555555555', 'new-builder@example.com', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'test-admin@example.com', 'authenticated', 'authenticated');
insert into public.profiles (id, role, email) values
  ('55555555-5555-4555-8555-555555555555', 'builder', 'new-builder@example.com'),
  ('22222222-2222-4222-8222-222222222222', 'admin', 'test-admin@example.com');
insert into public.builders (id, full_name, github_username) values
  ('55555555-5555-4555-8555-555555555555', 'New Builder', 'new-builder-demo');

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
create function pg_temp.as_postgres() returns void language sql as $$
  select set_config('request.jwt.claims', '', true), set_config('role', 'postgres', true);
$$;

-- ── anon: public board ──
select pg_temp.as_anon();
select is((select count(*) from public.public_challenges()), 1::bigint, 'anon sees the one open challenge on the board');
select is((select count(*) from public.public_challenge('00000000-0000-4000-8000-0000000c4a01')), 1::bigint, 'anon can open the challenge detail');
select is((select count(*) from public.registrations), 0::bigint, 'anon sees no registrations');
select throws_ok($$ select public.enqueue_screening('00000000-0000-4000-8000-00000000a001') $$, '42501', null, 'anon cannot enqueue');

-- ── seeded builder (Ananya): own data only, no scores at all ──
select pg_temp.as_user('00000000-0000-4000-8000-0000000b0001', 'ananya-r-demo@example.com');
select is((select count(*) from public.submissions), 1::bigint, 'builder sees only their own submission');
select is((select count(*) from public.builders), 1::bigint, 'builder sees only their own builder row');
select is((select count(*) from public.screenings), 0::bigint, 'builder sees no screenings (no scores)');
select is((select count(*) from public.interviews), 0::bigint, 'builder sees no interview rows, not even their own');
select is((select count(*) from public.score_overrides), 0::bigint, 'builder sees no score overrides');
select is((select count(*) from public.jobs), 0::bigint, 'builder sees no jobs');
select is(public.effective_code_scores('00000000-0000-4000-8000-0000000f0001'), null, 'builder cannot read effective scores');
select throws_ok($$ select public.screening_progress('00000000-0000-4000-8000-00000000a001') $$, '42501', null, 'builder cannot read screening progress');
select throws_ok($$ select public.override_score('00000000-0000-4000-8000-0000000f0001', 'code_quality', 100, 'I deserve full marks here') $$, '42501', null, 'builder cannot override scores');
select throws_ok($$ select * from public.claim_next_job() $$, '42501', null, 'builder cannot claim jobs');

-- ── new builder: register → submit → edit ──
select pg_temp.as_user('55555555-5555-4555-8555-555555555555', 'new-builder@example.com');
select is((select count(*) from public.registrations), 0::bigint, 'new builder cannot see other builders'' registrations');
select throws_ok(
  $$ insert into public.submissions (challenge_id, builder_id, repo_url, consent_at)
     values ('00000000-0000-4000-8000-0000000c4a01', auth.uid(), 'https://github.com/new-builder-demo/slot-booker', now()) $$,
  '42501', null, 'cannot submit without registering first');
select lives_ok(
  $$ insert into public.registrations (challenge_id, builder_id) values ('00000000-0000-4000-8000-0000000c4a01', auth.uid()) $$,
  'builder can register (Start) on an open challenge');
select throws_ok(
  $$ insert into public.registrations (challenge_id, builder_id) values ('00000000-0000-4000-8000-0000000c4a01', '00000000-0000-4000-8000-0000000b0002') $$,
  '42501', null, 'cannot register someone else');
select throws_ok(
  $$ insert into public.submissions (challenge_id, builder_id, repo_url, consent_at, resume_path)
     values ('00000000-0000-4000-8000-0000000c4a01', auth.uid(), 'https://github.com/new-builder-demo/slot-booker', now(), '00000000-0000-4000-8000-0000000b0001/x.pdf') $$,
  '42501', null, 'cannot point resume_path at another builder''s folder');
select lives_ok(
  $$ insert into public.submissions (id, challenge_id, builder_id, repo_url, consent_at, resume_path)
     values ('66666666-6666-4666-8666-666666666666', '00000000-0000-4000-8000-0000000c4a01', auth.uid(),
             'https://github.com/new-builder-demo/slot-booker', now(), '55555555-5555-4555-8555-555555555555/c.pdf') $$,
  'registered builder can submit');
select lives_ok($$ update public.submissions set notes = 'Added tests' where id = '66666666-6666-4666-8666-666666666666' $$, 'builder can edit notes while submitted');
select throws_ok($$ update public.submissions set status = 'shortlisted' where id = '66666666-6666-4666-8666-666666666666' $$, '42501', null, 'builder cannot change submission status');
select lives_ok($$ insert into storage.objects (bucket_id, name, owner) values ('resumes', '55555555-5555-4555-8555-555555555555/c.pdf', auth.uid()) $$, 'builder can upload into their own resume folder');
select throws_ok($$ insert into storage.objects (bucket_id, name, owner) values ('resumes', '00000000-0000-4000-8000-0000000b0001/c.pdf', auth.uid()) $$, '42501', null, 'builder cannot upload into another folder');

-- ── company owner: counts only, now with registered ──
select pg_temp.as_user('00000000-0000-4000-8000-000000000001', 'demo-founder@example.com');
select is((public.role_funnel('00000000-0000-4000-8000-00000000a001') ->> 'registered')::bigint, (select c4a01_registrations + 1 from baseline), 'funnel counts registrations (+1 made in this test)');
select is((select count(*) from public.registrations), 0::bigint, 'company cannot list registrations');
select throws_ok($$ select public.enqueue_screening('00000000-0000-4000-8000-00000000a001') $$, '42501', null, 'company cannot enqueue screening');

-- ── admin: queue, progress, overrides ──
select pg_temp.as_user('22222222-2222-4222-8222-222222222222', 'test-admin@example.com');
select is((public.enqueue_screening('00000000-0000-4000-8000-00000000a001') ->> 'queued')::int, 1, 'admin enqueues only submitted submissions');
select is((select status from public.submissions where id = '66666666-6666-4666-8666-666666666666'), 'screening'::public.submission_status, 'queued submission moves to screening');
select is((public.screening_progress('00000000-0000-4000-8000-00000000a001') ->> 'queued')::int, 1, 'progress shows the queued job');
select throws_ok($$ select public.override_score('00000000-0000-4000-8000-0000000f0001', 'code_quality', 95, 'short') $$, '22023', null, 'override needs a real reason');
select is((public.override_score('00000000-0000-4000-8000-0000000f0001', 'code_quality', 95, 'Repo has a strong allocation module')).old_value, 93, 'override records the old AI value');
select is((public.effective_code_scores('00000000-0000-4000-8000-0000000f0001') ->> 'code_quality')::int, 95, 'effective score uses the override');

-- ── deadline passed: no more registrations ──
select pg_temp.as_postgres();
update public.roles set deadline = current_date - 1 where id = '00000000-0000-4000-8000-00000000a001';
select pg_temp.as_user('00000000-0000-4000-8000-0000000b0003', 'sana-f-demo@example.com');
select throws_ok(
  $$ insert into public.registrations (challenge_id, builder_id) values ('00000000-0000-4000-8000-0000000c4a01', auth.uid()) $$,
  '42501', null, 'cannot register after the deadline');

select * from finish();
rollback;
