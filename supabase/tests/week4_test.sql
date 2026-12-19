-- Week 4 access rules: build/publish/close are admin-only; companies see nothing until publish and then only the
-- ranked candidates; builders never see the shortlist or scores, and see their own feedback only after close.
-- Run against the seeded DB (role a001 with 12 interviewed candidates); everything rolls back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);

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
create function pg_temp.as_admin() returns void language sql as $$
  select pg_temp.as_user('22222222-2222-4222-8222-222222222222', 'test-admin@example.com');
$$;
create function pg_temp.as_company() returns void language sql as $$
  select pg_temp.as_user('00000000-0000-4000-8000-000000000001', 'demo-founder@example.com');
$$;
create function pg_temp.as_builder(n int) returns void language sql as $$
  select pg_temp.as_user(('00000000-0000-4000-8000-0000000b00' || lpad(n::text, 2, '0'))::uuid, 'b' || n || '@example.com');
$$;

-- fixtures: a test admin; a clean slate for the seeded role (earlier local runs may have built a shortlist)
insert into public.admin_emails (email) values ('test-admin@example.com');
insert into auth.users (id, email, aud, role) values
  ('22222222-2222-4222-8222-222222222222', 'test-admin@example.com', 'authenticated', 'authenticated');
insert into public.profiles (id, role, email) values ('22222222-2222-4222-8222-222222222222', 'admin', 'test-admin@example.com');
delete from public.shortlists where role_id = '00000000-0000-4000-8000-00000000a001';
delete from public.feedback;
delete from public.jobs where role_id = '00000000-0000-4000-8000-00000000a001';
insert into public.feedback (submission_id, strengths, improvement) values
  ('00000000-0000-4000-8000-0000000f0001', '{"You isolated the allocation rules."}', 'Add logging for failed bookings.'),
  ('00000000-0000-4000-8000-0000000f0012', '{"Clean UI."}', 'Practise explaining your own code.');

-- ── before publish ─────────────────────────────────────────────────────
select pg_temp.as_company();
select is((select count(*) from public.shortlists), 0::bigint, 'company sees no shortlist before publish');
select is((select count(*) from public.submissions), 0::bigint, 'company sees no submissions before publish');
select is((select count(*) from public.builders), 0::bigint, 'company sees no builders before publish');
select is((select count(*) from public.interviews), 0::bigint, 'company sees no interviews before publish');
select is((public.role_funnel('00000000-0000-4000-8000-00000000a001') ->> 'flagged')::int, 2, 'funnel counts the 2 who could not explain their code');
select is((public.role_funnel('00000000-0000-4000-8000-00000000a001') ->> 'registered')::int, 16, 'funnel counts registrations');
select throws_ok($$ select public.build_shortlist('00000000-0000-4000-8000-00000000a001') $$, '42501', 'admins only', 'company cannot build');
select throws_ok($$ select public.publish_shortlist('00000000-0000-4000-8000-00000000a001') $$, '42501', 'admins only', 'company cannot publish');
select throws_ok($$ select public.close_role('00000000-0000-4000-8000-00000000a001') $$, '42501', 'admins only', 'company cannot close');

select pg_temp.as_builder(1);
select throws_ok($$ select public.build_shortlist('00000000-0000-4000-8000-00000000a001') $$, '42501', 'admins only', 'builder cannot build');
select is((select count(*) from public.feedback), 0::bigint, 'builder cannot read the feedback table');

-- ── admin builds ───────────────────────────────────────────────────────
select pg_temp.as_admin();
select is(public.build_shortlist('00000000-0000-4000-8000-00000000a001'), 'queued', 'admin queues the report');
select is(public.build_shortlist('00000000-0000-4000-8000-00000000a001'), 'already building', 'a second click does not queue twice');
select throws_ok($$ select public.publish_shortlist('00000000-0000-4000-8000-00000000a001') $$, '22023', null, 'cannot publish before the report exists');

-- the worker's result (simulated): two ranked candidates
select pg_temp.as_postgres();
update public.jobs set status = 'done' where role_id = '00000000-0000-4000-8000-00000000a001';
insert into public.shortlists (role_id, funnel, ranking, report_md) values
  ('00000000-0000-4000-8000-00000000a001', '{}',
   '[{"rank":1,"submission_id":"00000000-0000-4000-8000-0000000f0001"},{"rank":2,"submission_id":"00000000-0000-4000-8000-0000000f0002"}]', '# x');

select pg_temp.as_company();
select is((select count(*) from public.shortlists), 0::bigint, 'company cannot see an unpublished draft');

-- ── publish ────────────────────────────────────────────────────────────
select pg_temp.as_admin();
select is(public.publish_shortlist('00000000-0000-4000-8000-00000000a001'), 2, 'publish marks the 2 ranked candidates shortlisted');
select throws_ok($$ select public.build_shortlist('00000000-0000-4000-8000-00000000a001') $$, '22023', null, 'cannot rebuild while published');

select pg_temp.as_company();
select is((select count(*) from public.shortlists), 1::bigint, 'company sees the published shortlist');
select is((select count(*) from public.submissions), 2::bigint, 'company sees only the ranked submissions');
select is((select count(*) from public.builders), 2::bigint, 'company sees only the ranked builders');
select is((select count(*) from public.interviews), 2::bigint, 'company sees only the ranked interviews');
select ok(public.effective_scores('00000000-0000-4000-8000-0000000f0011') is null, 'company gets no scores for an unranked candidate');
select is((select count(*) from public.feedback), 0::bigint, 'company never reads feedback');

select pg_temp.as_builder(1);
select is((select count(*) from public.shortlists), 0::bigint, 'builders never see the shortlist');
select is((select count(*) from public.my_feedback()), 0::bigint, 'no feedback before the role closes');

-- ── close ──────────────────────────────────────────────────────────────
select pg_temp.as_admin();
select is(public.close_role('00000000-0000-4000-8000-00000000a001'), 2, 'closing releases the feedback that exists');
select is((select status::text from public.roles where id = '00000000-0000-4000-8000-00000000a001'), 'closed', 'role is closed');
select is((select status::text from public.submissions where id = '00000000-0000-4000-8000-0000000f0012'), 'rejected', 'unranked candidates are settled');
select throws_ok($$ select public.unpublish_shortlist('00000000-0000-4000-8000-00000000a001') $$, '22023', null, 'a closed role stays published');

select pg_temp.as_builder(12);
select is((select improvement from public.my_feedback()), 'Practise explaining your own code.', 'builder reads their own feedback after close');
select pg_temp.as_builder(2);
select is((select count(*) from public.my_feedback()), 0::bigint, 'builders only ever see their own feedback');
select ok(pg_get_function_result('public.my_feedback()'::regprocedure) !~ 'score', 'my_feedback returns no scores');

select pg_temp.as_anon();
select throws_ok($$ select * from public.my_feedback() $$, '42501', null, 'anon cannot call my_feedback');

select * from finish();
rollback;
