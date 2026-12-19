-- Forge10 app: FICTIONAL demo data for local development only (`supabase db reset`).
-- Never run against the hosted project. All people, companies, emails and repos below are made up.
--
-- Sign in locally as the demo company owner: demo-founder@example.com (magic link lands in the
-- local inbox at http://127.0.0.1:54324).

-- ── Auth users (local only) ────────────────────────────────────────────
create or replace function pg_temp.seed_user(p_id uuid, p_email text) returns void
language plpgsql as $$
begin
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current,
    phone_change, phone_change_token, reauthentication_token
  ) values (
    '00000000-0000-0000-0000-000000000000', p_id, 'authenticated', 'authenticated', p_email, '', now(),
    '{"provider":"email","providers":["email"]}', '{}', now(), now(),
    '', '', '', '', '', '', '', ''
  );
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), p_id, p_id::text, 'email',
          jsonb_build_object('sub', p_id::text, 'email', p_email, 'email_verified', true), now(), now(), now());
end $$;

select pg_temp.seed_user('00000000-0000-4000-8000-000000000001', 'demo-founder@example.com');

-- ── Demo company + roles ──────────────────────────────────────────────
insert into public.profiles (id, role, full_name, email) values
  ('00000000-0000-4000-8000-000000000001', 'company', 'Demo Founder', 'demo-founder@example.com');

insert into public.companies (id, owner_id, name, website, size_band, about) values
  ('00000000-0000-4000-8000-00000000c001', '00000000-0000-4000-8000-000000000001',
   'TiffinRoute (demo)', 'https://example.com', '11-25',
   'Fictional demo company. B2B tiffin delivery for offices in Pune: 40 kitchens, 3,000 lunches a day.');

insert into public.roles (id, company_id, title, level, location_type, problem_statement, must_have_skills,
                          nice_to_have, first_month_work, stack, status, deadline) values
  ('00000000-0000-4000-8000-00000000a001', '00000000-0000-4000-8000-00000000c001',
   'Junior Full-stack Developer', 'fresher', 'hybrid',
   'Offices book lunch delivery slots every morning. At 11:30 everyone books the 1:00 slot, kitchens get overloaded and riders run late. We need fair slot allocation that respects kitchen capacity and rider count.',
   array['TypeScript', 'React', 'SQL basics', 'REST APIs'],
   array['Postgres', 'Testing'],
   'Ship the new slot-booking screen for office admins and the capacity rules behind it.',
   array['Next.js', 'TypeScript', 'Postgres'],
   'live', current_date + 14),
  ('00000000-0000-4000-8000-00000000a002', '00000000-0000-4000-8000-00000000c001',
   'Backend Intern', 'intern', 'remote',
   'Kitchens get paid weekly but our payout sheet never matches the order logs.',
   array['Python or Node', 'SQL'], array[]::text[],
   'Write the reconciliation script and a small report.', array['Node', 'Postgres'],
   'draft', null);

insert into public.challenges (id, role_id, title, brief_md, deliverables_md, starter_notes_md, time_limit_hours,
                               rubric, interview_focus, status, ai_version, approved_at) values
  ('00000000-0000-4000-8000-0000000c4a01', '00000000-0000-4000-8000-00000000a001',
   'Slot Booker: fair lunch slots under kitchen limits',
   E'Offices book lunch delivery slots for their team. Each kitchen can cook a fixed number of meals per 30-minute slot, and each slot has a limited number of riders.\n\nBuild a small web app where an office admin picks a slot and a meal count, and the system accepts, partially accepts, or suggests the nearest slot with room.\n\n**Edge cases to handle**\n- Two offices book the last capacity at the same moment.\n- A booking bigger than any single slot can hold.',
   E'- Public GitHub repo with the app\n- A booking API plus a minimal UI\n- At least 3 tests for the allocation rules\n- README: how to run it, your decisions, what you would do with one more day',
   E'Use any stack you like (TypeScript preferred). Fake the data: 3 kitchens, slots from 12:00 to 14:30. AI tools are allowed; explain your decisions in the README.',
   48,
   '{"code_quality":[{"criterion":"Clear structure","what_good_looks_like":"Allocation rules live in one testable module"}],"problem_solving":[{"criterion":"Concurrency","what_good_looks_like":"Double-booking is prevented, not just unlikely"}],"tests_docs":[{"criterion":"Tests on the rules","what_good_looks_like":"Edge cases have named tests"}]}',
   array['How the allocation handles two bookings at once', 'Why this data model', 'What breaks at 10x offices'],
   'approved', 'seed', now());

-- ── 10 fictional builders with screened + interviewed submissions ─────
-- Scores (code_quality, problem_solving, interview, tests_docs) feed lib/scoring.ts; overall is computed, not stored.
create temporary table seed_candidates (n int, name text, handle text, cq int, ps int, iv int, td int);
insert into seed_candidates values
  (1,  'Ananya R.', 'ananya-r-demo', 93, 90, 92, 85),
  (2,  'Mohit K.',  'mohit-k-demo',  88, 92, 80, 88),
  (3,  'Sana F.',   'sana-f-demo',   85, 84, 88, 80),
  (4,  'Rohit P.',  'rohit-p-demo',  82, 86, 78, 75),
  (5,  'Priya S.',  'priya-s-demo',  79, 78, 84, 82),
  (6,  'Arjun M.',  'arjun-m-demo',  78, 80, 74, 70),
  (7,  'Kavya N.',  'kavya-n-demo',  74, 72, 78, 76),
  (8,  'Imran H.',  'imran-h-demo',  72, 74, 70, 68),
  (9,  'Divya T.',  'divya-t-demo',  70, 68, 72, 74),
  (10, 'Harsh V.',  'harsh-v-demo',  68, 70, 66, 60);

do $$
declare
  c record;
  v_uid uuid;
  v_sub uuid;
begin
  for c in select * from seed_candidates order by n loop
    v_uid := ('00000000-0000-4000-8000-0000000b00' || lpad(c.n::text, 2, '0'))::uuid;
    v_sub := ('00000000-0000-4000-8000-0000000f00' || lpad(c.n::text, 2, '0'))::uuid;
    perform pg_temp.seed_user(v_uid, c.handle || '@example.com');
    insert into public.profiles (id, role, full_name, email) values (v_uid, 'builder', c.name, c.handle || '@example.com');
    insert into public.builders (id, full_name, github_username, links)
      values (v_uid, c.name, c.handle, '{}'::jsonb);
    insert into public.submissions (id, challenge_id, builder_id, repo_url, notes, consent_at, status)
      values (v_sub, '00000000-0000-4000-8000-0000000c4a01', v_uid,
              'https://github.com/' || c.handle || '/slot-booker', 'Fictional demo submission.', now(), 'interviewed');
    insert into public.screenings (submission_id, resume_fit, code_scores, code_summary, strengths, weaknesses, probe_points, red_flags, model)
      values (v_sub,
              '{"skills_found":["TypeScript","React","SQL"],"relevant_projects":[],"fit_notes":"Demo data.","flags":[]}',
              jsonb_build_object('code_quality', c.cq, 'problem_solving', c.ps, 'tests_docs', c.td),
              'Demo screening summary.',
              array['Allocation rules isolated in one module'], array['Few tests on partial bookings'],
              array['Walk through allocate() in src/slots.ts', 'How are simultaneous bookings handled?', 'Why a per-slot counter table?', 'What breaks at 10x offices?'],
              array[]::text[], 'seed');
    insert into public.interviews (submission_id, mode, status, started_at, ended_at, scores, summary, ask_in_interview)
      values (v_sub, 'voice', 'completed', now() - interval '20 minutes', now() - interval '6 minutes',
              jsonb_build_object('interview', c.iv), 'Demo interview summary.', 'Ask how they would add rider shifts.');
  end loop;
end $$;
