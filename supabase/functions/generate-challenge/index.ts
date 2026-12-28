/**
 * generate-challenge (spec §8.1): turn a role into a draft challenge, or regenerate the draft with
 * an optional instruction. Caller must own the role (checked through RLS) or be an admin.
 *
 * POST { role_id: uuid, instruction?: string, retry?: boolean }  →  202 { status: 'generating', run }
 *
 * The AI call takes 10–90+ s, so it runs in the background (EdgeRuntime.waitUntil) and the role
 * carries the state: roles.generation_status 'generating' → null (done) | 'failed' (+ generation_error).
 * The text so far is kept in roles.generation_preview about once a second, so the page can show it live.
 * The page polls the role. A run gets RUN_BUDGET_MS in total, inside the 150 s Free-plan wall clock;
 * Gemini timeouts / 5xx / short 429s are retried with backoff within that budget.
 * `retry: true` starts a fresh run even if one is still going; the older run then never writes.
 */
import '@supabase/functions-js/edge-runtime.d.ts';
import { withSupabase } from '@supabase/server';
import { z } from 'zod';
import { AiError, generateJSON } from '../_shared/ai.ts';
import { ChallengeOutput, fixEscapedNewlines, type ChallengeInput } from '../_shared/schemas.ts';
import { challengePreview } from '../_shared/preview.ts';
import { fail, json } from '../_shared/cors.ts';

const Body = z.object({
  role_id: z.uuid(),
  instruction: z.string().trim().max(300).optional(),
  retry: z.boolean().optional(),
});

const DAILY_LIMIT_PER_ROLE = 20;
/** Whole run, all attempts included. The platform stops the function at 150 s (Free plan). */
const RUN_BUDGET_MS = 130_000;
const PREVIEW_EVERY_MS = 1_000;
/** A 'generating' run older than this was killed by the platform: anyone may start a new one. */
const STALE_RUN_MS = 160_000;

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') return fail(405, 'method_not_allowed', 'Use POST.');

    const body = Body.safeParse(await req.json().catch(() => null));
    if (!body.success) return fail(400, 'bad_request', 'Missing or invalid role id.');
    const { role_id, instruction, retry } = body.data;

    // RLS-scoped read: returns nothing unless the caller owns this role (or is an admin).
    const { data: role, error: roleErr } = await ctx.supabase
      .from('roles')
      .select('id, title, level, problem_statement, first_month_work, stack, must_have_skills, nice_to_have, status, generation_status, generation_started_at')
      .eq('id', role_id)
      .maybeSingle();
    if (roleErr) return fail(500, 'db_error', 'Could not load the role. Please try again.');
    if (!role) return fail(404, 'not_found', 'Role not found.');
    if (!['draft', 'challenge_ready'].includes(role.status)) {
      return fail(409, 'role_live', 'This challenge is already live and can no longer be regenerated.');
    }
    if (!role.problem_statement?.trim()) {
      return fail(422, 'incomplete_role', 'Describe the real problem first, then generate the challenge.');
    }

    const admin = ctx.supabaseAdmin;
    const { data: existing } = await admin
      .from('challenges')
      .select('id, status, title, brief_md')
      .eq('role_id', role_id)
      .maybeSingle();
    if (existing?.status === 'approved') {
      return fail(409, 'already_approved', 'This challenge is already approved.');
    }

    // Free-tier guard: a daily cap per role (every attempt is logged in ai_logs).
    const since = new Date(Date.now() - 24 * 3600_000).toISOString();
    const { count } = await admin
      .from('ai_logs')
      .select('id', { count: 'exact', head: true })
      .eq('prompt_name', 'generate-challenge')
      .eq('ref_id', role_id)
      .gte('created_at', since);
    if ((count ?? 0) >= DAILY_LIMIT_PER_ROLE) {
      return fail(429, 'daily_limit', 'You have regenerated this challenge many times today. Edit it by hand, or try again tomorrow.');
    }

    // Double clicks join the run already going instead of starting a second AI call.
    const running =
      role.generation_status === 'generating' &&
      role.generation_started_at &&
      Date.now() - new Date(role.generation_started_at).getTime() < STALE_RUN_MS;
    if (running && !retry) return json({ status: 'generating' }, 202);

    const run = crypto.randomUUID();
    const { error: claimErr } = await admin
      .from('roles')
      .update({ generation_status: 'generating', generation_error: null, generation_preview: null, generation_started_at: new Date().toISOString(), generation_run: run })
      .eq('id', role_id);
    if (claimErr) return fail(500, 'db_error', 'Could not start generating. Please try again.');

    const input: ChallengeInput = {
      title: role.title,
      level: role.level,
      problem_statement: role.problem_statement,
      first_month_work: role.first_month_work,
      stack: role.stack ?? [],
      must_have_skills: role.must_have_skills ?? [],
      nice_to_have: role.nice_to_have ?? [],
      ...(instruction ? { instruction } : {}),
      ...(instruction && existing ? { previous_draft: { title: existing.title, brief_md: existing.brief_md } } : {}),
    };

    const work = generate(admin, role_id, run, input).catch((e) =>
      console.error('generate-challenge background run failed:', e instanceof Error ? e.message : 'unknown'),
    );
    // deno-lint-ignore no-explicit-any
    const rt = (globalThis as any).EdgeRuntime;
    if (rt?.waitUntil) rt.waitUntil(work);
    return json({ status: 'generating', run }, 202);
  }),
};

/** User-facing reason for a failed run. AiError messages are already safe, except raw upstream detail. */
function failureMessage(e: unknown): string {
  if (e instanceof AiError) {
    if (e.code === 'timeout') return 'The AI took too long to answer, even after retrying. Please try again in a minute.';
    if (e.code === 'upstream') return 'The AI service had a problem. Please try again in a minute.';
    return e.message;
  }
  return 'Something went wrong while writing the challenge. Please try again.';
}

// deno-lint-ignore no-explicit-any
async function generate(admin: any, role_id: string, run: string, input: ChallengeInput): Promise<void> {
  // Writes below only land while this run is still the current one (Retry supersedes it).
  const isCurrent = async () => {
    const { data } = await admin.from('roles').select('generation_run').eq('id', role_id).maybeSingle();
    return data?.generation_run === run;
  };
  const markFailed = async (message: string) => {
    await admin
      .from('roles')
      .update({ generation_status: 'failed', generation_error: message.slice(0, 300), generation_preview: null })
      .eq('id', role_id)
      .eq('generation_run', run);
  };

  // One write at a time, at most one a second; a failed preview write never affects the run.
  let saving: Promise<void> | null = null;
  let lastSave = 0;
  let stopped = false;
  const onText = (soFar: string) => {
    if (stopped || saving || Date.now() - lastSave < PREVIEW_EVERY_MS) return;
    lastSave = Date.now();
    saving = (async () => {
      try {
        await admin.from('roles').update({ generation_preview: challengePreview(soFar) }).eq('id', role_id).eq('generation_run', run);
      } catch {
        /* the next chunk tries again */
      }
      saving = null;
    })();
  };
  const settlePreview = async () => {
    stopped = true;
    await saving;
  };

  let out;
  try {
    out = await generateJSON('generate-challenge', input, ChallengeOutput, {
      logClient: admin,
      refId: role_id,
      deadline: Date.now() + RUN_BUDGET_MS,
      onText,
    });
    await settlePreview();
  } catch (e) {
    await settlePreview();
    if (!(e instanceof AiError)) console.error('generate-challenge failed:', (e as Error).message);
    await markFailed(failureMessage(e));
    return;
  }
  if (!(await isCurrent())) return;

  // The draft may have been approved while this run was going: never overwrite a live challenge.
  const { data: now } = await admin.from('challenges').select('status').eq('role_id', role_id).maybeSingle();
  if (now?.status === 'approved') {
    await markFailed('This challenge was approved while a new draft was being written, so the new draft was not saved.');
    return;
  }

  const c = out.data;
  const { error: saveErr } = await admin.from('challenges').upsert(
    {
      role_id,
      title: c.title,
      brief_md: fixEscapedNewlines(c.brief_md),
      deliverables_md: fixEscapedNewlines(c.deliverables_md),
      starter_notes_md: fixEscapedNewlines(c.starter_notes_md),
      time_limit_hours: c.time_limit_hours,
      rubric: c.rubric,
      interview_focus: c.interview_focus,
      status: 'draft',
      ai_version: `${out.model}/${out.version}`,
    },
    { onConflict: 'role_id' },
  );
  if (saveErr) {
    console.error('challenge save failed:', saveErr.message);
    await markFailed('The challenge was written but could not be saved. Please try again.');
    return;
  }

  const { data: role } = await admin.from('roles').select('status').eq('id', role_id).maybeSingle();
  await admin
    .from('roles')
    .update({ generation_status: null, generation_error: null, generation_preview: null, ...(role?.status === 'draft' ? { status: 'challenge_ready' } : {}) })
    .eq('id', role_id)
    .eq('generation_run', run);
}
