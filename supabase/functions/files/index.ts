/**
 * files: small read-only lookups that need the service role, for signed-in users.
 *
 * POST { action: 'resume_url', submission_id }
 *   Admins, or the company owner once the candidate is on the published shortlist, get a 60-second signed URL to
 *   the candidate's résumé (private `resumes` bucket). → { url } or { url: null } when none was uploaded.
 *
 * POST { action: 'prompts' }   (admins only)
 *   The current prompt files, read-only (/admin/prompts). They ship with the functions, not with the public
 *   static site, so candidates cannot read the rubrics. → { prompts: [{ name, version, text }] }
 */
import '@supabase/functions-js/edge-runtime.d.ts';
import { withSupabase } from '@supabase/server';
import { z } from 'zod';
import { promptFile } from '../_shared/ai.ts';
import { fail, json } from '../_shared/cors.ts';

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('resume_url'), submission_id: z.uuid() }),
  z.object({ action: z.literal('prompts') }),
]);

/** Every prompt file in _shared/prompts, in pipeline order. */
const PROMPTS = [
  '_global',
  'generate-challenge',
  'resume-screen',
  'code-screen',
  'interview-plan',
  'interviewer-rules',
  'interviewer-voice',
  'interview-turn',
  'interview-score',
  'report-writer',
  'feedback',
];
const SIGNED_URL_SECONDS = 60;

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') return fail(405, 'method_not_allowed', 'Use POST.');
    const body = Body.safeParse(await req.json().catch(() => null));
    if (!body.success) return fail(400, 'bad_request', 'Invalid request.');
    const b = body.data;

    const { data: isAdmin, error: adminErr } = await ctx.supabase.rpc('is_admin');
    if (adminErr) return fail(500, 'db_error', 'Please try again.');

    if (b.action === 'prompts') {
      if (!isAdmin) return fail(403, 'forbidden', 'Admins only.');
      const prompts = await Promise.all(
        PROMPTS.map(async (name) => {
          const text = await promptFile(name).catch(() => '');
          return { name, version: text.match(/prompt version:\s*([a-z0-9@_-]+)/i)?.[1] ?? null, text };
        }),
      );
      return json({ prompts });
    }

    // resume_url: the caller's own JWT decides access (security-definer helpers keyed on auth.uid()).
    if (!isAdmin) {
      const { data: can, error } = await ctx.supabase.rpc('company_can_see_submission', { p_submission_id: b.submission_id });
      if (error) return fail(500, 'db_error', 'Please try again.');
      if (!can) return fail(404, 'not_found', 'Candidate not found.');
    }
    const admin = ctx.supabaseAdmin;
    const { data: sub } = await admin.from('submissions').select('resume_path').eq('id', b.submission_id).maybeSingle();
    if (!sub) return fail(404, 'not_found', 'Candidate not found.');
    if (!sub.resume_path) return json({ url: null });
    const { data: signed, error } = await admin.storage.from('resumes').createSignedUrl(sub.resume_path, SIGNED_URL_SECONDS);
    if (error || !signed) return fail(500, 'storage_error', 'Could not open the résumé. Please try again.');
    return json({ url: signed.signedUrl });
  }),
};
