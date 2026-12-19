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
GEMINI_LIVE_MODEL=
GITHUB_TOKEN=
AI_TIER=free
ADMIN_EMAILS=forge10hq@gmail.com
```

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

## Demo data (local only)

`supabase/seed.sql` loads fictional data on `npm run db:reset`:

- `demo-founder@example.com`: owner of "TiffinRoute (demo)" with one live role and one draft role.
- 10 fictional builders (Ananya R. … Harsh V.) with screened and interviewed submissions.
- Admin: any email in the `admin_emails` table (`forge10hq@gmail.com`). Sign in with it to see `/admin`.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Next.js dev server |
| `npm run check` | typecheck + lint + unit tests + static build |
| `npm run test` | unit tests (scoring, schema helpers) |
| `npm run test:db` | RLS tests in `supabase/tests` (pgTAP) |
| `npm run db:reset` | re-apply migrations + seed |
| `npm run db:types` | regenerate `lib/database.types.ts` after a migration |
| `npm run functions:serve` | serve Edge Functions locally with `supabase/functions/.env` |

If Docker cannot mount the project folder, run the DB tests with
`docker exec -i supabase_db_forge10-app psql -U postgres -d postgres < supabase/tests/rls_test.sql`.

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
- `AI_TIER=free` shows the Pilot / test mode banner: use test data or consenting pilot participants only.
- Feature branches, small commits, never force-push `main`, ask before deploying.
