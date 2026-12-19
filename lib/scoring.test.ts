import { describe, expect, it } from 'vitest';
import { overallScore, WEIGHTS } from './scoring';

const s = (code_quality: number, problem_solving: number, interview: number, tests_docs: number) =>
  overallScore({ code_quality, problem_solving, interview, tests_docs });

describe('overallScore', () => {
  it('matches the spec checks', () => {
    expect(s(93, 90, 92, 85)).toBe(91);
    expect(s(88, 92, 80, 88)).toBe(87);
  });

  it('rounds exactly .5 up', () => {
    expect(s(72, 74, 70, 68)).toBe(72); // 71.5
    expect(s(70, 68, 72, 74)).toBe(71); // 70.5
  });

  it('rounds below .5 down', () => {
    expect(s(68, 70, 66, 60)).toBe(67); // 66.9
    expect(s(74, 72, 78, 76)).toBe(75); // 74.7
    expect(s(79, 78, 84, 82)).toBe(80); // 80.4
  });

  it('handles the bounds', () => {
    expect(s(0, 0, 0, 0)).toBe(0);
    expect(s(100, 100, 100, 100)).toBe(100);
  });

  it('weights sum to 100', () => {
    expect(Object.values(WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('rejects out-of-range input', () => {
    expect(() => s(101, 0, 0, 0)).toThrow(RangeError);
    expect(() => s(-1, 0, 0, 0)).toThrow(RangeError);
    expect(() => s(Number.NaN, 0, 0, 0)).toThrow(RangeError);
  });
});
