import { describe, expect, it } from 'vitest';
import { ChallengeOutput, fixEscapedNewlines, toGeminiSchema } from './schemas';

describe('fixEscapedNewlines', () => {
  it('turns literal \\n into line breaks when there are no real ones', () => {
    expect(fixEscapedNewlines('a\\n\\nb')).toBe('a\n\nb');
  });
  it('leaves text with real line breaks alone', () => {
    expect(fixEscapedNewlines('code: "\\n"\nnext line')).toBe('code: "\\n"\nnext line');
  });
});

describe('toGeminiSchema', () => {
  it('drops keywords Gemini rejects and keeps required fields', () => {
    const s = toGeminiSchema(ChallengeOutput) as { $schema?: string; required: string[]; additionalProperties?: boolean };
    expect(s.$schema).toBeUndefined();
    expect(s.additionalProperties).toBeUndefined();
    expect(s.required).toContain('rubric');
  });
});
