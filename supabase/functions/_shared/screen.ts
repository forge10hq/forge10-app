/**
 * Screen one submission (spec §8.2 + §8.3): fetch repo → redact identity → Code Screener;
 * download resume → extract text → full redaction → Resume Screener. Writes `screenings`.
 *
 * Privacy: prompts never receive the builder's name, GitHub handle, email, phone, college, city or
 * the repo URL/owner. A last-line check (leaksIdentity) aborts the call if any identity survives.
 */
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { generateJSON } from './ai.ts';
import { CodeOutput, ResumeOutput } from './schemas.ts';
import { fetchRepo, RepoError, type RepoSnapshot } from './github.ts';
import { leaksIdentity, redactIdentity, redactResume, type Identity } from './redact.ts';
import { pdfToText } from './pdf.ts';

export class ScreenError extends Error {
  constructor(message: string, public retryable: boolean, public rateLimited = false, public retryAfterMs?: number) {
    super(message);
  }
}

const MIN_RESUME_CHARS = 200;

type Loaded = {
  submission: { id: string; repo_url: string; resume_path: string | null; notes: string | null };
  challenge: { title: string; brief_md: string; deliverables_md: string; rubric: unknown };
  role: { must_have_skills: string[]; nice_to_have: string[]; stack: string[]; level: string | null };
  identity: Identity;
};

async function load(admin: SupabaseClient, submissionId: string): Promise<Loaded> {
  const { data: s, error } = await admin
    .from('submissions')
    .select('id, repo_url, resume_path, notes, builder_id, challenges(title, brief_md, deliverables_md, rubric, roles(must_have_skills, nice_to_have, stack, level))')
    .eq('id', submissionId)
    .maybeSingle();
  if (error) throw new ScreenError('Could not load the submission.', true);
  if (!s) throw new ScreenError('Submission not found.', false);
  // deno-lint-ignore no-explicit-any
  const ch = (s as any).challenges;
  const { data: b } = await admin
    .from('builders')
    .select('full_name, github_username, phone_optional, college_optional, profiles(email)')
    .eq('id', s.builder_id)
    .maybeSingle();
  return {
    submission: { id: s.id, repo_url: s.repo_url, resume_path: s.resume_path, notes: s.notes },
    challenge: { title: ch.title, brief_md: ch.brief_md, deliverables_md: ch.deliverables_md, rubric: ch.rubric },
    role: ch.roles,
    identity: {
      fullName: b?.full_name,
      githubUsername: b?.github_username,
      phone: b?.phone_optional,
      college: b?.college_optional,
      // deno-lint-ignore no-explicit-any
      email: (b as any)?.profiles?.email,
    },
  };
}

/** The code screener's user message: challenge + rubric + files, as readable text. */
function codePrompt(l: Loaded, snap: RepoSnapshot, identity: Identity): { text: string; redactions: number } {
  let redactions = 0;
  const files = snap.files.map((f) => {
    const r = redactIdentity(f.content, identity);
    redactions += r.count;
    return `=== FILE: ${redactIdentity(f.path, identity).text} (${f.bytes} bytes) ===\n${r.text}`;
  });
  const notes = l.submission.notes ? redactResume(l.submission.notes, identity) : null;
  if (notes) redactions += notes.count;
  const skippedSummary = Object.entries(
    snap.skipped.reduce<Record<string, number>>((acc, s) => ((acc[s.reason] = (acc[s.reason] ?? 0) + 1), acc), {}),
  )
    .map(([reason, n]) => `${n} × ${reason}`)
    .join(', ');

  const text = [
    '# Challenge',
    `Title: ${l.challenge.title}`,
    '',
    '## Brief',
    l.challenge.brief_md,
    '',
    '## Deliverables',
    l.challenge.deliverables_md,
    '',
    '## Rubric',
    JSON.stringify(l.challenge.rubric, null, 2),
    '',
    "# Candidate's notes",
    notes?.text || '(none)',
    '',
    '# Repository',
    `Files read: ${snap.files.length} (${Math.round(snap.totalBytes / 1024)} KB). Not read: ${skippedSummary || 'nothing'}.${snap.truncated ? ' The file list was truncated by GitHub.' : ''}`,
    '',
    ...files,
  ].join('\n');
  return { text, redactions };
}

export type ScreenResult = { status: 'screened' | 'flagged' };

export async function screenSubmission(admin: SupabaseClient, submissionId: string): Promise<ScreenResult> {
  const l = await load(admin, submissionId);

  // ── Code ──
  let snap: RepoSnapshot | null = null;
  let repoProblem: string | null = null;
  try {
    snap = await fetchRepo(l.submission.repo_url);
  } catch (e) {
    if (e instanceof RepoError) {
      if (e.code === 'rate_limited') throw new ScreenError(e.message, true, true, e.retryAfterMs);
      if (e.code === 'upstream') throw new ScreenError(e.message, true);
      repoProblem = e.code === 'private' ? 'Repository is private, so the code could not be reviewed.'
        : e.code === 'empty' ? 'Repository is empty.'
        : 'Repository not found (deleted, renamed or private).';
    } else {
      throw new ScreenError('Could not read the repository.', true);
    }
  }

  let code: CodeOutput | null = null;
  let model: string | null = null;
  let redactions = 0;
  if (snap && snap.files.length > 0) {
    const prompt = codePrompt(l, snap, l.identity);
    redactions += prompt.redactions;
    const leak = leaksIdentity(prompt.text, l.identity, { caseSensitiveNames: true });
    if (leak) throw new ScreenError('Redaction check failed: identity found in the code prompt. Nothing was sent.', false);
    const out = await generateJSON('code-screen', prompt.text, CodeOutput, { logClient: admin, refId: submissionId, temperature: 0.2 });
    code = out.data;
    model = out.model;
  } else if (snap) {
    repoProblem = 'Repository has no readable source files.';
  }

  // ── Resume ──
  let resumeFit: ResumeOutput | null = null;
  let resumeRedactions = 0;
  if (l.submission.resume_path) {
    const { data: blob, error } = await admin.storage.from('resumes').download(l.submission.resume_path);
    if (error || !blob) {
      resumeFit = { skills_found: [], relevant_projects: [], fit_notes: 'The resume file could not be opened.', flags: ['Resume file missing or unreadable'] };
    } else {
      let text = '';
      try {
        text = await pdfToText(new Uint8Array(await blob.arrayBuffer()));
      } catch {
        text = '';
      }
      if (text.length < MIN_RESUME_CHARS) {
        resumeFit = { skills_found: [], relevant_projects: [], fit_notes: 'The resume has no readable text (it may be a scanned image).', flags: ['No readable text in resume'] };
      } else {
        const red = redactResume(text, l.identity);
        resumeRedactions = red.count;
        const leak = leaksIdentity(red.text, l.identity);
        if (leak) throw new ScreenError('Redaction check failed: identity found in the resume prompt. Nothing was sent.', false);
        const out = await generateJSON(
          'resume-screen',
          { role: { level: l.role.level, must_have_skills: l.role.must_have_skills, nice_to_have: l.role.nice_to_have, stack: l.role.stack }, resume_text: red.text },
          ResumeOutput,
          { logClient: admin, refId: submissionId, temperature: 0.2 },
        );
        resumeFit = out.data;
        model ??= out.model;
      }
    }
  }

  const redFlags = [...(repoProblem ? [repoProblem] : []), ...(code?.red_flags ?? [])];
  const { error: saveErr } = await admin.from('screenings').upsert(
    {
      submission_id: submissionId,
      resume_fit: resumeFit,
      code_scores: code ? { code_quality: code.code_quality, problem_solving: code.problem_solving, tests_docs: code.tests_docs } : null,
      code_summary: code?.summary ?? repoProblem,
      strengths: code?.strengths ?? [],
      weaknesses: code?.weaknesses ?? [],
      probe_points: code?.probe_points ?? [],
      red_flags: redFlags,
      model,
      repo_manifest: snap
        ? {
            sha: snap.sha,
            branch: snap.defaultBranch,
            files: snap.files.map((f) => ({ path: f.path, bytes: f.bytes })),
            skipped: snap.skipped,
            truncated: snap.truncated,
            total_bytes: snap.totalBytes,
            identity_redactions: redactions,
          }
        : null,
      resume_redactions: resumeRedactions,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'submission_id' },
  );
  if (saveErr) throw new ScreenError('Could not save the screening.', true);

  // Red flags mark the submission for a human look; they never reject anyone automatically.
  const status = redFlags.length > 0 ? 'flagged' : 'screened';
  await admin.from('submissions').update({ status }).eq('id', submissionId);
  return { status };
}
