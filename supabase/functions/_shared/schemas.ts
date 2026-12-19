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
