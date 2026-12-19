/**
 * Worker jobs for the shortlist (spec §8.5):
 *  - build_report: rank every scored candidate of a role with the one scoring formula (overrides applied), keep the
 *    top 10, and ask the Report Writer for strengths / watch out / ask-in-interview / table note per candidate.
 *    Names are attached AFTER the AI step; the prompt only sees C1…C10 and redacted notes. Saved as an unpublished
 *    draft in shortlists, then a write_feedback job is queued.
 *  - write_feedback: kind, specific feedback (2 strengths + 1 improvement, never scores) for every screened builder
 *    of the role, 10 per AI call. Re-queues itself while builders are left. Released when the role closes.
 */
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { AiError, generateJSON } from './ai.ts';
import { FeedbackOutput, ReportOutput } from './schemas.ts';
import { type Identity, leaksIdentity, redactIdentity } from './redact.ts';
import { ScreenError } from './screen.ts';
import { identityFor } from './identity.ts';
import {
  type FeedbackCandidate,
  feedbackInput,
  type Funnel,
  matchLines,
  rankCandidates,
  type RankingEntry,
  reportMarkdown,
  type WriterCandidate,
  writerInput,
} from './report.ts';
import type { ScoreParts } from './scoring.ts';

const FEEDBACK_BATCH = 10;

type InterviewRow = {
  id: string;
  status: string;
  scores: Record<string, number> | null;
  summary: string | null;
  ask_in_interview: string | null;
  report: { evidence?: Array<{ quote: string; why: string }>; concerns?: string[] } | null;
  ended_at: string | null;
  scored_at: string | null;
};
type SubRow = {
  id: string;
  builder_id: string;
  created_at: string;
  repo_url: string;
  status: string;
  builders: { full_name: string | null } | null;
  screenings: { code_summary: string | null; strengths: string[] | null; weaknesses: string[] | null; created_at: string; updated_at: string | null } | null;
  interviews: InterviewRow[];
  feedback: { created_at: string } | null;
};

// PostgREST returns a one-to-one embed as an object, but be safe with arrays.
// deno-lint-ignore no-explicit-any
const one = <T>(x: any): T | null => (Array.isArray(x) ? (x[0] ?? null) : (x ?? null));

async function loadRole(admin: SupabaseClient, roleId: string) {
  const { data: role, error } = await admin
    .from('roles')
    .select('id, title, companies(name), challenges(id, title, status)')
    .eq('id', roleId)
    .maybeSingle();
  if (error || !role) throw new ScreenError('Role not found.', false);
  // deno-lint-ignore no-explicit-any
  const r = role as any;
  // one challenge per role today (embed is an object), but accept an array too
  const challenges = [r.challenges].flat().filter(Boolean) as Array<{ id: string; title: string; status: string }>;
  const challenge = challenges.find((c) => c.status === 'approved') ?? challenges[0];
  if (!challenge) throw new ScreenError('This role has no challenge.', false);
  return { title: r.title as string, company: (one<{ name: string }>(r.companies)?.name ?? '') as string, challenge, challengeIds: challenges.map((c) => c.id) };
}

async function loadSubmissions(admin: SupabaseClient, challengeIds: string[]): Promise<SubRow[]> {
  const { data, error } = await admin
    .from('submissions')
    .select(
      'id, builder_id, created_at, repo_url, status, builders(full_name), ' +
        'screenings(code_summary, strengths, weaknesses, created_at, updated_at), ' +
        'interviews(id, status, scores, summary, ask_in_interview, report, ended_at, scored_at), feedback(created_at)',
    )
    .in('challenge_id', challengeIds);
  if (error) throw new ScreenError('Could not load submissions.', true);
  // deno-lint-ignore no-explicit-any
  return (data ?? []).map((s: any) => ({
    ...s,
    builders: one(s.builders),
    screenings: one(s.screenings),
    feedback: one(s.feedback),
    interviews: s.interviews ?? [],
  }));
}

/** Latest completed, scored interview. */
function scoredInterview(s: SubRow): InterviewRow | null {
  return s.interviews
    .filter((i) => i.status === 'completed' && typeof i.scores?.interview === 'number')
    .sort((a, b) => (b.ended_at ?? '').localeCompare(a.ended_at ?? ''))[0] ?? null;
}

function redactor(id: Identity) {
  return (t: string | null | undefined) => (t ? redactIdentity(t, id).text : '');
}

function assertNoLeak(text: string, ids: Identity[]) {
  for (const id of ids) {
    if (leaksIdentity(text, id)) {
      throw new ScreenError('Redaction check failed: a candidate identity was found in the prompt. Nothing was sent.', false);
    }
  }
}

// ── build_report ────────────────────────────────────────────────────────
export async function buildReport(admin: SupabaseClient, roleId: string): Promise<string> {
  const role = await loadRole(admin, roleId);
  const subs = (await loadSubmissions(admin, role.challengeIds)).filter((s) => s.screenings);

  // Effective scores (code screener + interview scorer + latest admin override per field).
  const inputs = [];
  for (const s of subs) {
    const iv = scoredInterview(s);
    if (!iv) continue;
    const { data: eff, error } = await admin.rpc('effective_scores', { p_submission_id: s.id });
    if (error) throw new ScreenError('Could not read scores.', true);
    inputs.push({
      submission_id: s.id,
      name: s.builders?.full_name?.trim() || 'Unnamed builder',
      submitted_at: s.created_at,
      scores: (eff ?? {}) as Partial<ScoreParts>,
      understanding: typeof iv.scores?.understanding_of_own_code === 'number' ? iv.scores.understanding_of_own_code : null,
    });
  }
  const { ranked, flagged, unscored } = rankCandidates(inputs);
  if (!ranked.length) throw new ScreenError('No candidate can be shortlisted yet (no complete, unflagged scores).', false);

  const { data: overrides } = await admin.from('score_overrides').select('submission_id, field').in('submission_id', ranked.map((r) => r.submission_id));
  const bySub = new Map(subs.map((s) => [s.id, s]));

  // Anonymous, redacted notes for the writer.
  const identities: Identity[] = [];
  const writer: WriterCandidate[] = [];
  for (const r of ranked) {
    const s = bySub.get(r.submission_id)!;
    const iv = scoredInterview(s)!;
    const id = await identityFor(admin, s.builder_id);
    identities.push(id);
    const red = redactor(id);
    writer.push({
      id: `C${r.rank}`,
      overall: r.overall,
      scores: r.scores,
      code_summary: red(s.screenings?.code_summary),
      code_strengths: (s.screenings?.strengths ?? []).map(red),
      code_weaknesses: (s.screenings?.weaknesses ?? []).map(red),
      interview_summary: red(iv.summary),
      interview_concerns: (iv.report?.concerns ?? []).map(red),
      evidence: (iv.report?.evidence ?? []).slice(0, 4).map((e) => ({ quote: red(e.quote), why: red(e.why) })),
      scorer_question: red(iv.ask_in_interview),
    });
  }
  const text = writerInput(role.title, role.challenge.title, writer);
  assertNoLeak(text, identities);

  const out = await generateJSON('report-writer', text, ReportOutput, { logClient: admin, refId: roleId, temperature: 0.3, brain: 'report' });
  const { lines, missing } = matchLines(writer.map((w) => w.id), out.data.candidates);
  if (missing.length) throw new AiError('invalid_output', `The report writer skipped ${missing.join(', ')}.`);

  const ranking: RankingEntry[] = ranked.map((r) => {
    const l = lines.get(`C${r.rank}`)!;
    const s = bySub.get(r.submission_id)!;
    return {
      rank: r.rank,
      submission_id: r.submission_id,
      interview_id: scoredInterview(s)?.id ?? null,
      name: r.name,
      overall: r.overall,
      scores: r.scores,
      adjusted: [...new Set((overrides ?? []).filter((o) => o.submission_id === r.submission_id).map((o) => o.field as string))],
      repo_url: s.repo_url,
      strengths: l.strengths,
      watch_out: l.watch_out,
      ask_in_interview: l.ask_in_interview,
      note: l.note,
    };
  });

  const { data: f } = await admin.rpc('role_funnel', { p_role_id: roleId });
  const funnel = { ...(f as Funnel), shortlisted: ranking.length };
  const report_md = reportMarkdown({ roleTitle: role.title, companyName: role.company, challengeTitle: role.challenge.title, funnel, ranking });

  const { data: prev } = await admin.from('shortlists').select('version, published').eq('role_id', roleId).maybeSingle();
  if (prev?.published) throw new ScreenError('The shortlist was published while it was being rebuilt; nothing changed.', false);
  const { error } = await admin.from('shortlists').upsert(
    {
      role_id: roleId,
      generated_at: new Date().toISOString(),
      funnel,
      ranking,
      report_md,
      model: out.model,
      last_error: null,
      version: (prev?.version ?? 0) + 1,
      published: false,
    },
    { onConflict: 'role_id' },
  );
  if (error) throw new ScreenError('Could not save the shortlist.', true);

  await admin.from('jobs').insert({ type: 'write_feedback', ref_id: roleId, role_id: roleId });
  return `ranked ${ranking.length} (${flagged.length} flagged, ${unscored.length} without full scores)`;
}

// ── write_feedback ──────────────────────────────────────────────────────
function needsFeedback(s: SubRow): boolean {
  if (!s.screenings) return false;
  if (!s.feedback) return true;
  const latest = [s.screenings.updated_at, s.screenings.created_at, ...s.interviews.map((i) => i.scored_at)]
    .filter((x): x is string => !!x)
    .sort()
    .at(-1);
  return !!latest && latest > s.feedback.created_at;
}

export async function writeFeedback(admin: SupabaseClient, roleId: string): Promise<string> {
  const role = await loadRole(admin, roleId);
  const todo = (await loadSubmissions(admin, role.challengeIds)).filter(needsFeedback).sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (!todo.length) return 'feedback up to date';
  const batch = todo.slice(0, FEEDBACK_BATCH);

  const identities: Identity[] = [];
  const items: FeedbackCandidate[] = [];
  for (const [i, s] of batch.entries()) {
    const id = await identityFor(admin, s.builder_id);
    identities.push(id);
    const red = redactor(id);
    const iv = scoredInterview(s);
    items.push({
      id: `S${i + 1}`,
      code_summary: red(s.screenings?.code_summary),
      code_strengths: (s.screenings?.strengths ?? []).map(red),
      code_weaknesses: (s.screenings?.weaknesses ?? []).map(red),
      interview_summary: iv ? red(iv.summary) : null,
      interview_concerns: (iv?.report?.concerns ?? []).map(red),
    });
  }
  const text = feedbackInput(role.challenge.title, items);
  assertNoLeak(text, identities);

  const out = await generateJSON('feedback', text, FeedbackOutput, { logClient: admin, refId: roleId, temperature: 0.4, brain: 'report' });
  const { lines, missing } = matchLines(items.map((i) => i.id), out.data.items);
  if (missing.length) throw new AiError('invalid_output', `The feedback writer skipped ${missing.join(', ')}.`);

  const now = new Date().toISOString();
  const rows = batch.map((s, i) => {
    const l = lines.get(`S${i + 1}`)!;
    return { submission_id: s.id, strengths: l.strengths, improvement: l.improvement, model: out.model, created_at: now };
  });
  const { error } = await admin.from('feedback').upsert(rows, { onConflict: 'submission_id' });
  if (error) throw new ScreenError('Could not save feedback.', true);

  const left = todo.length - batch.length;
  if (left > 0) await admin.from('jobs').insert({ type: 'write_feedback', ref_id: roleId, role_id: roleId });
  return `feedback for ${batch.length}${left ? ` (${left} left, queued)` : ''}`;
}
