# Forge10 app

AI hiring pipeline for Indian startups hiring junior developers. Product spec: `FORGE10_APP_SPEC.md`.

**Stack:** Next.js 16 (App Router, static export) · Tailwind 4 · restyled shadcn/ui · Motion · Supabase (Postgres, Auth, Storage, Edge Functions) · Gemini API.

## Setup (new teammate)

Requirements: [mise](https://mise.jdx.dev) and Docker Desktop.

```bash
mise install                      # Node 24 + Deno 2 (pinned in mise.toml)
npm install
npm run db:start                  # local Supabase in Docker (first run downloads images)
cp .env.example .env.local        # then fill in from `npx supabase status`
```

`.env.local` (public values only):

```
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=<ANON_KEY from `npx supabase status`>
NEXT_PUBLIC_AI_TIER=free
NEXT_PUBLIC_SITE_URL=http://localhost:3000
```

Edge Function secrets go in `supabase/functions/.env` (gitignored, never commit):

```
GEMINI_API_KEY=<from Google AI Studio>
GEMINI_TEXT_MODEL=gemini-3.8-flash
GEMINI_LIVE_MODEL=gemini-live-1        # voice interviews (Gemini Live)
GEMINI_THINKING_LEVEL=low            # optional; faster screening. Empty = model default
GEMINI_MODEL_CODE=                   # optional per-brain model; empty = GEMINI_TEXT_MODEL
GEMINI_MODEL_RESUME=                 # optional per-brain model; empty = GEMINI_TEXT_MODEL
GEMINI_MODEL_INTERVIEW=              # text-mode interviewer; empty = GEMINI_TEXT_MODEL
GEMINI_MODEL_SCORE=                  # interview scorer; empty = GEMINI_TEXT_MODEL
GITHUB_TOKEN=                        # fine-grained, "Public repositories (read-only)"
AI_TIER=free
ADMIN_EMAILS=forge10hq@gmail.com
WORKER_SECRET=<openssl rand -hex 32> # shared with the database, see below
```

### Screening worker (Week 2)

Screening runs through a `jobs` queue. A `worker` Edge Function takes one job at a time; the database
wakes it every minute (pg_cron) and right after **Run screening**. Tell the database where the worker is,
once per environment. The values go into Supabase Vault, never into git:

```bash
# worker served locally by Deno on port 8788 (see "Edge Functions without Docker access" below)
docker exec -i supabase_db_forge10-app psql -U postgres -d postgres \
  -v worker_url='http://host.docker.internal:8788' -v worker_secret="$WORKER_SECRET" \
  < supabase/setup/worker_cron.sql
```

With the edge-runtime container working, use `worker_url='http://kong:8000/functions/v1/worker'` instead.

**Free-tier limit:** daily quotas are per project *and per model* (e.g. `gemini-3.8-flash`: 20 requests/day),
and a submission needs 2 (code + resume). If one model's quota is used up, point `GEMINI_MODEL_CODE` /
`GEMINI_MODEL_RESUME` at another model; each screening records which model produced which part. When the limit is hit the queue waits and retries every 15 minutes
without spending retry attempts; the admin page says so.

### AI interview (Week 3)

Admin → Screening → open a submission → **Interview** tab → **Invite to interview**, or use the
"Top N · Invite to interview" control on the Screening page for the best screened submissions by code score. A `plan_interview` job reads the exact screened files and writes 5–6 questions
tied to file + lines. The builder sees **Start your interview** on My applications, does a pre-check
(consent, mic test, voice or text) and talks to the interviewer at `/interview?id=…`.

- **Voice:** the `interview` function mints a single-use Gemini Live token with the whole setup locked in
  (instruction, tools, transcription). The browser connects with it; the API key never leaves the server.
  The browser reports the transcript (append-only RPC, server timestamps).
- **Text:** the `interview` function writes every turn itself, so the transcript cannot be edited.
- **Finish** queues a `score_interview` job: the transcript is redacted, scored, and every evidence quote is
  checked against what the candidate actually said (unmatched quotes are dropped).
- Free tier: about 20 Live sessions/day, and a text interview uses ~10–20 calls of `GEMINI_MODEL_INTERVIEW`.

Then:

```bash
npm run dev                       # http://localhost:3000
```

Sign-in emails land in the local inbox at http://127.0.0.1:54324.

### macOS: Docker needs access to the Desktop folder

If `supabase start` fails with `mkdir /host_mnt/Users/<you>/Desktop: operation not permitted`, macOS is
blocking Docker from the Desktop folder. Fix: System Settings → Privacy & Security → Files and Folders →
Docker → turn on **Desktop Folder** (or give Docker Full Disk Access), then restart Docker Desktop.
Until then, `npx supabase start -x edge-runtime,studio` runs everything except Edge Functions and Studio.

**Edge Functions without Docker access:** serve each with Deno directly (reads `supabase/functions/.env`
and the local keys from `supabase status`, prints nothing secret):

```bash
scripts/dev-function.sh worker 8788       # the queue worker (the database calls it)
scripts/dev-function.sh interview 8789    # the browser calls it: set NEXT_PUBLIC_FUNCTIONS_URL=http://127.0.0.1:8789 in .env.local
```

`NEXT_PUBLIC_FUNCTIONS_URL` only works against a local Supabase URL; leave it empty once the edge runtime runs.

## Demo data (local only)

`supabase/seed.sql` loads fictional data on `npm run db:reset`:

- `demo-founder@example.com`: owner of "TiffinRoute (demo)" with one live role and one draft role.
- 10 fictional builders (Ananya R. … Harsh V.) with screened and interviewed submissions.
- Admin: any email in the `admin_emails` table (`forge10hq@gmail.com`). Sign in with it to see `/admin`.

Week 2 test fixtures (public, fictional): `github.com/forge10hq/forge10-test-slot-booker-{great,average,weak,template,wrong}`.
Sign up as a builder with any `*@example.com` address, submit one of them on `/challenge?id=00000000-0000-4000-8000-0000000c4a01`,
then run screening from `/admin` → **Screening**.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Next.js dev server |
| `npm run check` | typecheck + lint + unit tests + static build |
| `npm run test` | unit tests (scoring, schemas, redaction, GitHub file selection, backoff) |
| `npm run test:db` | RLS tests in `supabase/tests` (pgTAP) |
| `npm run db:reset` | re-apply migrations + seed |
| `npm run db:types` | regenerate `lib/database.types.ts` after a migration |
| `npm run functions:serve` | serve Edge Functions locally with `supabase/functions/.env` |

If Docker cannot mount the project folder, run the DB tests with
`docker exec -i supabase_db_forge10-app psql -U postgres -d postgres < supabase/tests/rls_test.sql`
(and the same for `week2_test.sql`).

## Layout

```
app/                  routes (static export; dynamic ids use ?id=)
components/ui/        shadcn primitives restyled to Forge10 tokens
components/forge/     logo, shell, pilot banner, states, status chips, tag input
lib/                  supabase client, auth context, scoring (re-export), generated DB types
supabase/migrations/  schema + RLS (all tables have RLS on)
supabase/functions/   Edge Functions; _shared/ai.ts is the only file that talks to the AI provider
supabase/tests/       pgTAP RLS tests
```

## Rules that matter

- Secrets live only in `supabase/functions/.env` (local) and `supabase secrets set` (hosted). Never in the frontend.
- Model IDs come from env vars. All AI output is validated with zod, retried once on bad JSON, and logged to `ai_logs`.
- No prompt ever receives college, name, gender or city. The resume never adds points.
- Redaction (`_shared/redact.ts`): repo files lose only the builder's own identity (name, GitHub handle, email,
  phone, college), so code meaning is kept; resume text also loses every email, phone, link and Indian place.
  A last check refuses to send a prompt that still contains identity.
- Candidate code is read, never run.
- `AI_TIER=free` shows the Pilot / test mode banner: use test data or consenting pilot participants only.
- Feature branches, small commits, never force-push `main`, ask before deploying.
