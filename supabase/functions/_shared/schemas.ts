/**
 * Output schemas for every AI brain (spec §8). Zod validates the model's JSON; the same schema is
 * converted to JSON Schema and sent to Gemini as the structured-output contract.
 */
import { z } from 'zod';

const md = (max: number) => z.string().trim().min(1).max(max);

const rubricItem = z.object({
  criterion: z.string().trim().min(1).max(120),
  what_good_looks_like: z.string().trim().min(1).max(400),
});
const rubricList = z.array(rubricItem).min(1).max(6);

/** 8.1 Challenge Generator */
export const ChallengeOutput = z.object({
  title: z.string().trim().min(4).max(120),
  brief_md: md(6000),
  deliverables_md: md(3000),
  starter_notes_md: md(3000),
  time_limit_hours: z.int().min(24).max(72),
  rubric: z.object({
    code_quality: rubricList,
    problem_solving: rubricList,
    tests_docs: rubricList,
  }),
  interview_focus: z.array(z.string().trim().min(1).max(200)).min(2).max(6),
});
export type ChallengeOutput = z.infer<typeof ChallengeOutput>;

/** Input sent to the Challenge Generator. Only role facts: never anything about people. */
export const ChallengeInput = z.object({
  title: z.string(),
  level: z.string().nullable(),
  problem_statement: z.string().nullable(),
  first_month_work: z.string().nullable(),
  stack: z.array(z.string()),
  must_have_skills: z.array(z.string()),
  nice_to_have: z.array(z.string()),
  instruction: z.string().max(300).optional(),
  previous_draft: z.object({ title: z.string(), brief_md: z.string() }).optional(),
});
export type ChallengeInput = z.infer<typeof ChallengeInput>;

/** 8.2 Resume Screener: fit notes and flags only. The resume never adds points. */
export const ResumeOutput = z.object({
  skills_found: z.array(z.string().trim().min(1).max(60)).max(30),
  relevant_projects: z.array(z.string().trim().min(1).max(240)).max(8),
  fit_notes: z.string().trim().min(1).max(800),
  flags: z.array(z.string().trim().min(1).max(240)).max(8),
});
export type ResumeOutput = z.infer<typeof ResumeOutput>;

const score = z.int().min(0).max(100);

/** 8.3 Code Screener */
export const CodeOutput = z.object({
  code_quality: score,
  problem_solving: score,
  tests_docs: score,
  summary: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine((t) => t.split('\n').filter((l) => l.trim()).length <= 3, 'summary must be at most 3 lines'),
  strengths: z.array(z.string().trim().min(1).max(300)).min(1).max(3),
  weaknesses: z.array(z.string().trim().min(1).max(300)).min(1).max(3),
  probe_points: z.array(z.string().trim().min(1).max(300)).min(4).max(6),
  red_flags: z.array(z.string().trim().min(1).max(300)).max(8),
});
export type CodeOutput = z.infer<typeof CodeOutput>;

const lines3 = (max: number) =>
  z.string().trim().min(1).max(max).refine((t) => t.split('\n').filter((l) => l.trim()).length <= 3, 'at most 3 lines');

/** Interview planner: 5–6 questions, each anchored to the candidate's own code. */
export const InterviewPlanOutput = z.object({
  questions: z
    .array(
      z.object({
        question: z.string().trim().min(10).max(300),
        file: z.string().trim().min(1).max(300),
        start_line: z.int().min(1).max(100_000),
        end_line: z.int().min(1).max(100_000),
        listen_for: z.string().trim().min(1).max(300),
      }),
    )
    .min(5)
    .max(6),
});
export type InterviewPlanOutput = z.infer<typeof InterviewPlanOutput>;

/** Text-mode interviewer: one short turn. */
export const InterviewTurnOutput = z.object({
  message: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine((t) => (t.match(/[.!?](\s|$)/g) ?? []).length <= 4, 'keep it to 1-3 sentences'),
  question_number: z.int().min(0).max(6),
  done: z.boolean(),
});
export type InterviewTurnOutput = z.infer<typeof InterviewTurnOutput>;

/** 8.5 Interview Scorer */
export const InterviewScoreOutput = z.object({
  interview: score,
  understanding_of_own_code: score,
  communication: score,
  depth: score,
  evidence: z
    .array(z.object({ quote: z.string().trim().min(3).max(400), why: z.string().trim().min(3).max(300) }))
    .min(1)
    .max(6),
  concerns: z.array(z.string().trim().min(1).max(300)).max(6),
  summary: lines3(500),
  ask_in_interview: z.string().trim().min(5).max(300),
});
export type InterviewScoreOutput = z.infer<typeof InterviewScoreOutput>;

/** at most `n` non-empty lines */
const maxLines = (max: number, n: number) =>
  z.string().trim().min(3).max(max).refine((t) => t.split('\n').filter((l) => l.trim()).length <= n, `at most ${n} lines`);
/** Report and feedback text must never carry scores (the formula owns numbers; builders never see scores). */
const noScores = (t: string) => !/\b\d{1,3}\s*(\/\s*100|%|out of|points?\b)/i.test(t);

/** 8.5 Report Writer: lines for each ranked (anonymous) candidate. */
export const ReportOutput = z.object({
  candidates: z
    .array(
      z.object({
        id: z.string().regex(/^C\d{1,2}$/),
        strengths: maxLines(240, 2).refine(noScores, 'no scores or numbers out of 100'),
        watch_out: maxLines(240, 2).refine(noScores, 'no scores or numbers out of 100'),
        ask_in_interview: maxLines(200, 2),
        note: z.string().trim().min(3).max(110).refine((t) => !t.includes('\n'), 'one line'),
      }),
    )
    .min(1)
    .max(10),
});
export type ReportOutput = z.infer<typeof ReportOutput>;

/** Builder feedback: strengths + one improvement, never scores. */
export const FeedbackOutput = z.object({
  items: z
    .array(
      z.object({
        id: z.string().regex(/^S\d{1,2}$/),
        strengths: z.array(z.string().trim().min(10).max(200).refine(noScores, 'no scores')).min(1).max(2),
        improvement: z.string().trim().min(10).max(280).refine(noScores, 'no scores'),
      }),
    )
    .min(1)
    .max(10),
});
export type FeedbackOutput = z.infer<typeof FeedbackOutput>;

/**
 * JSON Schema for Gemini's responseJsonSchema. Gemini accepts a subset of JSON Schema, so we drop
 * keywords it ignores or rejects; zod still enforces the full schema after the call.
 */
export function toGeminiSchema(schema: z.ZodType): Record<string, unknown> {
  const raw = z.toJSONSchema(schema, { target: 'draft-2020-12' }) as Record<string, unknown>;
  const strip = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(strip);
    if (node && typeof node === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node)) {
        if (k === '$schema' || k === 'additionalProperties' || k === 'pattern') continue;
        out[k] = strip(v);
      }
      return out;
    }
    return node;
  };
  return strip(raw) as Record<string, unknown>;
}

/**
 * Models sometimes double-escape newlines inside JSON strings, producing a literal "\\n" in Markdown.
 * If a text has escaped newlines but no real ones, turn them into real line breaks.
 */
export function fixEscapedNewlines(text: string): string {
  if (text.includes('\n') || !text.includes('\\n')) return text;
  return text.replaceAll('\\n', '\n').replaceAll('\\t', '  ');
}
