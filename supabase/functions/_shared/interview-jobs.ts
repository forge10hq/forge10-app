/**
 * Worker jobs for the AI interview:
 *  - plan_interview: read the exact files that were screened (same commit) → redact identity → 5–6 questions
 *    anchored to file + lines. Stored in interviews.plan (server-side only).
 *  - score_interview: redact the transcript → Interview Scorer → keep only evidence quotes that really
 *    appear in what the candidate said → interviews.scores / summary / report.
 *
 * Privacy: no prompt gets the name, handle, email, phone, college, city or repo URL. The voice model hears the
 * candidate, but it never scores: only the redacted text transcript is scored.
 */
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { AiError, generateJSON } from './ai.ts';
import { InterviewPlanOutput, InterviewScoreOutput } from './schemas.ts';
import { fetchFilesAt, RepoError } from './github.ts';
import { leaksIdentity, redactIdentity } from './redact.ts';
import { ScreenError } from './screen.ts';
import { identityFor } from './identity.ts';
import {
  type InterviewPlan,
  mergeFragments,
  MIN_QUESTIONS,
  numberLines,
  redactTranscript,
  talkRatio,
  transcriptText,
  type Turn,
  validatePlan,
  verifyEvidence,
} from './interview.ts';

type Ctx = {
  interview: { id: string; status: string; plan: InterviewPlan | null; transcript: Turn[]; submission_id: string };
  submission: { repo_url: string; builder_id: string };
  challenge: { title: string; brief_md: string; interview_focus: string[] | null };
  screening: { probe_points: string[] | null; repo_manifest: { sha: string; files: { path: string }[] } | null } | null;
};

async function load(admin: SupabaseClient, interviewId: string): Promise<Ctx> {
  const { data, error } = await admin
    .from('interviews')
    .select(
      'id, status, plan, transcript, submission_id, submissions(repo_url, builder_id, challenges(title, brief_md, interview_focus), screenings(probe_points, repo_manifest))',
    )
    .eq('id', interviewId)
    .maybeSingle();
  if (error) throw new ScreenError('Could not load the interview.', true);
  if (!data) throw new ScreenError('Interview not found.', false);
  // deno-lint-ignore no-explicit-any
  const s = (data as any).submissions;
  const screening = Array.isArray(s.screenings) ? s.screenings[0] ?? null : s.screenings;
  return {
    interview: { id: data.id, status: data.status, plan: data.plan, transcript: data.transcript ?? [], submission_id: data.submission_id },
    submission: { repo_url: s.repo_url, builder_id: s.builder_id },
    challenge: s.challenges,
    screening,
  };
}

// ── plan ────────────────────────────────────────────────────────────────
export async function planInterview(admin: SupabaseClient, interviewId: string): Promise<string> {
  const c = await load(admin, interviewId);
  if (c.interview.status !== 'scheduled') return 'skipped (not scheduled)';
  if (c.interview.plan) return 'skipped (already planned)';
  const manifest = c.screening?.repo_manifest;
  if (!manifest?.sha || !manifest.files?.length) throw new ScreenError('This submission has no screened code to ask about.', false);

  const id = await identityFor(admin, c.submission.builder_id);
  let files;
  try {
    files = await fetchFilesAt(c.submission.repo_url, manifest.sha, manifest.files.map((f) => f.path));
  } catch (e) {
    if (e instanceof RepoError) throw new ScreenError(e.message, e.code === 'rate_limited' || e.code === 'upstream');
    throw new ScreenError('Could not read the repository.', true);
  }
  if (!files.length) throw new ScreenError('Could not read any of the screened files.', true);

  // Redact identity in paths and contents; remember the real path for the candidate's code panel.
  const realPath = new Map<string, string>();
  const red = files.map((f) => {
    const path = redactIdentity(f.path, id).text;
    realPath.set(path, f.path);
    return { path, content: redactIdentity(f.content, id).text };
  });
  const text = [
    `# Challenge: ${c.challenge.title}`,
    c.challenge.brief_md,
    '## Interview focus (from the hiring team)',
    ...(c.challenge.interview_focus ?? []).map((f) => `- ${f}`),
    '## Probe points from the code screener',
    ...(c.screening?.probe_points ?? []).map((p) => `- ${redactIdentity(p, id).text}`),
    '## Their files (with line numbers)',
    ...red.map((f) => `=== FILE: ${f.path} ===\n${numberLines(f.content)}`),
  ].join('\n\n');
  const leak = leaksIdentity(text, id, { caseSensitiveNames: true });
  if (leak) throw new ScreenError('Redaction check failed: identity found in the planner prompt. Nothing was sent.', false);

  const out = await generateJSON('interview-plan', text, InterviewPlanOutput, {
    logClient: admin,
    refId: interviewId,
    temperature: 0.3,
    brain: 'interview_plan',
  });
  const { questions, dropped } = validatePlan(out.data, red);
  if (questions.length < MIN_QUESTIONS) {
    throw new AiError('invalid_output', `Only ${questions.length} usable questions (${dropped.join('; ').slice(0, 150)}).`);
  }
  const plan: InterviewPlan = {
    questions: questions.map((q) => ({ ...q, file: realPath.get(q.file) ?? q.file })),
    sha: manifest.sha,
    model: out.model,
    planned_at: new Date().toISOString(),
  };
  // The redacted snippet stays with the plan (it goes into the interviewer's prompt); the UI shows real code.
  const { error } = await admin.from('interviews').update({ plan, last_error: null }).eq('id', interviewId).eq('status', 'scheduled');
  if (error) throw new ScreenError('Could not save the interview plan.', true);
  return `planned ${questions.length} questions`;
}

// ── score ───────────────────────────────────────────────────────────────
export async function scoreInterview(admin: SupabaseClient, interviewId: string): Promise<string> {
  const c = await load(admin, interviewId);
  if (c.interview.status !== 'completed') return 'skipped (not completed)';
  const id = await identityFor(admin, c.submission.builder_id);
  const merged = mergeFragments(c.interview.transcript);
  const { turns, redactions } = redactTranscript(merged, id);
  if (!turns.some((t) => t.role === 'candidate')) throw new ScreenError('The transcript has no answers to score.', false);

  const questions = (c.interview.plan?.questions ?? []).map((q, i) => `${i + 1}. ${q.question}\n   Listen for: ${q.listen_for}`);
  const text = [
    `# Challenge: ${c.challenge.title}`,
    '## Planned main questions',
    ...questions,
    '## Transcript',
    transcriptText(turns),
  ].join('\n\n');
  const leak = leaksIdentity(text, id);
  if (leak) throw new ScreenError('Redaction check failed: identity found in the transcript prompt. Nothing was sent.', false);

  const out = await generateJSON('interview-score', text, InterviewScoreOutput, {
    logClient: admin,
    refId: interviewId,
    temperature: 0.2,
    brain: 'interview_score',
  });
  const { kept, dropped } = verifyEvidence(out.data.evidence, turns);
  if (kept.length === 0) throw new AiError('invalid_output', 'None of the evidence quotes appear in the transcript.');

  const d = out.data;
  const { error } = await admin
    .from('interviews')
    .update({
      scores: {
        interview: d.interview,
        understanding_of_own_code: d.understanding_of_own_code,
        communication: d.communication,
        depth: d.depth,
      },
      summary: d.summary,
      ask_in_interview: d.ask_in_interview,
      report: {
        evidence: kept,
        dropped_quotes: dropped.length,
        concerns: d.concerns,
        talk_ratio: talkRatio(turns),
        candidate_turns: turns.filter((t) => t.role === 'candidate').length,
        redactions,
      },
      model: out.model,
      scored_at: new Date().toISOString(),
      last_error: null,
    })
    .eq('id', interviewId);
  if (error) throw new ScreenError('Could not save the interview score.', true);
  return `scored ${d.interview}${dropped.length ? ` (${dropped.length} unverified quote(s) dropped)` : ''}`;
}
