/**
 * Pure helpers for the AI interview (no I/O): plan validation, code snippets, the interviewer's context,
 * transcript redaction, evidence-quote checking and talk ratio. Unit-tested in interview.test.ts.
 */
import type { InterviewPlanOutput } from './schemas.ts';
import { type Identity, redactIdentity, redactResume } from './redact.ts';

export const INTERVIEW_MINUTES = 15;
export const MIN_QUESTIONS = 5;

export type PlannedQuestion = InterviewPlanOutput['questions'][number] & { snippet: string };
export type InterviewPlan = { questions: PlannedQuestion[]; sha: string; model: string; planned_at: string };

export type Turn = { seq: number; role: 'interviewer' | 'candidate'; text: string; q?: number | null; t?: number; at?: string };

/** "  12 | code" lines for [start, end] (1-based, inclusive), clamped to the file. */
export function numberLines(content: string, start = 1, end = Number.MAX_SAFE_INTEGER): string {
  const lines = content.split('\n');
  const from = Math.max(1, start);
  const to = Math.min(lines.length, end);
  const width = String(to).length;
  const out: string[] = [];
  for (let i = from; i <= to; i++) out.push(`${String(i).padStart(width)} | ${lines[i - 1]}`);
  return out.join('\n');
}

/**
 * Keep only questions that point at a real file and real lines; clamp ranges to the file and to 40 lines.
 * `files` must already be redacted (the snippet goes into the interviewer's prompt).
 */
export function validatePlan(
  plan: InterviewPlanOutput,
  files: Array<{ path: string; content: string }>,
): { questions: PlannedQuestion[]; dropped: string[] } {
  const byPath = new Map(files.map((f) => [f.path, f.content]));
  const questions: PlannedQuestion[] = [];
  const dropped: string[] = [];
  for (const q of plan.questions) {
    const content = byPath.get(q.file) ?? byPath.get(q.file.replace(/^\.?\//, ''));
    if (content === undefined) {
      dropped.push(`${q.file}: not one of the files we read`);
      continue;
    }
    const total = content.split('\n').length;
    let start = Math.min(q.start_line, q.end_line);
    let end = Math.max(q.start_line, q.end_line);
    if (start > total) {
      dropped.push(`${q.file}:${start}: past the end of the file`);
      continue;
    }
    end = Math.min(end, total, start + 39);
    start = Math.max(1, start);
    const file = byPath.has(q.file) ? q.file : q.file.replace(/^\.?\//, '');
    questions.push({ ...q, file, start_line: start, end_line: end, snippet: numberLines(content, start, end) });
  }
  return { questions: questions.slice(0, 6), dropped };
}

/** Context appended to the interviewer's instruction (voice and text). No listen_for: that is the scorer's. */
export function interviewerContext(
  challenge: { title: string; brief_md: string; interview_focus?: string[] | null },
  questions: PlannedQuestion[],
): string {
  const brief = challenge.brief_md.length > 1800 ? `${challenge.brief_md.slice(0, 1800)}…` : challenge.brief_md;
  const focus = (challenge.interview_focus ?? []).map((f) => `- ${f}`).join('\n');
  const qs = questions
    .map((q, i) =>
      `### Main question ${i + 1}\n${q.question}\nCode (${q.file}, lines ${q.start_line}–${q.end_line}):\n\`\`\`\n${q.snippet}\n\`\`\``
    )
    .join('\n\n');
  return [
    `## The challenge: ${challenge.title}`,
    brief,
    focus ? `## What the hiring team cares about\n${focus}` : '',
    `## Main questions (ask in this order; ${questions.length} total)`,
    qs,
  ].filter(Boolean).join('\n\n');
}

/** Candidates cannot impersonate the app: "[APP] …" typed in chat is neutralised. */
export function neutraliseAppMarkers(text: string): string {
  return text.replace(/\[\s*app\s*\]?/gi, '(app)');
}

/** Candidate turns may contain spoken names, cities, emails: full résumé redaction. Interviewer turns: identity only. */
export function redactTranscript(turns: Turn[], id: Identity): { turns: Turn[]; redactions: number } {
  let redactions = 0;
  const out = turns.map((t) => {
    const r = t.role === 'candidate' ? redactResume(t.text, id) : redactIdentity(t.text, id);
    redactions += r.count;
    return { ...t, text: r.text };
  });
  return { turns: out, redactions };
}

/** Lowercase, drop punctuation, collapse spaces: transcripts and model quotes differ in those. */
export function normaliseForMatch(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^\p{L}\p{N}'\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Keep only evidence whose quote really appears in a candidate turn (after normalising). */
export function verifyEvidence<E extends { quote: string }>(evidence: E[], turns: Turn[]): { kept: E[]; dropped: E[] } {
  const said = turns.filter((t) => t.role === 'candidate').map((t) => normaliseForMatch(t.text));
  const kept: E[] = [];
  const dropped: E[] = [];
  for (const e of evidence) {
    const q = normaliseForMatch(e.quote.replace(/^["“]|["”]$/g, '').replace(/\s*(\.\.\.|…)\s*/g, ' '));
    if (q.split(' ').length >= 3 && said.some((s) => s.includes(q))) kept.push(e);
    else dropped.push(e);
  }
  return { kept, dropped };
}

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** Share of words spoken by the candidate (0–1); the target is 0.7+. */
export function talkRatio(turns: Turn[]): number | null {
  let c = 0;
  let all = 0;
  for (const t of turns) {
    const n = words(t.text);
    all += n;
    if (t.role === 'candidate') c += n;
  }
  return all ? Math.round((c / all) * 100) / 100 : null;
}

/** Transcript as plain text for prompts: "Interviewer (Q2): …" / "Candidate: …". */
export function transcriptText(turns: Turn[]): string {
  return turns
    .map((t) => `${t.role === 'candidate' ? 'Candidate' : `Interviewer${t.q ? ` (Q${t.q})` : ''}`}: ${t.text}`)
    .join('\n');
}

/** Voice transcription arrives in fragments; merge consecutive same-speaker fragments into one turn. */
export function mergeFragments(turns: Turn[]): Turn[] {
  const out: Turn[] = [];
  for (const t of [...turns].sort((a, b) => a.seq - b.seq)) {
    const last = out[out.length - 1];
    if (last && last.role === t.role && (t.q ?? last.q) === last.q) {
      last.text = `${last.text} ${t.text}`.replace(/\s+/g, ' ').trim();
      last.q = last.q ?? t.q;
    } else out.push({ ...t, text: t.text.trim() });
  }
  return out.filter((t) => t.text);
}
