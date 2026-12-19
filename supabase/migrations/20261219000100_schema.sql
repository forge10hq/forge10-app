-- Forge10 app: core schema (all tables from spec §6). RLS is enabled on every table in the next migration.
-- Conventions: uuid pks, timestamptz, snake_case. Enums for every status field.

create extension if not exists pgcrypto;

-- ── Enums ──────────────────────────────────────────────────────────────
create type public.user_role as enum ('company', 'builder', 'admin');
create type public.role_status as enum ('draft', 'challenge_ready', 'live', 'screening', 'interviewing', 'shortlisted', 'closed');
create type public.challenge_status as enum ('draft', 'approved');
create type public.submission_status as enum ('submitted', 'screening', 'screened', 'invited', 'interviewed', 'shortlisted', 'rejected', 'flagged');
create type public.interview_mode as enum ('voice', 'text');
create type public.interview_status as enum ('scheduled', 'in_progress', 'completed', 'abandoned');
create type public.job_type as enum ('screen', 'score_interview', 'build_report');
create type public.job_status as enum ('queued', 'running', 'done', 'failed');

-- ── Admin allow-list (locked: no RLS policies, so only definer functions and service role can read) ──
create table public.admin_emails (
  email text primary key check (email = lower(email)),
  created_at timestamptz not null default now()
);
comment on table public.admin_emails is 'Mirror of the ADMIN_EMAILS function secret. Edit only via migrations or the SQL editor.';

insert into public.admin_emails (email) values ('forge10hq@gmail.com');

-- ── Profiles ───────────────────────────────────────────────────────────
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role not null,
  full_name text check (char_length(full_name) <= 120),
  email text not null,
  created_at timestamptz not null default now()
);

-- ── Companies ──────────────────────────────────────────────────────────
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  website text check (char_length(website) <= 300),
  size_band text check (size_band in ('1-10', '11-25', '26-50', '51+')),
  about text check (char_length(about) <= 2000),
  created_at timestamptz not null default now()
);
create index companies_owner_idx on public.companies (owner_id);

-- ── Roles (the job a company is hiring for) ────────────────────────────
create table public.roles (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  level text check (level in ('intern', 'fresher', '0-1', '1-2')),
  location_type text check (location_type in ('remote', 'hybrid', 'onsite')),
  problem_statement text check (char_length(problem_statement) <= 4000),
  must_have_skills text[] not null default '{}',
  nice_to_have text[] not null default '{}',
  first_month_work text check (char_length(first_month_work) <= 3000),
  stack text[] not null default '{}',
  status public.role_status not null default 'draft',
  deadline date,
  created_at timestamptz not null default now()
);
create index roles_company_idx on public.roles (company_id);
create index roles_status_idx on public.roles (status);

-- ── Challenges (one per role; regenerate overwrites the draft) ─────────
create table public.challenges (
  id uuid primary key default gen_random_uuid(),
  role_id uuid not null unique references public.roles (id) on delete cascade,
  title text not null,
  brief_md text not null default '',
  deliverables_md text not null default '',
  starter_notes_md text not null default '',
  time_limit_hours int not null default 48 check (time_limit_hours between 24 and 72),
  rubric jsonb not null default '{}'::jsonb,
  interview_focus text[] not null default '{}', -- spec §8.1 output; used by the Week 3 interviewer
  status public.challenge_status not null default 'draft',
  ai_version text, -- "<model>/<prompt>@<version>"
  created_at timestamptz not null default now(),
  approved_at timestamptz
);

-- ── Builders ───────────────────────────────────────────────────────────
create table public.builders (
  id uuid primary key references public.profiles (id) on delete cascade,
  full_name text not null check (char_length(full_name) between 1 and 120),
  phone_optional text check (char_length(phone_optional) <= 20),
  -- college fields are for display/logistics only, NEVER sent to scoring prompts
  college_optional text check (char_length(college_optional) <= 200),
  grad_year_optional int check (grad_year_optional between 2000 and 2040),
  github_username text check (github_username ~ '^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$'),
  links jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ── Submissions ────────────────────────────────────────────────────────
create table public.submissions (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  builder_id uuid not null references public.builders (id) on delete cascade,
  repo_url text not null check (repo_url ~ '^https://github\.com/[A-Za-z0-9-]+/[A-Za-z0-9._-]+/?$'),
  resume_path text,
  notes text check (char_length(notes) <= 2000),
  consent_at timestamptz not null,
  status public.submission_status not null default 'submitted',
  created_at timestamptz not null default now(),
  unique (challenge_id, builder_id)
);
create index submissions_challenge_idx on public.submissions (challenge_id);

-- ── Screenings (AI output for a submission) ────────────────────────────
create table public.screenings (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null unique references public.submissions (id) on delete cascade,
  resume_fit jsonb,
  code_scores jsonb, -- { code_quality, problem_solving, tests_docs } 0–100
  code_summary text,
  strengths text[] not null default '{}',
  weaknesses text[] not null default '{}',
  probe_points text[] not null default '{}',
  red_flags text[] not null default '{}',
  model text,
  created_at timestamptz not null default now()
);

-- ── Interviews ─────────────────────────────────────────────────────────
create table public.interviews (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions (id) on delete cascade,
  mode public.interview_mode not null default 'voice',
  status public.interview_status not null default 'scheduled',
  started_at timestamptz,
  ended_at timestamptz,
  transcript jsonb not null default '[]'::jsonb,
  integrity jsonb not null default '{}'::jsonb,
  scores jsonb,
  summary text,
  ask_in_interview text,
  created_at timestamptz not null default now()
);
create index interviews_submission_idx on public.interviews (submission_id);

-- ── Shortlists ─────────────────────────────────────────────────────────
create table public.shortlists (
  id uuid primary key default gen_random_uuid(),
  role_id uuid not null unique references public.roles (id) on delete cascade,
  generated_at timestamptz not null default now(),
  funnel jsonb not null default '{}'::jsonb,
  ranking jsonb not null default '[]'::jsonb,
  report_md text,
  published boolean not null default false
);

-- ── Jobs queue (one worker, one job at a time) ─────────────────────────
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  type public.job_type not null,
  ref_id uuid not null,
  status public.job_status not null default 'queued',
  attempts int not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index jobs_status_idx on public.jobs (status, created_at);

-- ── AI call log ────────────────────────────────────────────────────────
create table public.ai_logs (
  id uuid primary key default gen_random_uuid(),
  prompt_name text not null,
  ref_id uuid,
  model text not null,
  input_tokens int,
  output_tokens int,
  latency_ms int,
  ok boolean not null,
  error text, -- short, sanitized error message (never prompt content or keys)
  created_at timestamptz not null default now()
);
create index ai_logs_created_idx on public.ai_logs (created_at desc);
create index ai_logs_ref_idx on public.ai_logs (prompt_name, ref_id, created_at desc);

-- keep jobs.updated_at fresh
create function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger jobs_touch before update on public.jobs
  for each row execute function public.touch_updated_at();
