/**
 * guest: open a builder's AI interview from an admin-made guest link (public.create_guest_link), with no
 * sign-in email. Anyone holding the link signs in as that builder, so links only exist for builder accounts
 * and stop working when they expire, are revoked, or the interview is over.
 *
 * POST { token }   (no JWT: verify_jwt is off for this function)
 *   → { interview_id, access_token, refresh_token }   a normal session for the builder; the page stores it
 *   → 404 link_invalid | 410 interview_over
 */
import '@supabase/functions-js/edge-runtime.d.ts';
import { withSupabase } from '@supabase/server';
import { z } from 'zod';
import { fail, json } from '../_shared/cors.ts';

const Body = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const invalid = () =>
  fail(404, 'link_invalid', 'This interview link is not valid or has expired. Ask the person who sent it for a new one.');

export default {
  fetch: withSupabase({ auth: 'none' }, async (req, ctx) => {
    if (req.method !== 'POST') return fail(405, 'method_not_allowed', 'Use POST.');
    const body = Body.safeParse(await req.json().catch(() => null));
    if (!body.success) return invalid();

    const admin = ctx.supabaseAdmin;
    const { data: link, error } = await admin
      .from('interview_guest_links')
      .select('id, interview_id, expires_at, revoked_at, use_count, interviews(status, submissions(builder_id))')
      .eq('token_hash', await sha256Hex(body.data.token))
      .maybeSingle();
    if (error) return fail(500, 'db_error', 'Please try again.');
    if (!link || link.revoked_at || new Date(link.expires_at).getTime() < Date.now()) return invalid();

    // deno-lint-ignore no-explicit-any
    const interview = (link as any).interviews as { status: string; submissions: { builder_id: string } } | null;
    if (!interview) return invalid();
    if (interview.status === 'completed' || interview.status === 'abandoned') {
      return fail(410, 'interview_over', 'This interview has already finished. Thank you for taking it.');
    }

    const builderId = interview.submissions.builder_id;
    const { data: profile } = await admin.from('profiles').select('role, email').eq('id', builderId).maybeSingle();
    if (!profile || profile.role !== 'builder') return invalid();

    // Mint a session server-side: an admin magic link that is never emailed, verified at once.
    const { data: gen, error: genErr } = await admin.auth.admin.generateLink({ type: 'magiclink', email: profile.email });
    const tokenHash = gen?.properties?.hashed_token;
    if (genErr || !tokenHash) {
      console.error('guest: generateLink failed:', genErr?.message ?? 'no token');
      return fail(502, 'auth_error', 'Could not open the interview. Please try again in a minute.');
    }
    const { data: verified, error: verErr } = await ctx.supabase.auth.verifyOtp({ type: 'magiclink', token_hash: tokenHash });
    const session = verified?.session;
    if (verErr || !session) {
      console.error('guest: verifyOtp failed:', verErr?.message ?? 'no session');
      return fail(502, 'auth_error', 'Could not open the interview. Please try again in a minute.');
    }

    await admin
      .from('interview_guest_links')
      .update({ last_used_at: new Date().toISOString(), use_count: link.use_count + 1 })
      .eq('id', link.id);

    return json({ interview_id: link.interview_id, access_token: session.access_token, refresh_token: session.refresh_token });
  }),
};
