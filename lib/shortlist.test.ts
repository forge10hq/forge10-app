import { describe, expect, it } from 'vitest';
import { DEMO_CANDIDATES } from './demo/shortlist';
import { SCORE_FIELDS } from './report';
import { overallScore } from './scoring';
import { OFFICIAL_WEIGHTS, isOfficial, rerank, setWeight } from './shortlist';

const total = (w: Record<string, number>) => Object.values(w).reduce((a, b) => a + b, 0);
const ranking = DEMO_CANDIDATES.map((c) => c.entry);

describe('your weights', () => {
  it('always adds up to 100, for every key and value', () => {
    for (const k of SCORE_FIELDS)
      for (let v = 0; v <= 100; v++) {
        const w = setWeight(OFFICIAL_WEIGHTS, k, v);
        expect(w[k]).toBe(v);
        expect(total(w)).toBe(100);
        expect(Math.min(...Object.values(w))).toBeGreaterThanOrEqual(0);
      }
  });
  it('comes back from one weight at 100', () => {
    const w = setWeight(setWeight(OFFICIAL_WEIGHTS, 'interview', 100), 'interview', 25);
    expect(isOfficial(w)).toBe(true);
  });
  it('keeps the official order and scores with the official weights', () => {
    const r = rerank(ranking, OFFICIAL_WEIGHTS);
    expect(r.map((e) => e.yourRank)).toEqual(r.map((e) => e.rank));
    expect(r.map((e) => e.yourScore)).toEqual(ranking.map((e) => e.overall));
  });
  it('re-ranks when weights change and keeps the official rank on each entry', () => {
    const r = rerank(ranking, setWeight(OFFICIAL_WEIGHTS, 'problem_solving', 100));
    expect(r[0].name).toBe('Mohit K.');
    expect(r[0].rank).toBe(2);
    expect(r[0].yourScore).toBe(92);
  });
});

describe('demo data', () => {
  it('has 10 candidates in order, scored by the real formula', () => {
    expect(DEMO_CANDIDATES).toHaveLength(10);
    ranking.forEach((e, i) => {
      expect(e.rank).toBe(i + 1);
      expect(e.overall).toBe(overallScore(e.scores));
      if (i) expect(e.overall).toBeLessThan(ranking[i - 1].overall);
    });
  });
  it.each(DEMO_CANDIDATES.map((c) => [c.entry.name, c] as const))('%s: every quote is in the transcript and every snippet has highlighted lines', (_n, c) => {
    const said = c.transcript.filter((t) => t.role === 'candidate').map((t) => t.text);
    for (const k of SCORE_FIELDS) {
      const p = c.proofs[k];
      expect(said.some((t) => t.includes(p.quote)), `${k}: ${p.quote}`).toBe(true);
      expect(p.code.lines.some((l) => l.hot)).toBe(true);
    }
    expect(c.email).toMatch(/@example\.com$/);
  });
});
