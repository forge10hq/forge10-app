# FORGE10 — Product Prototype Master Spec

> **For Claude Code.** Read this whole file before writing any code. Start in **plan mode**: propose the plan for the current week, wait for approval, then build. Work one week at a time. Do not jump ahead.

---

## 0. What Forge10 is (one paragraph)

Forge10 is an AI hiring pipeline for Indian startups (5–50 people) hiring junior developers (interns, freshers, 0–2 years). A company explains a role and a real problem. Our AI turns it into a small real-work challenge. Builders from across India solve it. AI screens their resume and code, then runs an AI interview **about their own code**. The company receives a refined shortlist of the best candidates, each with code, interview transcript and a score breakdown. Promise to builders: you are judged on your work, not your college.

**Pipeline:** Role intake → AI challenge → Submissions → AI screening (resume + code) → AI interview → Shortlist report.

---

## 1. Hard rules (read first)

1. **₹0 budget for the prototype.** Only free tiers: Cloudflare Workers (static assets), Supabase Free, Gemini API free tier, GitHub API. No paid service without asking.
2. **Never expose secrets.** API keys live only in `.env.local` (frontend public keys only) and **Supabase Edge Function secrets** (Gemini key, GitHub token, service role key). `.env*` must be in `.gitignore`. Never print keys in logs.
3. **Verify current docs before using any external API.** Model IDs and limits change often. Before writing Gemini, Gemini Live, Supabase or Cloudflare code, check the official docs for: current model IDs, the Live API connection method (ephemeral tokens), structured JSON output, and free-tier limits. Put model IDs in env vars, never hard-code them.
4. **Design quality is a requirement, not polish.** The product must look as good as the Forge10 website (`~/Desktop/Forge10`). No default-looking shadcn screens, no gradients, no emoji, no "AI startup purple".
5. **Small commits, clear messages, feature branches.** Two founders work on this repo. Never force-push `main`. Ask before deploying.
6. **Candidate data is sensitive.** Consent screen before submission and before interview. College name, gender, city must never influence any score.
7. **Free-tier AI data warning.** Free-tier Gemini may use data for model improvement. Add an env flag `AI_TIER=free|paid`. While `free`, show a small "Pilot / test mode" banner in the app and only use test or consenting pilot data. Switching to `paid` must need only a config change.

---

## 2. Tech stack (decided — do not change without asking)

| Layer | Choice | Notes |
|---|---|---|
| Framework | **Next.js (App Router) + TypeScript**, `output: 'export'` (static) | Same as the website. No server components that need a server at runtime. |
| Styling | **Tailwind CSS** + **shadcn/ui** (restyled to Forge10 tokens) + **Motion** + **Lucide** icons | |
| Hosting | **Cloudflare Workers static assets** via `wrangler.jsonc` (same as website) | Static export avoids the 3 MB Worker limit on the free plan. |
| Backend | **Supabase**: Postgres + Auth + Storage + **Edge Functions (Deno)** + RLS | All AI calls and GitHub fetches run in Edge Functions. |
| AI (text) | **Gemini Flash** (current model ID from docs) via one provider module | Structured JSON output with schemas. |
| AI (voice) | **Gemini Live API** (current Live model ID from docs) | Browser connects with a short-lived **ephemeral token** minted by an Edge Function. Never ship the API key to the browser. |
| Code access | **GitHub REST API** (public repos only) | Fine-grained token, read-only public access. |

**Routing note (static export):** no dynamic route segments that need runtime params. Use query params instead, e.g. `/company/role?id=…`, `/interview?id=…`.

**AI provider abstraction:** create `supabase/functions/_shared/ai.ts` exposing `generateJSON(promptName, input, schema)` and `liveToken(sessionConfig)`. Everything else calls only these. Switching to Claude/OpenAI later must touch only this file.

---

## 3. Environment variables

**Frontend (`.env.local`, public only):**
```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
NEXT_PUBLIC_AI_TIER=free
NEXT_PUBLIC_SITE_URL=
```

**Supabase Edge Function secrets (`supabase secrets set`):**
```
GEMINI_API_KEY=
GEMINI_TEXT_MODEL=        # from docs, e.g. current Flash ID
GEMINI_LIVE_MODEL=        # from docs, current Live model ID
GITHUB_TOKEN=
AI_TIER=free
ADMIN_EMAILS=forge10hq@gmail.com,<cofounder email>
```

Create `.env.example` with the keys and no values.

---

## 4. Design system (match the website exactly)

**First step of Week 1:** open `~/Desktop/Forge10` (the website repo), read its Tailwind config / global CSS / `src/content.ts`, and copy its tokens, fonts and component styles into this app. If anything differs from below, **the website wins**.

Fallback tokens:
- Paper background `#F4EFE6` (subtle graph-paper grid on marketing-like pages only), card surface `#FBF8F3`
- Ink `#16120F` (text, 2px borders, hard shadows)
- Ember `#FF5B1F` (fills, bars, highlights) · Ember text on light `#B03A0A` (meets contrast)
- Muted text `#5A514A` · Hairlines `#D8CFC2`
- Fonts: **Bricolage Grotesque** (UI + headings), **JetBrains Mono** (labels, eyebrows, numbers in tables), **Space Grotesk 700** (FORGE10 wordmark only)
- Signature look: 2px ink borders, hard offset shadow `6px 6px 0 #16120F`, square corners (radius 0–4px), mono uppercase eyebrows, highlighter accents. No gradients, no glassmorphism, no emoji.
- Logo: anvil + ember bar + three sparks (SVG in website repo). Reuse it.

**Component rules:**
- Restyle shadcn primitives (Button, Input, Textarea, Select, Dialog, Tabs, Toast, Table, Badge, Progress, Skeleton) to the tokens. Primary button: ink fill, paper text, hard shadow that shifts on press. Secondary: paper fill, ink border.
- Every screen has **loading (skeletons), empty and error states**. No blank screens, no raw error text.
- Motion: short (150–300 ms) fades/rises on cards and step changes; respect `prefers-reduced-motion`.
- Fully responsive. Builder screens must be excellent on a 390 px phone.
- Accessibility: real buttons/links/labels, visible focus rings, 4.5:1 text contrast, aria-labels on icon buttons.

**Reference for the shortlist report:** the design "Forge10 — Sample shortlist" (funnel numbers, scoring chips, top-3 cards with score bars + strengths + watch-out + "ask in interview", ranks 4–10 table). The founder will share screenshots; match that layout.

---

## 5. Users and auth

Three roles stored in `profiles.role`: `company`, `builder`, `admin`.
- Auth: Supabase Auth with **email magic link** (and Google sign-in if it is free and simple).
- On first login, onboarding asks "I'm hiring" or "I'm a builder" and creates the profile.
- `admin` = any email in `ADMIN_EMAILS`.

---

## 6. Database (Postgres, all tables with RLS on)

```
profiles(id uuid pk = auth.uid, role text, full_name, email, created_at)

companies(id, owner_id → profiles, name, website, size_band, about, created_at)

roles(id, company_id, title, level, location_type, problem_statement, must_have_skills text[],
      nice_to_have text[], first_month_work, stack text[], status: draft|challenge_ready|live|screening|interviewing|shortlisted|closed,
      deadline, created_at)

challenges(id, role_id, title, brief_md, deliverables_md, starter_notes_md, time_limit_hours,
           rubric jsonb, status: draft|approved, ai_version, created_at, approved_at)

builders(id = profiles.id, full_name, phone_optional, college_optional, grad_year_optional,
         github_username, links jsonb, created_at)
         -- college fields are for display/logistics only, NEVER sent to scoring prompts

submissions(id, challenge_id, builder_id, repo_url, resume_path, notes, consent_at,
            status: submitted|screening|screened|invited|interviewed|shortlisted|rejected|flagged, created_at)

screenings(id, submission_id, resume_fit jsonb, code_scores jsonb, code_summary, strengths text[],
           weaknesses text[], probe_points text[], red_flags text[], model, created_at)

interviews(id, submission_id, mode: voice|text, status: scheduled|in_progress|completed|abandoned,
           started_at, ended_at, transcript jsonb, integrity jsonb, scores jsonb, summary, ask_in_interview, created_at)

shortlists(id, role_id, generated_at, funnel jsonb, ranking jsonb, report_md, published bool)

jobs(id, type: screen|score_interview|build_report, ref_id, status: queued|running|done|failed,
     attempts int, last_error, created_at, updated_at)

ai_logs(id, prompt_name, ref_id, model, input_tokens, output_tokens, latency_ms, ok bool, created_at)
```

**RLS summary:**
- Company owners: full access to their own companies/roles/challenges; read submissions/screenings/interviews/shortlists for their roles **only after the shortlist is published** (before that, only counts).
- Builders: read live challenges; read/write only their own builder row, submissions and interviews; never see other builders or any scores until feedback is released.
- Admins: everything.
- Storage bucket `resumes` (private). Builders upload their own; signed URLs for admins/companies with access.

Write migrations in `supabase/migrations/`, plus `supabase/seed.sql` with **fictional** demo data (one sample company, one role, the 10 sample candidates: Ananya R., Mohit K., Sana F., Rohit P., Priya S., Arjun M., Kavya N., Imran H., Divya T., Harsh V.).

---

## 7. Scoring (single source of truth)

`overall = 0.30 × code_quality + 0.30 × problem_solving + 0.25 × interview + 0.15 × tests_docs` (each 0–100, round half up).

- `code_quality`, `problem_solving`, `tests_docs` come from the Code Screener.
- `interview` comes from the Interview Scorer.
- **Resume does not add points.** It gives fit notes and flags only (avoids credential bias).
- Put the formula in one shared module with unit tests. Check: (93, 90, 92, 85) → 91; (88, 92, 80, 88) → 87.

---

## 8. The 5 AI brains

Each brain = one prompt file in `supabase/functions/_shared/prompts/<name>.md` + a JSON schema in `schemas.ts` + one Edge Function. All outputs are **strict JSON** validated with zod; on invalid output retry once with the validation error appended. Log every call to `ai_logs`.

**Global rules for every prompt:** be specific and evidence-based (quote file names / lines / transcript moments); never mention or infer college, gender, age, location, name origin; if evidence is missing, say so instead of guessing; write for a busy startup founder.

### 8.1 Challenge Generator — `generate-challenge`
- **Input:** role fields (title, level, problem_statement, first_month_work, stack, must-have skills).
- **Output:** `{ title, brief_md, deliverables_md, starter_notes_md, time_limit_hours (24–72), rubric: { code_quality, problem_solving, tests_docs: [{criterion, what_good_looks_like}] }, interview_focus: string[] }`
- Rules: a realistic mini-version of the company's real problem, solvable in the time limit by a strong junior, needs no access to the company's code, includes at least 2 edge cases, allows AI tools but requires a README explaining decisions.
- Company can edit every field before approving. Regenerate button with optional instruction ("make it easier", "more frontend").

### 8.2 Resume Screener — inside `screen-submission`
- **Input:** resume PDF (sent to Gemini as a file) with college/name redacted by instruction, the role's skills.
- **Output:** `{ skills_found: string[], relevant_projects: string[], fit_notes: string, flags: string[] }`. No score.

### 8.3 Code Screener — inside `screen-submission`
- **Fetch:** GitHub tree for `repo_url` → skip `node_modules`, `dist`, `build`, `.git`, lockfiles, binaries, images, files > 100 KB → prioritise README, then source files by relevance → cap total at ~150 KB. Record what was skipped.
- **Input:** challenge brief + rubric + selected files.
- **Output:** `{ code_quality, problem_solving, tests_docs (0–100 each), summary (≤3 lines), strengths: string[≤3], weaknesses: string[≤3], probe_points: string[4–6] (specific things to ask about in the interview, tied to files), red_flags: string[] (e.g. repo doesn't run the brief, copied template, empty README) }`
- **Do not execute candidate code** in this prototype.

### 8.4 Interviewer — `interview-token` + browser client
- Runs only for candidates the admin/company invites (top ~15–20).
- **Max 15 minutes, 5–6 main questions**, generated from `probe_points` and the challenge `interview_focus`, plus adaptive follow-ups ("why that choice?", "what breaks at 10× load?", "walk me through this function").
- Tone: friendly, calm, plain English; candidate may answer in English or Hinglish.
- Opening: introduce itself as Forge10's AI interviewer, say it's being transcribed and scored, confirm consent.
- **Voice mode (primary):** Gemini Live via ephemeral token from `interview-token` Edge Function. System instruction = interviewer prompt + candidate's probe points (no resume, no college). Stream transcript into `interviews.transcript`.
- **Text mode (fallback):** same brain, chat UI, used when mic is unavailable or Live fails. Feature flag `INTERVIEW_MODE=voice|text`.
- **Integrity signals** (store in `integrity`, do NOT auto-reject): tab/window blur count, paste events (text mode), long silences, unusually long pauses before answers. Shown to admin as context, never as a verdict.
- Candidate sees a timer, current question number, mic level, and a clear "end interview" button.

### 8.5 Interview Scorer + Report Writer — `score-interview`, `build-report`
- **Scorer input:** transcript + probe points + challenge. **Output:** `{ interview (0–100), understanding_of_own_code, communication, depth, evidence: [{quote, why}], concerns: string[], ask_in_interview: string }`
- **Report writer:** ranks by `overall`, picks top 10, builds funnel numbers, and writes per-candidate `strengths`, `watch_out`, `ask_in_interview` in ≤2 short lines each. Output stored in `shortlists.ranking` + `report_md`.

### Free-tier rate limits
Free tier allows only a few requests per minute. All screening/scoring goes through the `jobs` table: admin clicks "Run screening" → jobs are queued → a worker function processes **one job at a time** with backoff on 429 errors → UI polls status and shows progress ("Screening 12 / 41"). Never fire dozens of parallel AI calls.

---

## 9. Screens

### Public
- `/` minimal app landing (link back to website), sign in.
- `/challenges` list of live challenges (role, company, time limit, deadline, tags). `/challenge?id=` detail with brief, deliverables, rules, "Start / Submit" CTA.

### Company
1. `/company/onboarding` company details.
2. `/company/new-role` **role intake** as a friendly step-by-step form (feels like a conversation): role basics → the real problem → what the first month looks like → stack & must-haves → review.
3. `/company/role?id=` tabs:
   - **Challenge**: AI draft with inline editing, "Regenerate with instruction", Approve & go live.
   - **Pipeline**: live funnel counters (registered, submitted, screened, interviewed, shortlisted) and status timeline. Before publishing, companies see counts only.
   - **Shortlist**: the report (see §4 reference) once published. Each candidate opens a drawer with: code link, file-level strengths, interview transcript with highlighted evidence, integrity notes, resume (signed URL).
4. `/company` dashboard: all roles with status chips.

### Builder
1. `/builder/onboarding` name, GitHub username, links (college optional, clearly marked "not used for scoring").
2. `/challenge?id=` → **submit**: repo URL (validated: public GitHub, exists), resume PDF upload (≤5 MB), notes, consent checkbox.
3. `/builder` "My applications": status per challenge with friendly copy ("Your code is being reviewed").
4. `/interview?id=` pre-check (mic test, rules, consent) → interview room → done screen.
5. Feedback view: after the role closes, each builder sees their own strengths and one improvement (builders must always get something back).

### Admin (founders)
- `/admin` all roles, all submissions, queue status.
- Run screening, invite to interview, override any score with a reason (stored), regenerate report, publish shortlist.
- `/admin/prompts` read-only view of current prompt files and recent `ai_logs` (cost/latency/errors).

---

## 10. Folder structure

```
forge10-app/
  app/                    # Next.js routes (static export)
  components/             # ui/ (restyled shadcn), forge/ (logo, cards, score-bar, funnel, etc.)
  lib/                    # supabase client, scoring.ts (+ tests), types, utils
  supabase/
    migrations/
    seed.sql
    functions/
      _shared/            # ai.ts, schemas.ts, prompts/*.md, github.ts, scoring.ts, cors.ts
      generate-challenge/
      screen-submission/
      worker/             # processes jobs one by one
      interview-token/
      score-interview/
      build-report/
  public/
  wrangler.jsonc
  .env.example
  README.md               # setup steps for a new teammate
```

---

## 11. Build order (one week at a time)

### Week 1: Foundation + company side
- Repo setup, design tokens copied from website, restyled UI kit, layout shell, logo, "Pilot / test mode" banner.
- Supabase project wiring, migrations, RLS, seed data, magic-link auth, onboarding with roles.
- Company: onboarding, new-role intake, **Challenge Generator** end-to-end with edit + approve.
- **Done when:** a company can sign in, describe a role, get an AI challenge, edit it and set it live; screens look like the website.

### Week 2: Builder side + AI screening
- Public challenges list/detail, builder onboarding, submission with resume upload + consent.
- `jobs` queue + worker, GitHub fetcher, **Resume Screener + Code Screener**, admin screening page with progress.
- **Done when:** 5 test submissions (use your own small public repos) get screened with scores, strengths, weaknesses and probe points visible to admin.

### Week 3: AI interview
- `interview-token`, pre-check page, **voice interview** with Gemini Live, live transcript, timer, integrity signals; **text fallback**.
- **Interview Scorer**.
- **Done when:** you can complete a 10–15 min voice interview about your own test repo and see a scored transcript with evidence.

### Week 4: Shortlist report + polish
- **Report Writer**, shortlist page matching the sample design, candidate drawer, publish flow, builder feedback view.
- Admin overrides, `/admin/prompts`, empty/loading/error states everywhere, mobile pass, accessibility pass, Lighthouse ≥ 90.
- Deploy frontend to Cloudflare Workers (static), functions to Supabase. Keep `noindex` until founders say otherwise.
- **Done when:** one full fake role runs end to end with the 10 seed candidates and the report looks as good as the sample.

---

## 12. Quality checklist (run before saying a week is done)

- `npm run build` passes, typecheck and lint clean, scoring unit tests pass.
- Every page checked at 390 px and 1440 px, no horizontal scroll.
- No secrets in the repo (`git grep` for key patterns).
- Every AI call validated by schema, logged, and retried once on bad JSON.
- No prompt ever receives college, name origin, gender or city.
- Report a short summary to the founders: what was built, what to test, known gaps, next step.

---

## 13. Out of scope for the prototype

Running candidate code, payments, emails beyond auth, mobile apps, multi-language UI, video recording, company team seats, integrations (ATS, Slack). Note ideas in `IDEAS.md` instead of building them.
