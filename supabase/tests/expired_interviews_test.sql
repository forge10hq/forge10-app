-- Interviews left mid-way are settled once their 20-minute window is over.
-- Run against the seeded DB; everything rolls back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

insert into public.admin_emails (email) values ('test-admin@example.com');
insert into auth.users (id, email, aud, role)
  select ('77777777-7777-4777-8777-77777777770' || n)::uuid, 'exp-' || n || '@example.com', 'authenticated', 'authenticated' from generate_series(1, 5) n;
insert into auth.users (id, email, aud, role) values ('22222222-2222-4222-8222-222222222222', 'test-admin@example.com', 'authenticated', 'authenticated');
insert into public.profiles (id, role, email)
  select ('77777777-7777-4777-8777-77777777770' || n)::uuid, 'builder', 'exp-' || n || '@example.com' from generate_series(1, 5) n;
insert into public.profiles (id, role, email) values ('22222222-2222-4222-8222-222222222222', 'admin', 'test-admin@example.com');
insert into public.builders (id, full_name, github_username)
  select ('77777777-7777-4777-8777-77777777770' || n)::uuid, 'Expired ' || n, 'exp-demo-' || n from generate_series(1, 5) n;
-- a second role, so closing it later leaves the seeded role alone
insert into public.roles (id, company_id, title, status) values
  ('77777777-0000-4000-8000-00000000a001', '00000000-0000-4000-8000-00000000c001', 'Closing role', 'live');
insert into public.challenges (id, role_id, title, brief_md, deliverables_md, status) values
  ('77777777-0000-4000-8000-0000000c4a01', '77777777-0000-4000-8000-00000000a001', 'T', 'B', 'D', 'approved');
insert into public.submissions (id, challenge_id, builder_id, repo_url, consent_at, status)
  select ('77777777-0000-4000-8000-000000000f0' || n)::uuid,
         case when n = 5 then '77777777-0000-4000-8000-0000000c4a01' else '00000000-0000-4000-8000-0000000c4a01' end::uuid,
         ('77777777-7777-4777-8777-77777777770' || n)::uuid, 'https://github.com/exp-demo-' || n || '/x', now(),
         case when n = 5 then 'rejected' else 'invited' end::public.submission_status
  from generate_series(1, 5) n;
insert into public.screenings (submission_id, code_scores, red_flags)
  select ('77777777-0000-4000-8000-000000000f0' || n)::uuid, '{"code_quality":70,"problem_solving":70,"tests_docs":70}',
         case when n = 2 then '{"No tests"}' else '{}' end::text[] from generate_series(1, 5) n;
update public.roles set status = 'closed' where id = '77777777-0000-4000-8000-00000000a001';

-- 1: two answers, 21 min · 2: one answer, 21 min · 3: still inside the window · 4: 21 min, reply in flight · 5: role closed
insert into public.interviews (id, submission_id, mode, status, started_at, transcript, turn_lock_until)
  select ('77777777-0000-4000-8000-00000000010' || n)::uuid, ('77777777-0000-4000-8000-000000000f0' || n)::uuid, 'voice', 'in_progress',
         now() - case when n = 3 then interval '19 minutes' else interval '21 minutes' end,
         case when n = 2 then '[{"seq":1,"role":"candidate","text":"a"}]'
              else '[{"seq":1,"role":"candidate","text":"a"},{"seq":2,"role":"interviewer","text":"q"},{"seq":3,"role":"candidate","text":"b"}]' end::jsonb,
         case when n = 4 then now() + interval '1 minute' end
  from generate_series(1, 5) n;

create function pg_temp.iv(n int) returns text language sql as $$
  select status::text from public.interviews where id = ('77777777-0000-4000-8000-00000000010' || n)::uuid $$;
create function pg_temp.sub(n int) returns text language sql as $$
  select status::text from public.submissions where id = ('77777777-0000-4000-8000-000000000f0' || n)::uuid $$;
create function pg_temp.score_jobs(n int) returns bigint language sql as $$
  select count(*) from public.jobs where type = 'score_interview' and ref_id = ('77777777-0000-4000-8000-00000000010' || n)::uuid $$;

select is((select count(*) from cron.job where jobname = 'forge10-expired-interviews' and active), 1::bigint, 'the sweep is scheduled');
select is(public.finish_expired_interviews(), 3, 'settles the expired interviews only');
select is(pg_temp.iv(1), 'completed', '2 answers: completed');
select is(pg_temp.sub(1), 'interviewed', '2 answers: submission is interviewed');
select is(pg_temp.score_jobs(1), 1::bigint, '2 answers: one score job');
select is(pg_temp.iv(2), 'abandoned', '1 answer: abandoned');
select is(pg_temp.sub(2), 'flagged', '1 answer: submission returns to its screened status');
select is(pg_temp.iv(3), 'in_progress', 'inside the window: untouched');
select is(pg_temp.iv(4), 'in_progress', 'reply in flight: left for the next run');
select is(pg_temp.iv(5), 'completed', 'closed role: the interview still ends');
select is(pg_temp.sub(5), 'rejected', 'closed role: the submission stays settled');
select is(pg_temp.score_jobs(5), 0::bigint, 'closed role: nothing to score');
select is(public.finish_expired_interviews(), 0, 'running again changes nothing');

-- the admin can invite again after an abandoned interview (this was the stuck case)
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","email":"test-admin@example.com","role":"authenticated"}', true),
       set_config('role', 'authenticated', true);
select lives_ok($$ select public.invite_to_interview('77777777-0000-4000-8000-000000000f02') $$, 'admin can invite again');
select throws_ok($$ select public.finish_expired_interviews() $$, '42501', null, 'the sweep is not callable from the app');
select throws_ok($$ select public.settle_interview('77777777-0000-4000-8000-000000000103', 'x') $$, '42501', null, 'settle_interview is internal');

select set_config('request.jwt.claims', '{"sub":"77777777-7777-4777-8777-777777777703","email":"exp-3@example.com","role":"authenticated"}', true);
select is(public.finish_interview('77777777-0000-4000-8000-000000000103')::text, 'completed', 'a builder can still finish their own interview');

select * from finish();
rollback;
