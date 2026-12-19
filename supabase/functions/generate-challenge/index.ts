/**
 * generate-challenge (spec §8.1): turn a role into a draft challenge, or regenerate the draft with
 * an optional instruction. Caller must own the role (checked through RLS) or be an admin.
 *
 * POST { role_id: uuid, instruction?: string }  →  { challenge }
 */
import '@supabase/functions-js/edge-runtime.d.ts';
import { withSupabase } from '@supabase/server';
import { z } from 'zod';
import { AiError, generateJSON } from '../_shared/ai.ts';
import { ChallengeOutput, fixEscapedNewlines, type ChallengeInput } from '../_shared/schemas.ts';
import { fail, json } from '../_shared/cors.ts';

const Body = z.object({
  role_id: z.uuid(),
  instruction: z.string().trim().max(300).optional(),
});

const DAILY_LIMIT_PER_ROLE = 20;
const MIN_GAP_MS = 15_000;

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') return fail(405, 'method_not_allowed', 'Use POST.');

    const body = Body.safeParse(await req.json().catch(() => null));
    if (!body.success) return fail(400, 'bad_request', 'Missing or invalid role id.');
    const { role_id, instruction } = body.data;

    // RLS-scoped read: returns nothing unless the caller owns this role (or is an admin).
    const { data: role, error: roleErr } = await ctx.supabase
      .from('roles')
      .select('id, title, level, problem_statement, first_month_work, stack, must_have_skills, nice_to_have, status')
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

    // Free-tier guard: no double clicks, and a daily cap per role.
    const since = new Date(Date.now() - 24 * 3600_000).toISOString();
    const { data: recent } = await admin
      .from('ai_logs')
      .select('created_at')
      .eq('prompt_name', 'generate-challenge')
      .eq('ref_id', role_id)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(DAILY_LIMIT_PER_ROLE);
    if ((recent?.length ?? 0) >= DAILY_LIMIT_PER_ROLE) {
      return fail(429, 'daily_limit', 'You have regenerated this challenge many times today. Edit it by hand, or try again tomorrow.');
    }
    if (recent?.[0] && Date.now() - new Date(recent[0].created_at).getTime() < MIN_GAP_MS) {
      return fail(429, 'too_fast', 'A challenge was just generated. Give it a few seconds.');
    }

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

    let out;
    try {
      out = await generateJSON('generate-challenge', input, ChallengeOutput, { logClient: admin, refId: role_id });
    } catch (e) {
      if (e instanceof AiError) {
        const status = e.code === 'rate_limited' ? 429 : e.code === 'not_configured' ? 503 : 502;
        const message = e.code === 'upstream' ? 'The AI service had a problem. Please try again in a minute.' : e.message;
        return fail(status, `ai_${e.code}`, message);
      }
      console.error('generate-challenge failed:', (e as Error).message);
      return fail(500, 'internal', 'Something went wrong. Please try again.');
    }

    const c = out.data;
    const { data: challenge, error: saveErr } = await admin
      .from('challenges')
      .upsert(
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
      )
      .select()
      .single();
    if (saveErr) {
      console.error('challenge save failed:', saveErr.message);
      return fail(500, 'db_error', 'The challenge was generated but could not be saved. Please try again.');
    }

    if (role.status === 'draft') {
      await admin.from('roles').update({ status: 'challenge_ready' }).eq('id', role_id);
    }
    return json({ challenge });
  }),
};
