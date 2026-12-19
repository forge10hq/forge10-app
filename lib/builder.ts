'use client';
import { useCallback, useEffect, useState } from 'react';
import { supabase, type Enums, type Tables } from './supabase';
import { useAuth } from './auth';

type State<T> = { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: T };

/** The signed-in builder's own row (null until onboarding is done). */
export function useBuilder() {
  const { session } = useAuth();
  const uid = session?.user.id;
  const [state, setState] = useState<State<Tables<'builders'> | null>>({ status: 'loading' });
  const load = useCallback(async () => {
    if (!uid) return;
    setState({ status: 'loading' });
    const { data, error } = await supabase().from('builders').select('*').eq('id', uid).maybeSingle();
    setState(error ? { status: 'error' } : { status: 'ready', data });
  }, [uid]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    load();
  }, [load]);
  return { state, reload: load };
}

export const GITHUB_USER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
export const REPO_URL_RE = /^https:\/\/github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/;

/** Normalise what people paste: github.com/a/b, http://…, trailing .git or /tree/main. */
export function normaliseRepoUrl(input: string): string | null {
  let t = input.trim();
  if (!t) return null;
  if (!/^https?:\/\//i.test(t)) t = `https://${t}`;
  t = t.replace(/^http:\/\//i, 'https://').replace(/^https:\/\/www\./i, 'https://');
  const m = t.match(/^https:\/\/github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100})/i);
  if (!m) return null;
  const repo = m[2].replace(/\.git$/i, '');
  return `https://github.com/${m[1]}/${repo}`;
}

export type CheckResult = { ok: true } | { ok: false; message: string } | { ok: 'unknown'; message: string };

/** Browser-side check (no token): does the public repo exist? GitHub allows 60 checks/hour per IP. */
export async function checkPublicRepo(url: string): Promise<CheckResult> {
  const m = url.match(REPO_URL_RE);
  if (!m) return { ok: false, message: 'Paste a link like https://github.com/you/your-repo' };
  try {
    const res = await fetch(`https://api.github.com/repos/${m[1]}/${m[2]}`, { headers: { accept: 'application/vnd.github+json' } });
    if (res.status === 404) return { ok: false, message: 'We could not find this repo. Check the link, and make sure the repo is public.' };
    if (!res.ok) return { ok: 'unknown', message: 'We could not check the repo right now. You can still submit; we check again during review.' };
    const info = await res.json();
    if (info.private) return { ok: false, message: 'This repo is private. Make it public so we can review it.' };
    // No "empty repo" check here: GitHub reports size 0 for minutes after a fresh push.
    // Truly empty repos are flagged during screening instead.
    return { ok: true };
  } catch {
    return { ok: 'unknown', message: 'We could not check the repo right now. You can still submit; we check again during review.' };
  }
}

export async function checkGithubUser(username: string): Promise<CheckResult> {
  if (!GITHUB_USER_RE.test(username)) return { ok: false, message: 'That is not a valid GitHub username.' };
  try {
    const res = await fetch(`https://api.github.com/users/${encodeURIComponent(username)}`);
    if (res.status === 404) return { ok: false, message: 'No GitHub account has this username.' };
    if (!res.ok) return { ok: 'unknown', message: 'Could not check GitHub right now. We saved it anyway.' };
    return { ok: true };
  } catch {
    return { ok: 'unknown', message: 'Could not check GitHub right now. We saved it anyway.' };
  }
}

/** Friendly status for builders. Never reveals flags or scores. */
export function builderStatus(status: Enums<'submission_status'> | 'registered'): { label: string; body: string; tone: 'muted' | 'warn' | 'ember' | 'ok' | 'neutral' } {
  switch (status) {
    case 'registered':
      return { label: 'Started', body: 'You started this challenge. Submit your repo before the deadline.', tone: 'warn' };
    case 'submitted':
      return { label: 'Submitted', body: 'Got it. We review every submission after the deadline. You can still edit it until then.', tone: 'neutral' };
    case 'screening':
      return { label: 'In review', body: 'Your code is being reviewed right now.', tone: 'neutral' };
    case 'screened':
    case 'flagged':
      return { label: 'Reviewed', body: 'Your code has been reviewed. Builders who make the next round get an AI interview invite.', tone: 'neutral' };
    case 'invited':
      return { label: 'Interview invite', body: 'You are invited to a short AI interview about your own code.', tone: 'ember' };
    case 'interviewed':
      return { label: 'Interviewed', body: 'Interview done. The company sees the shortlist soon.', tone: 'neutral' };
    case 'shortlisted':
      return { label: 'Shortlisted', body: 'You made the shortlist. The company will be in touch.', tone: 'ok' };
    case 'rejected':
      return { label: 'Closed', body: 'Not selected this time. Your feedback appears here when the role closes.', tone: 'muted' };
  }
}

/** A builder's own feedback (my_feedback RPC): released only after the role closes, never scores. */
export type MyFeedback = { submission_id: string; challenge_id: string; strengths: string[]; improvement: string; released_at: string | null };

export const MAX_RESUME_BYTES = 5 * 1024 * 1024;

export type OpenInterview = { id: string; status: 'scheduled' | 'in_progress' };

/** The interview invite a builder can act on for a challenge: scheduled and not expired, or running. */
export function openInterview(rows: unknown, challengeId: string): OpenInterview | null {
  const list = (rows ?? []) as Array<{ id: string; challenge_id: string; status: string; expires_at: string | null }>;
  const r = list.find(
    (i) => i.challenge_id === challengeId && (i.status === 'in_progress' || (i.status === 'scheduled' && (!i.expires_at || new Date(i.expires_at) > new Date()))),
  );
  return r ? { id: r.id, status: r.status as OpenInterview['status'] } : null;
}
