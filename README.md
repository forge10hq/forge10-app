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

Optional: `NEXT_PUBLIC_WEBSITE_URL` sets the marketing-site link on the landing page (default
`https://forge10-website.forge10hq.workers.dev`).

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
# local: the worker runs in the edge-runtime container (`npx supabase start`); run again after `db reset`
docker exec -i supabase_db_forge10-app psql -U postgres -d postgres \
  -v worker_url='http://kong:8000/functions/v1/worker' -v worker_secret="$WORKER_SECRET" \
  < supabase/setup/worker_cron.sql
```

The edge runtime reads `supabase/functions/.env` when it starts: after changing it, `npx supabase stop && npx supabase start`.
After changing function code, `docker restart supabase_edge_runtime_forge10-app`.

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
- **Guest link (testing):** an admin can call `select public.create_guest_link('<interview id>', 7)` (signed in,
  e.g. from the browser console via `supabase.rpc`) to get a token; `/guest#t=<token>` then signs the visitor in as
  that builder and opens the interview, with no sign-in email. Reusable until it expires (1–14 days) or
  `revoke_guest_links('<interview id>')`; builder accounts only; only a hash is stored. The `guest` function checks it.

### Shortlist, publish, feedback (Week 4)

Admin → **Shortlist** on a role (`/admin/shortlist?role=…`):

1. **Build report** queues a `build_report` job: every candidate with a scored interview is ranked by the scoring
   formula (overrides included; ties: interview score, then who submitted first). Anyone whose interview shows they
   could not explain their own code (`understanding_of_own_code` < 40) is never shortlisted. The Report Writer
   (`GEMINI_MODEL_REPORT`) sees only `C1…C10` and redacted notes; names are attached afterwards. Then a
   `write_feedback` job drafts feedback (two strengths, one improvement, never scores) for every screened builder.
2. Preview the draft (same page the company will see), then **Publish to company**. Only now does the company's
   Shortlist tab show names, code, transcripts and scores, and only for the ranked candidates.
3. **Close role & release feedback**: builders see their feedback on My applications; everyone not shortlisted is
   marked not selected.

`/admin/prompts` shows the prompt files (served by the `files` function, not the public site) and every AI call
with errors and latency. Résumés open through 60-second signed links from the `files` function.

Then:

```bash
npm run dev                       # http://localhost:3000
```

Sign-in emails land in the local inbox at http://127.0.0.1:54324.

### macOS: Docker needs access to the Desktop folder

If `supabase start` fails with `mkdir /host_mnt/Users/<you>/Desktop: operation not permitted`, macOS is
blocking Docker from the Desktop folder. Fix: System Settings → Privacy & Security → Files and Folders →
Docker → turn on **Desktop Folder** (or give Docker Full Disk Access), then restart Docker Desktop.
Fallback without Docker access: `npx supabase start -x edge-runtime,studio`, then serve a function with Deno via
`scripts/dev-function.sh <name> <port>` and point the worker URL / `NEXT_PUBLIC_FUNCTIONS_URL` at it.

## Demo data (fictional)

`supabase/seed.sql` loads fictional data on `npm run db:reset` (and once on hosted, with `--include-seed`):

- `forge10hq+demo@gmail.com`: owner of "TiffinRoute (demo)" with one live role and one draft role. On hosted, its sign-in
  link arrives in the `forge10hq@gmail.com` inbox. A database seeded with the old `demo-founder@example.com` owner needs
  `supabase/setup/demo_owner_email.sql` once.
- 12 fictional builders with screened and interviewed submissions, transcripts and evidence: the 10 sample
  candidates from `design/Shortlist.png` plus 2 who could not explain their code; 4 more only registered.
- Admin: any email in the `admin_emails` table (`forge10hq@gmail.com`). Sign in with it to see `/admin`.

Week 2 test fixtures (public, fictional): `github.com/forge10hq/forge10-test-slot-booker-{great,average,weak,template,wrong}`.
Sign up as a builder with any `*@example.com` address, submit one of them on `/challenge?id=00000000-0000-4000-8000-0000000c4a01`,
then run screening from `/admin` → **Screening**.

## Deploy (hosted)

Live app: **https://forge10-app.forge10hq.workers.dev** (noindex). Ask the founders before each step. Nothing secret
is ever printed or committed.

| Piece | Where | How |
|---|---|---|
| Database | Supabase project `qxvnducprgxxlyojwzzq` | `npx supabase link --project-ref qxvnducprgxxlyojwzzq`, then `npx supabase db push --remote` (`--include-seed` the first time) |
| Function secrets | Supabase | fill `supabase/functions/.env.hosted` (gitignored), then `npx supabase secrets set --env-file supabase/functions/.env.hosted` |
| Edge Functions | Supabase | `npx supabase functions deploy --use-api` (all five: worker, interview, generate-challenge, files, guest) |
| Worker wake-up | hosted Vault + pg_cron | run `supabase/setup/worker_cron.sql` against hosted with `worker_url='https://qxvnducprgxxlyojwzzq.supabase.co/functions/v1/worker'` and the same `WORKER_SECRET` (psql with `-v`, or `npx supabase db query --remote --file` on a filled-in temporary copy that is deleted right after) |
| Sign-in email | Supabase → Authentication | custom SMTP: Gmail `smtp.gmail.com:465` with an app password; Site URL + redirect `https://forge10-app.forge10hq.workers.dev/**` |
| Frontend | Cloudflare Worker `forge10-app` (static assets) | public values in `.env.production.local`, then `npm run build && npx wrangler deploy` |

`/demo` is public and static: fictional data in `lib/demo/shortlist.ts`, no database. Decisions there stay in the visitor's browser.
When the main Gemini model is overloaded, challenge generation retries on `GEMINI_FALLBACK_MODEL` (default: `GEMINI_MODEL_CODE`).

`public/_headers` sends `X-Robots-Tag: noindex, nofollow` on every page; `robots.txt` disallows everything.

### Switching to the paid Gemini tier

1. In Google AI Studio, set up billing on the same project (Cloud Billing account + prepaid credit). The API key
   does not change.
2. `AI_TIER=paid` in the function secrets, and `NEXT_PUBLIC_AI_TIER=paid` for the frontend build: the pilot banner
   disappears and the consent text drops the "free tier may use data" line. Redeploy.
3. Optional: stronger models per brain (`GEMINI_MODEL_CODE`, `_RESUME`, `_INTERVIEW`, `_SCORE`, `_REPORT`).

### Before the first real pilot

Notes only: do these when the founders say so.

- [ ] Keep the fictional seed role as a clearly labelled **demo** to show founders: rename the company
      "TiffinRoute (demo)" to **"Demo Startup"** and start the role title with **"[Demo]"**. Its shortlist is
      already published, so the company view of it is ready to show.
- [ ] Remove only the hosted end-to-end test role "Junior Backend Developer (hosted E2E test)"
      (`7e74a9aa-3964-45c1-b134-7149a5453a85`) and its 4 builders: `kavya.menon.test@`, `rohan.das.test@`,
      `sneha.kulkarni.test@`, `farah.qureshi.test@example.com` (submissions, résumé files, interviews, shortlist,
      feedback, auth users).
- [ ] Customise the Supabase email templates (Authentication → Emails → Templates) with Forge10 branding, e.g.
      subject "Your Forge10 sign-in link", for both **Magic link** and **Confirm signup** (first-time users get the
      second one).
- [ ] Switch to the paid Gemini tier (above).

Done: the résumé brain moved from `gemini-3.8-flash` (56 s average, one timeout) to `gemini-3.1-flash-lite`
(about 3 s), on hosted and locally.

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
