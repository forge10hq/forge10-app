-- One-time, for a database seeded before the decision room existed: the FICTIONAL demo builders opt in to
-- sharing their (example.com) email, except #2, so both intro paths can be shown. Safe to run twice.
update public.submissions s set contact_consent = (s.id <> '00000000-0000-4000-8000-0000000f0002')
from public.profiles p
where p.id = s.builder_id and p.email like '%-demo@example.com'
  and s.id::text like '00000000-0000-4000-8000-0000000f00%';
