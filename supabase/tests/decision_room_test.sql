-- Decision room: only the owner of a published shortlist can decide, and emails need the candidate's opt-in.
-- Run against the seeded DB; everything rolls back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

create function pg_temp.act_as(uid text, mail text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'email', mail, 'role', 'authenticated')::text, true) $$;

insert into auth.users (id, email, aud, role) values
  ('88888888-8888-4888-8888-888888888801', 'other-co@example.com', 'authenticated', 'authenticated'),
  ('88888888-8888-4888-8888-888888888802', 'room-admin@example.com', 'authenticated', 'authenticated');
insert into public.admin_emails (email) values ('room-admin@example.com');
insert into public.profiles (id, role, email) values
  ('88888888-8888-4888-8888-888888888801', 'company', 'other-co@example.com'),
  ('88888888-8888-4888-8888-888888888802', 'admin', 'room-admin@example.com');

-- candidate 1 opted in, candidate 2 did not; both shortlisted. Candidate 11 is not on the shortlist.
update public.submissions set contact_consent = (id = '00000000-0000-4000-8000-0000000f0001'),
  status = 'shortlisted' where id in ('00000000-0000-4000-8000-0000000f0001', '00000000-0000-4000-8000-0000000f0002');
insert into public.shortlists (role_id, funnel, ranking, published) values ('00000000-0000-4000-8000-00000000a001', '{}', '[]', false)
  on conflict (role_id) do update set published = false;

set local role authenticated;
select pg_temp.act_as('00000000-0000-4000-8000-000000000001', 'forge10hq+demo@gmail.com');
select throws_ok($$ select public.request_intro('00000000-0000-4000-8000-0000000f0001') $$, 'P0002', null, 'nothing before the shortlist is published');

reset role;
update public.shortlists set published = true where role_id = '00000000-0000-4000-8000-00000000a001';
set local role authenticated;

select lives_ok($$ select public.save_decision('00000000-0000-4000-8000-0000000f0001', 'call', 'strong') $$, 'owner saves a decision');
select results_eq($$ select decision, note, email from public.shortlist_room('00000000-0000-4000-8000-00000000a001') $$,
  $$ values ('call', 'strong', null::text) $$, 'no email before an intro is requested, even with consent');
select is(public.request_intro('00000000-0000-4000-8000-0000000f0001') ->> 'email', 'ananya-r-demo@example.com', 'opted in: email shown');
select is(public.request_intro('00000000-0000-4000-8000-0000000f0002') ->> 'email', null, 'not opted in: no email');
select ok((public.request_intro('00000000-0000-4000-8000-0000000f0002') ->> 'intro_requested_at') is not null, 'not opted in: the request is recorded');
select is((select decision from public.shortlist_room('00000000-0000-4000-8000-00000000a001') where submission_id = '00000000-0000-4000-8000-0000000f0001'), 'call', 'an intro keeps the decision');
select lives_ok($$ select public.save_decision('00000000-0000-4000-8000-0000000f0001', '', 'strong') $$, 'a decision can be cleared');
select ok((select decision is null and intro_requested_at is not null from public.shortlist_room('00000000-0000-4000-8000-00000000a001') where submission_id = '00000000-0000-4000-8000-0000000f0001'), 'clearing keeps the intro');
select throws_ok($$ select public.save_decision('00000000-0000-4000-8000-0000000f0001', 'hire', '') $$, '23514', null, 'unknown decisions are refused');
select throws_ok($$ select public.request_intro('00000000-0000-4000-8000-0000000f0011') $$, 'P0002', null, 'candidates off the shortlist stay private');
select throws_ok($$ select * from public.shortlist_decisions $$, '42501', null, 'no direct table access');

select pg_temp.act_as('88888888-8888-4888-8888-888888888801', 'other-co@example.com');
select throws_ok($$ select public.request_intro('00000000-0000-4000-8000-0000000f0001') $$, 'P0002', null, 'another company cannot request an intro');
select throws_ok($$ select * from public.shortlist_room('00000000-0000-4000-8000-00000000a001') $$, 'P0002', null, 'or read decisions');

select pg_temp.act_as('00000000-0000-4000-8000-0000000b0001', 'ananya-r-demo@example.com');
select throws_ok($$ select * from public.shortlist_room('00000000-0000-4000-8000-00000000a001') $$, 'P0002', null, 'a builder cannot see decisions about them');

select pg_temp.act_as('88888888-8888-4888-8888-888888888802', 'room-admin@example.com');
select is((select count(*)::int from public.shortlist_room('00000000-0000-4000-8000-00000000a001') where intro_requested_at is not null), 2, 'Forge10 sees every intro request');

select * from finish();
rollback;
