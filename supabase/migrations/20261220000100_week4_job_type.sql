-- Week 4: builder feedback is written by its own job (one AI call per 10 builders), after the report.
-- Separate file: a new enum value cannot be used in the transaction that adds it.
alter type public.job_type add value if not exists 'write_feedback';
