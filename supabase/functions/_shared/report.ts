/**
 * Shortlist ranking and report text (spec §7, §8.5). Pure: no I/O and no AI, so it is unit-tested and shared:
 * the worker's build_report job uses it, and the app imports its types through lib/report.ts.
 *
 * Ranking: overall score (the one formula in scoring.ts, overrides already applied), then interview score,
 * then who submitted first. Candidates who could not explain their own code are never shortlisted.
 */
import { overallScore, type ScoreParts, WEIGHTS } from './scoring.ts';

export const SHORTLIST_SIZE = 10;
export const TOP_CARDS = 3;
/** understanding_of_own_code below this = "couldn't explain their own code" (same as SQL interview_flagged). */
export const FLAG_UNDERSTANDING = 40;

export const SCORE_FIELDS = ['code_quality', 'problem_solving', 'interview', 'tests_docs'] as const;
export const SCORE_LABELS: Record<(typeof SCORE_FIELDS)[number], string> = {
  code_quality: 'Code quality',
  problem_solving: 'Problem solving',
  interview: 'Interview',
  tests_docs: 'Tests & docs',
};

export type RankInput = {
  submission_id: string;
  name: string;
  submitted_at: string;
  scores: Partial<ScoreParts>;
  /** understanding_of_own_code from the interview scorer, if any */
  understanding: number | null;
};
export type Ranked = Omit<RankInput, 'scores'> & { scores: ScoreParts; overall: number; rank: number };

export type ReportLines = { strengths: string; watch_out: string; ask_in_interview: string; note: string };

/** One shortlist row, as stored in shortlists.ranking and shown to the company. */
export type RankingEntry = ReportLines & {
  rank: number;
  submission_id: string;
  interview_id: string | null;
  name: string;
  overall: number;
  scores: ScoreParts;
  /** score fields Forge10 adjusted by hand (the reason stays internal) */
  adjusted: string[];
  repo_url: string;
};

export type Funnel = {
  registered: number;
  submitted: number;
  screened: number;
  invited: number;
  interviewed: number;
  shortlisted: number;
  flagged: number;
};

export function isFlagged(c: { understanding: number | null }): boolean {
  return c.understanding !== null && c.understanding < FLAG_UNDERSTANDING;
}

function complete(s: Partial<ScoreParts>): s is ScoreParts {
  return SCORE_FIELDS.every((k) => typeof s[k] === 'number' && Number.isFinite(s[k]));
}

export function rankCandidates(
  cands: RankInput[],
  size = SHORTLIST_SIZE,
): { ranked: Ranked[]; flagged: string[]; unscored: string[] } {
  const flagged: string[] = [];
  const unscored: string[] = [];
  const eligible: Array<Omit<Ranked, 'rank'>> = [];
  for (const c of cands) {
    if (!complete(c.scores)) unscored.push(c.submission_id);
    else if (isFlagged(c)) flagged.push(c.submission_id);
    else eligible.push({ ...c, scores: c.scores, overall: overallScore(c.scores) });
  }
  eligible.sort(
    (a, b) =>
      b.overall - a.overall ||
      b.scores.interview - a.scores.interview ||
      a.submitted_at.localeCompare(b.submitted_at) ||
      a.submission_id.localeCompare(b.submission_id),
  );
  return { ranked: eligible.slice(0, size).map((c, i) => ({ ...c, rank: i + 1 })), flagged, unscored };
}

/** What the Report Writer reads about one (anonymous) candidate. All text is already redacted. */
export type WriterCandidate = {
  id: string; // C1, C2…
  overall: number;
  scores: ScoreParts;
  code_summary: string;
  code_strengths: string[];
  code_weaknesses: string[];
  interview_summary: string;
  interview_concerns: string[];
  evidence: Array<{ quote: string; why: string }>;
  scorer_question: string;
};

const bullets = (xs: string[]) => (xs.length ? xs.map((x) => `- ${x}`).join('\n') : '- (none)');

export function writerInput(roleTitle: string, challengeTitle: string, cands: WriterCandidate[]): string {
  return [
    `# Role: ${roleTitle}`,
    `# Challenge: ${challengeTitle}`,
    `Candidates are already ranked (C1 is first). Write lines for each of: ${cands.map((c) => c.id).join(', ')}.`,
    ...cands.map((c) =>
      [
        `## ${c.id}`,
        `Scores (for your context only, never repeat them): ${SCORE_FIELDS.map((k) => `${SCORE_LABELS[k]} ${c.scores[k]}`).join(', ')}`,
        `Code review summary: ${c.code_summary}`,
        `Code strengths:\n${bullets(c.code_strengths)}`,
        `Code weaknesses:\n${bullets(c.code_weaknesses)}`,
        `Interview summary: ${c.interview_summary}`,
        `Interview concerns:\n${bullets(c.interview_concerns)}`,
        `Interview evidence (the candidate's own words):\n${bullets(c.evidence.map((e) => `"${e.quote}" (${e.why})`))}`,
        `The interview scorer suggested asking: ${c.scorer_question}`,
      ].join('\n'),
    ),
  ].join('\n\n');
}

/** Map the writer's output back to candidate ids; every id must appear exactly once. */
export function matchLines<T extends { id: string }>(ids: string[], out: T[]): { lines: Map<string, T>; missing: string[] } {
  const lines = new Map<string, T>();
  for (const o of out) if (ids.includes(o.id) && !lines.has(o.id)) lines.set(o.id, o);
  return { lines, missing: ids.filter((id) => !lines.has(id)) };
}

/** What the Feedback writer reads about one builder (anonymous, redacted). */
export type FeedbackCandidate = {
  id: string; // S1, S2…
  code_summary: string;
  code_strengths: string[];
  code_weaknesses: string[];
  interview_summary: string | null;
  interview_concerns: string[];
};

export function feedbackInput(challengeTitle: string, items: FeedbackCandidate[]): string {
  return [
    `# Challenge: ${challengeTitle}`,
    `Write feedback for each of: ${items.map((i) => i.id).join(', ')}.`,
    ...items.map((i) =>
      [
        `## ${i.id}`,
        `Code review summary: ${i.code_summary}`,
        `What went well in the code:\n${bullets(i.code_strengths)}`,
        `What was weaker in the code:\n${bullets(i.code_weaknesses)}`,
        i.interview_summary
          ? `Interview notes: ${i.interview_summary}\nInterview concerns:\n${bullets(i.interview_concerns)}`
          : 'No interview.',
      ].join('\n'),
    ),
  ].join('\n\n');
}

const cell = (s: string) => s.replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');

/** Plain-markdown export of the report (stored in shortlists.report_md). */
export function reportMarkdown(o: {
  roleTitle: string;
  companyName: string;
  challengeTitle: string;
  funnel: Funnel;
  ranking: RankingEntry[];
}): string {
  const f = o.funnel;
  const top = o.ranking.slice(0, TOP_CARDS);
  const rest = o.ranking.slice(TOP_CARDS);
  const how = SCORE_FIELDS.map((k) => `${SCORE_LABELS[k]} ${WEIGHTS[k]}%`).join(' · ');
  return [
    `# Shortlist: ${o.roleTitle} · ${o.companyName}`,
    `Challenge: ${o.challengeTitle}`,
    `${f.registered} registered · ${f.submitted} submitted working code · ${f.invited} invited to the interview · ` +
      `**${f.shortlisted} shortlisted** · ${f.flagged} flagged (couldn't explain their own code)`,
    `How we score: ${how}`,
    '## Top 3',
    ...top.map((r) =>
      [
        `### #${r.rank} ${r.name}: ${r.overall}`,
        SCORE_FIELDS.map((k) => `${SCORE_LABELS[k]} ${r.scores[k]}`).join(' · '),
        `**Strengths:** ${r.strengths}`,
        `**Watch out:** ${r.watch_out}`,
        `**Ask in interview:** ${r.ask_in_interview}`,
      ].join('\n\n'),
    ),
    ...(rest.length
      ? [
        `## Ranks ${TOP_CARDS + 1}–${o.ranking.length}`,
        [
          '| # | Candidate | Score | Code | Problem | Interview | Tests | Note |',
          '|---|---|---|---|---|---|---|---|',
          ...rest.map((r) =>
            `| ${r.rank} | ${cell(r.name)} | ${r.overall} | ${r.scores.code_quality} | ${r.scores.problem_solving} | ` +
            `${r.scores.interview} | ${r.scores.tests_docs} | ${cell(r.note)} |`
          ),
        ].join('\n'),
      ]
      : []),
  ].join('\n\n');
}
