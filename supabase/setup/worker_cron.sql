-- One-time setup per environment: tell the database where the worker is and how to authenticate.
-- Values go into Supabase Vault (encrypted), never into git. The cron job itself is created by the
-- week2 migration and does nothing until both secrets exist.
--
-- Local (worker served by Deno on the host, port 8788):
--   docker exec -i supabase_db_forge10-app psql -U postgres -d postgres \
--     -v worker_url='http://host.docker.internal:8788' -v worker_secret="$WORKER_SECRET" < supabase/setup/worker_cron.sql
-- Local (worker in the edge-runtime container):  worker_url='http://kong:8000/functions/v1/worker'
-- Hosted (ask before running): worker_url='https://<project-ref>.supabase.co/functions/v1/worker'
--   and `supabase secrets set WORKER_SECRET=...` with the same secret.

delete from vault.secrets where name in ('forge10_worker_url', 'forge10_worker_secret');
select vault.create_secret(:'worker_url', 'forge10_worker_url', 'Forge10 worker endpoint');
select vault.create_secret(:'worker_secret', 'forge10_worker_secret', 'Forge10 worker shared secret');
select name from vault.secrets where name like 'forge10_worker_%' order by name;
