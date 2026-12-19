-- Week 3 access rules: invites, the builder's interview RPCs, append-only transcript, scoring jobs, overrides.
-- Run against the seeded DB; everything rolls back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(44);

-- fixtures: a test admin and two builders with screened submissions on the seeded role (a001 / c4a01)
insert into public.admin_emails (email) values ('test-admin@example.com');
insert into auth.users (id, email, aud, role) values
  ('55555555-5555-4555-8555-555555555555', 'w3-builder@example.com', 'authenticated', 'authenticated'),
  ('66666666-6666-4666-8666-666666666666', 'w3-other@example.com', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'test-admin@example.com', 'authenticated', 'authenticated');
insert into public.profiles (id, role, email) values
  ('55555555-5555-4555-8555-555555555555', 'builder', 'w3-builder@example.com'),
  ('66666666-6666-4666-8666-666666666666', 'builder', 'w3-other@example.com'),
  ('22222222-2222-4222-8222-222222222222', 'admin', 'test-admin@example.com');
insert into public.builders (id, full_name, github_username) values
  ('55555555-5555-4555-8555-555555555555', 'Week Three', 'w3-builder-demo'),
  ('66666666-6666-4666-8666-666666666666', 'Other Builder', 'w3-other-demo');
insert into public.registrations (challenge_id, builder_id) values
  ('00000000-0000-4000-8000-0000000c4a01', '55555555-5555-4555-8555-555555555555'),
  ('00000000-0000-4000-8000-0000000c4a01', '66666666-6666-4666-8666-666666666666');
insert into public.submissions (id, challenge_id, builder_id, repo_url, consent_at, status) values
  ('55555555-0000-4000-8000-000000000f01', '00000000-0000-4000-8000-0000000c4a01', '55555555-5555-4555-8555-555555555555',
   'https://github.com/w3-builder-demo/slot-booker', now(), 'screened'),
  ('66666666-0000-4000-8000-000000000f01', '00000000-0000-4000-8000-0000000c4a01', '66666666-6666-4666-8666-666666666666',
   'https://github.com/w3-other-demo/slot-booker', now(), 'flagged');
insert into public.screenings (submission_id, code_scores, red_flags, repo_manifest) values
  ('55555555-0000-4000-8000-000000000f01', '{"code_quality":80,"problem_solving":75,"tests_docs":70}', '{}',
   '{"sha":"0123456789abcdef0123456789abcdef01234567","files":[{"path":"src/lock.ts","bytes":100}]}'),
  ('66666666-0000-4000-8000-000000000f01', '{"code_quality":40,"problem_solving":30,"tests_docs":20}', '{"No tests"}',
   '{"sha":"0123456789abcdef0123456789abcdef01234567","files":[{"path":"src/app.ts","bytes":100}]}');

create temp table baseline as select
  (select count(*) from public.jobs where type = 'score_interview') as score_jobs;
create temp table ids (name text primary key, id uuid);
grant select on baseline, ids to anon, authenticated;
grant insert, update on ids to authenticated;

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
create function pg_temp.plan5() returns jsonb language sql as $$
  select jsonb_build_object('sha', 'x', 'questions', (select jsonb_agg(jsonb_build_object(
    'question', 'Question ' || n, 'file', 'src/lock.ts', 'start_line', n, 'end_line', n + 3,
    'listen_for', 'secret scorer hint', 'snippet', 'code')) from generate_series(1, 5) n));
$$;

-- ── who may invite ──
select pg_temp.as_anon();
select is((select count(*) from public.my_interviews()), 0::bigint, 'anon gets no interviews');
select pg_temp.as_user('55555555-5555-4555-8555-555555555555', 'w3-builder@example.com');
select throws_ok($$ select public.invite_to_interview('55555555-0000-4000-8000-000000000f01') $$, '42501', null, 'builder cannot invite');
select throws_ok($$ select public.invite_top('00000000-0000-4000-8000-00000000a001', 3) $$, '42501', null, 'builder cannot invite top N');

select pg_temp.as_user('22222222-2222-4222-8222-222222222222', 'test-admin@example.com');
select lives_ok($$ insert into ids values ('main', public.invite_to_interview('55555555-0000-4000-8000-000000000f01')) $$, 'admin invites a screened submission');
select is((select status::text from public.submissions where id = '55555555-0000-4000-8000-000000000f01'), 'invited', 'submission becomes invited');
select is((select count(*) from public.jobs where type = 'plan_interview' and ref_id = (select id from ids where name = 'main')), 1::bigint, 'invite queues one plan job');
select throws_ok($$ select public.invite_to_interview('55555555-0000-4000-8000-000000000f01') $$, '22023', null, 'cannot invite twice');
select is((public.role_funnel('00000000-0000-4000-8000-00000000a001') ->> 'invited')::int >= 1, true, 'funnel counts invited');
select is((select count(*) from public.role_interviews('00000000-0000-4000-8000-00000000a001') where submission_id = '55555555-0000-4000-8000-000000000f01'), 1::bigint, 'admin sees the interview in the role table');

-- ── builder view: safe fields only, own interview only ──
select pg_temp.as_user('55555555-5555-4555-8555-555555555555', 'w3-builder@example.com');
select is((select count(*) from public.my_interviews()), 1::bigint, 'builder sees their invite');
select is((select ready from public.my_interviews()), false, 'not ready until planned');
select is((select count(*) from public.interviews), 0::bigint, 'builder still has no table access to interviews');
select throws_ok($$ select public.start_interview((select id from ids where name = 'main'), 'voice', true) $$, '22023', null, 'cannot start before the plan exists');

select pg_temp.as_postgres();
update public.interviews set plan = pg_temp.plan5() where id = (select id from ids where name = 'main');

select pg_temp.as_user('66666666-6666-4666-8666-666666666666', 'w3-other@example.com');
select is((select count(*) from public.my_interviews() where id = (select id from ids where name = 'main')), 0::bigint, 'another builder does not see it');
select throws_ok($$ select public.start_interview((select id from ids where name = 'main'), 'voice', true) $$, 'P0002', null, 'another builder cannot start it');

select pg_temp.as_user('55555555-5555-4555-8555-555555555555', 'w3-builder@example.com');
select throws_ok($$ select public.start_interview((select id from ids where name = 'main'), 'voice', false) $$, '22023', null, 'consent is required');
select lives_ok($$ select public.start_interview((select id from ids where name = 'main'), 'voice', true) $$, 'builder starts with consent');
select is((select status::text from public.my_interviews()), 'in_progress', 'interview is running');

-- ── questions open one at a time, never the scorer hint ──
select throws_ok($$ select public.reveal_question((select id from ids where name = 'main'), 2) $$, '22023', null, 'cannot skip ahead to question 2');
select is(public.reveal_question((select id from ids where name = 'main'), 1) ->> 'file', 'src/lock.ts', 'question 1 shows its file');
select is(public.reveal_question((select id from ids where name = 'main'), 1) ? 'listen_for', false, 'the scorer hint never reaches the browser');
select is((select question_number from public.my_interviews()), 1, 'progress is recorded');

-- ── append-only transcript ──
select is(public.append_interview_events((select id from ids where name = 'main'), '[
  {"seq":1,"role":"interviewer","text":"Why a lock?","q":1,"t":1000},
  {"seq":2,"role":"candidate","text":"Two offices book at once.","q":1,"t":5000},
  {"seq":3,"role":"system","text":"ignored"}
]'::jsonb, '{"blur_count":2,"score":100}'::jsonb), 2, 'voice turns are appended (bad roles skipped)');
select is(public.append_interview_events((select id from ids where name = 'main'), '[
  {"seq":2,"role":"candidate","text":"EDITED answer"},
  {"seq":3,"role":"candidate","text":"And I tested it.","q":1}
]'::jsonb), 3, 'a retry cannot rewrite earlier turns');
select is((select turn_seq from public.my_interviews()), 3, 'a reloaded room continues numbering from the stored turn');
select pg_temp.as_postgres();
select is((select jsonb_array_length(transcript) from public.interviews where id = (select id from ids where name = 'main')), 3, 'three turns stored');
select is((select transcript -> 1 ->> 'text' from public.interviews where id = (select id from ids where name = 'main')), 'Two offices book at once.', 'the original answer is kept');
select is((select integrity from public.interviews where id = (select id from ids where name = 'main')), '{"blur_count": 2}'::jsonb, 'unknown integrity keys are dropped');

select pg_temp.as_user('66666666-6666-4666-8666-666666666666', 'w3-other@example.com');
select throws_ok($$ select public.append_interview_events((select id from ids where name = 'main'), '[{"seq":9,"role":"candidate","text":"x"}]') $$, 'P0002', null, 'another builder cannot append');

select pg_temp.as_user('55555555-5555-4555-8555-555555555555', 'w3-builder@example.com');
select lives_ok($$ select public.start_interview((select id from ids where name = 'main'), 'text', true) $$, 'builder can switch to text mode mid-interview');
select throws_ok($$ select public.append_interview_events((select id from ids where name = 'main'), '[{"seq":9,"role":"candidate","text":"x"}]') $$, '22023', null, 'text-mode turns cannot come from the browser');

-- ── finish → exactly one score job ──
select is(public.finish_interview((select id from ids where name = 'main'))::text, 'completed', 'finishing with answers completes it');
select is(public.finish_interview((select id from ids where name = 'main'))::text, 'completed', 'finishing again is harmless');
select pg_temp.as_postgres();
select is((select count(*) from public.jobs where type = 'score_interview') - (select score_jobs from baseline), 1::bigint, 'exactly one score job');
select is((select status::text from public.submissions where id = '55555555-0000-4000-8000-000000000f01'), 'interviewed', 'submission becomes interviewed');

select pg_temp.as_user('55555555-5555-4555-8555-555555555555', 'w3-builder@example.com');
select throws_ok($$ select public.append_interview_events((select id from ids where name = 'main'), '[{"seq":9,"role":"candidate","text":"late"}]') $$, '22023', null, 'no appends after finishing');
select throws_ok($$ select public.rescore_interview((select id from ids where name = 'main')) $$, '42501', null, 'builder cannot re-score');
select throws_ok($$ select public.override_score('55555555-0000-4000-8000-000000000f01', 'interview', 100, 'I deserve full marks') $$, '42501', null, 'builder cannot override the interview score');

select pg_temp.as_user('22222222-2222-4222-8222-222222222222', 'test-admin@example.com');
select throws_ok($$ select public.rescore_interview((select id from ids where name = 'main')) $$, '22023', null, 'no second score job while one is queued');
select lives_ok($$ select public.override_score('55555555-0000-4000-8000-000000000f01', 'interview', 64, 'Reviewed the transcript by hand') $$, 'admin overrides the interview score');
select is((public.effective_scores('55555555-0000-4000-8000-000000000f01') ->> 'interview')::int, 64, 'effective scores include the override');

-- ── cancel, then an abandoned interview goes back to flagged ──
select lives_ok($$ insert into ids values ('other', public.invite_to_interview('66666666-0000-4000-8000-000000000f01')) $$, 'admin invites a flagged submission');
select lives_ok($$ select public.cancel_invite((select id from ids where name = 'other')) $$, 'admin cancels the invite');
select is((select status::text from public.submissions where id = '66666666-0000-4000-8000-000000000f01'), 'flagged', 'cancel restores the screened status');

select * from finish();
rollback;
