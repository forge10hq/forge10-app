/**
 * Forge10 scoring: the single source of truth (spec §7). Pure TypeScript, no imports, so both the
 * Next.js app (via lib/scoring.ts) and Deno Edge Functions use this exact file.
 *
 *   overall = 0.30 × code_quality + 0.30 × problem_solving + 0.25 × interview + 0.15 × tests_docs
 *
 * Each input is 0–100. The result is rounded half up. The resume never adds points.
 */
export type ScoreParts = {
  code_quality: number;
  problem_solving: number;
  interview: number;
  tests_docs: number;
};

/** Weights in whole percent, so the maths stays in integers (no floating-point drift at .5). */
export const WEIGHTS = { code_quality: 30, problem_solving: 30, interview: 25, tests_docs: 15 } as const;

function check(name: string, v: number): number {
  if (!Number.isFinite(v) || v < 0 || v > 100) {
    throw new RangeError(`${name} must be a number from 0 to 100`);
  }
  return v;
}

export function overallScore(p: ScoreParts): number {
  // Inputs are normally integers; round each to 2 decimals to keep integer arithmetic exact.
  const scaled =
    WEIGHTS.code_quality * Math.round(check('code_quality', p.code_quality) * 100) +
    WEIGHTS.problem_solving * Math.round(check('problem_solving', p.problem_solving) * 100) +
    WEIGHTS.interview * Math.round(check('interview', p.interview) * 100) +
    WEIGHTS.tests_docs * Math.round(check('tests_docs', p.tests_docs) * 100);
  // scaled = overall × 10,000. Round half up.
  return Math.floor((scaled + 5_000) / 10_000);
}

/**
 * Pre-interview code score, for sorting the screening queue only (UI). Same weights as overall,
 * renormalised over the three code parts (30/30/15 of 75). Not the overall score.
 */
export function preInterviewScore(p: Omit<ScoreParts, 'interview'>): number {
  const scaled =
    WEIGHTS.code_quality * Math.round(check('code_quality', p.code_quality) * 100) +
    WEIGHTS.problem_solving * Math.round(check('problem_solving', p.problem_solving) * 100) +
    WEIGHTS.tests_docs * Math.round(check('tests_docs', p.tests_docs) * 100);
  const denom = (WEIGHTS.code_quality + WEIGHTS.problem_solving + WEIGHTS.tests_docs) * 100;
  return Math.floor((scaled + denom / 2) / denom);
}
