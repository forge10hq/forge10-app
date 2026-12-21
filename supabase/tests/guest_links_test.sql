-- Interview guest links: admin-only to make and revoke; the table is invisible to everyone but the service role;
-- only a hash is stored; finished interviews and non-builder accounts get no link; the invite stays open as long
-- as the link. Run against the seeded DB; everything rolls back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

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

-- fixtures: a test admin, a test builder with a scheduled interview (invite ends tomorrow) on the seeded challenge
insert into public.admin_emails (email) values ('test-admin@example.com');
insert into auth.users (id, email, aud, role) values
  ('22222222-2222-4222-8222-222222222222', 'test-admin@example.com', 'authenticated', 'authenticated'),
  ('33333333-3333-4333-8333-333333333333', 'guest-builder@example.com', 'authenticated', 'authenticated');
insert into public.profiles (id, role, email) values
  ('22222222-2222-4222-8222-222222222222', 'admin', 'test-admin@example.com'),
  ('33333333-3333-4333-8333-333333333333', 'builder', 'guest-builder@example.com');
insert into public.builders (id, full_name) values ('33333333-3333-4333-8333-333333333333', 'Guest Builder');
insert into public.submissions (id, challenge_id, builder_id, repo_url, consent_at, status) values
  ('44444444-4444-4444-8444-444444444444', '00000000-0000-4000-8000-0000000c4a01', '33333333-3333-4333-8333-333333333333',
   'https://github.com/forge10hq/forge10-test-slot-booker-great', now(), 'invited');
insert into public.interviews (id, submission_id, status, expires_at) values
  ('55555555-5555-4555-8555-555555555555', '44444444-4444-4444-8444-444444444444', 'scheduled', now() + interval '1 day');

-- ── who can make a link ────────────────────────────────────────────────
select pg_temp.as_anon();
select throws_ok($$ select public.create_guest_link('55555555-5555-4555-8555-555555555555') $$, '42501', null, 'anon cannot make a link');
select pg_temp.as_user('33333333-3333-4333-8333-333333333333', 'guest-builder@example.com');
select throws_ok($$ select public.create_guest_link('55555555-5555-4555-8555-555555555555') $$, '42501', 'admins only', 'the builder cannot make a link');
select throws_ok($$ select public.revoke_guest_links('55555555-5555-4555-8555-555555555555') $$, '42501', 'admins only', 'the builder cannot revoke links');
select pg_temp.as_user('00000000-0000-4000-8000-000000000001', 'demo-founder@example.com');
select throws_ok($$ select public.create_guest_link('55555555-5555-4555-8555-555555555555') $$, '42501', 'admins only', 'a company cannot make a link');

select pg_temp.as_user('22222222-2222-4222-8222-222222222222', 'test-admin@example.com');
select throws_ok($$ select public.create_guest_link('55555555-5555-4555-8555-555555555555', 30) $$, '22023', null, 'a link lasts at most 14 days');
select throws_ok($$ select public.create_guest_link(gen_random_uuid()) $$, 'P0002', null, 'unknown interview');
create temp table t (token text);
grant all on t to authenticated;
insert into t select public.create_guest_link('55555555-5555-4555-8555-555555555555');
select matches((select token from t), '^[A-Za-z0-9_-]{43}$', 'the token is 43 URL-safe characters');
select throws_ok($$ select count(*) from public.interview_guest_links $$, '42501', null, 'even an admin cannot read the links table directly');

-- ── what is stored ─────────────────────────────────────────────────────
select pg_temp.as_postgres();
select is((select token_hash from public.interview_guest_links), encode(sha256(convert_to((select token from t), 'UTF8')), 'hex'),
          'only the SHA-256 of the token is stored');
select ok((select expires_at between now() + interval '7 days' - interval '1 minute' and now() + interval '7 days' + interval '1 minute'
             from public.interview_guest_links), 'the link lasts 7 days by default');
select ok((select expires_at >= now() + interval '7 days' - interval '1 minute' from public.interviews
            where id = '55555555-5555-4555-8555-555555555555'), 'the invite is kept open as long as the link');

select pg_temp.as_anon();
select throws_ok($$ select count(*) from public.interview_guest_links $$, '42501', null, 'anon cannot read the links table');
select pg_temp.as_user('33333333-3333-4333-8333-333333333333', 'guest-builder@example.com');
select throws_ok($$ select count(*) from public.interview_guest_links $$, '42501', null, 'the builder cannot read the links table');

-- ── revoke; finished interviews; non-builder accounts ─────────────────
select pg_temp.as_user('22222222-2222-4222-8222-222222222222', 'test-admin@example.com');
select is(public.revoke_guest_links('55555555-5555-4555-8555-555555555555'), 1, 'admin revokes the link');
select is(public.revoke_guest_links('55555555-5555-4555-8555-555555555555'), 0, 'revoking twice changes nothing');

select pg_temp.as_postgres();
update public.interviews set status = 'completed' where id = '55555555-5555-4555-8555-555555555555';
select pg_temp.as_user('22222222-2222-4222-8222-222222222222', 'test-admin@example.com');
select throws_ok($$ select public.create_guest_link('55555555-5555-4555-8555-555555555555') $$, '22023',
                 'this interview has already finished', 'no link for a finished interview');

select pg_temp.as_postgres();
update public.interviews set status = 'scheduled' where id = '55555555-5555-4555-8555-555555555555';
update public.profiles set role = 'company' where id = '33333333-3333-4333-8333-333333333333';
select pg_temp.as_user('22222222-2222-4222-8222-222222222222', 'test-admin@example.com');
select throws_ok($$ select public.create_guest_link('55555555-5555-4555-8555-555555555555') $$, '22023',
                 'guest links are only for builder accounts', 'no link that would sign someone in as a company or admin');

select * from finish();
rollback;
