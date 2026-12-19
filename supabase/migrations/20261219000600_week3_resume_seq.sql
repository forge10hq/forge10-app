-- Week 3 fix: a reloaded interview room must continue the turn numbering, or its turns are skipped as
-- "already stored". my_interviews now returns the last stored turn number.
drop function public.my_interviews();
create function public.my_interviews() returns table (
  id uuid, submission_id uuid, challenge_id uuid, challenge_title text, company_name text,
  status public.interview_status, mode public.interview_mode, ready boolean,
  expires_at timestamptz, started_at timestamptz, ended_at timestamptz,
  repo_url text, repo_sha text, files text[], question_number int, planned_questions int, turn_seq int
)
language sql stable security definer set search_path = '' as $$
  select i.id, s.id, ch.id, ch.title, co.name, i.status, i.mode, i.plan is not null,
         i.expires_at, i.started_at, i.ended_at, s.repo_url,
         sc.repo_manifest ->> 'sha',
         coalesce(array(select jsonb_array_elements(sc.repo_manifest -> 'files') ->> 'path'), '{}'),
         i.question_number,
         coalesce(jsonb_array_length(i.plan -> 'questions'), 0),
         i.turn_seq
  from public.interviews i
  join public.submissions s on s.id = i.submission_id
  join public.challenges ch on ch.id = s.challenge_id
  join public.roles r on r.id = ch.role_id
  join public.companies co on co.id = r.company_id
  left join public.screenings sc on sc.submission_id = s.id
  where s.builder_id = auth.uid()
  order by i.created_at desc;
$$;
revoke execute on function public.my_interviews() from anon;
