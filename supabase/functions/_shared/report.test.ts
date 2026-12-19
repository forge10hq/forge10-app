import { describe, expect, it } from 'vitest';
import {
  feedbackInput,
  type Funnel,
  isFlagged,
  matchLines,
  rankCandidates,
  type RankingEntry,
  type RankInput,
  reportMarkdown,
  writerInput,
} from './report.ts';

const c = (id: string, cq: number, ps: number, iv: number, td: number, extra: Partial<RankInput> = {}): RankInput => ({
  submission_id: id,
  name: `Name ${id}`,
  submitted_at: '2026-12-01T10:00:00Z',
  scores: { code_quality: cq, problem_solving: ps, interview: iv, tests_docs: td },
  understanding: 80,
  ...extra,
});

describe('rankCandidates', () => {
  it('ranks by the overall formula (spec examples 91 and 87)', () => {
    const { ranked } = rankCandidates([c('b', 88, 92, 80, 88), c('a', 93, 90, 92, 85)]);
    expect(ranked.map((r) => [r.submission_id, r.overall, r.rank])).toEqual([['a', 91, 1], ['b', 87, 2]]);
  });

  it('breaks ties by interview score, then by who submitted first', () => {
    // all three have overall 80
    const x = c('x', 80, 80, 80, 80, { submitted_at: '2026-12-02T00:00:00Z' });
    const y = c('y', 80, 80, 80, 80, { submitted_at: '2026-12-01T00:00:00Z' });
    const z = c('z', 76, 76, 92, 72); // 22.8 + 22.8 + 23 + 10.8 = 79.4 → 79
    const w = c('w', 78, 78, 88, 75); // 23.4+23.4+22+11.25 = 80.05 → 80, interview 88
    const { ranked } = rankCandidates([x, y, z, w]);
    expect(ranked.map((r) => r.submission_id)).toEqual(['w', 'y', 'x', 'z']);
    expect(ranked.map((r) => r.overall)).toEqual([80, 80, 80, 79]);
  });

  it('never shortlists candidates who could not explain their own code', () => {
    const { ranked, flagged } = rankCandidates([c('ok', 70, 70, 70, 70), c('bad', 99, 99, 35, 99, { understanding: 25 })]);
    expect(ranked.map((r) => r.submission_id)).toEqual(['ok']);
    expect(flagged).toEqual(['bad']);
    expect(isFlagged({ understanding: 40 })).toBe(false);
    expect(isFlagged({ understanding: 39 })).toBe(true);
    expect(isFlagged({ understanding: null })).toBe(false);
  });

  it('leaves out candidates without all four scores and keeps the top 10', () => {
    const many = Array.from({ length: 12 }, (_, i) => c(`s${String(i).padStart(2, '0')}`, 60 + 3 * i, 60, 60, 60));
    const noInterview: RankInput = { ...c('ni', 99, 99, 99, 99), scores: { code_quality: 99, problem_solving: 99, tests_docs: 99 } };
    const { ranked, unscored } = rankCandidates([...many, noInterview]);
    expect(ranked).toHaveLength(10);
    expect(ranked[0].submission_id).toBe('s11');
    expect(ranked.at(-1)?.rank).toBe(10);
    expect(unscored).toEqual(['ni']);
  });
});

describe('writer and feedback input', () => {
  const cand = {
    id: 'C1',
    overall: 91,
    scores: { code_quality: 93, problem_solving: 90, interview: 92, tests_docs: 85 },
    code_summary: 'Clean API.',
    code_strengths: ['Pure allocation module'],
    code_weaknesses: [],
    interview_summary: 'Explained locking.',
    interview_concerns: ['No logging'],
    evidence: [{ quote: 'locks the slot row', why: 'knows the race' }],
    scorer_question: 'What would you log?',
  };
  it('lists every candidate id and contains no names', () => {
    const text = writerInput('Junior dev', 'Slot Booker', [cand, { ...cand, id: 'C2' }]);
    expect(text).toContain('## C1');
    expect(text).toContain('## C2');
    expect(text).toContain('"locks the slot row" (knows the race)');
    expect(text).toContain('- (none)');
    expect(text).not.toMatch(/Name /);
  });
  it('feedback input says when there was no interview', () => {
    const text = feedbackInput('Slot Booker', [
      { id: 'S1', code_summary: 'ok', code_strengths: ['a'], code_weaknesses: ['b'], interview_summary: null, interview_concerns: [] },
    ]);
    expect(text).toContain('## S1');
    expect(text).toContain('No interview.');
  });
  it('matchLines finds missing and ignores duplicate or unknown ids', () => {
    const { lines, missing } = matchLines(['C1', 'C2', 'C3'], [{ id: 'C1', v: 1 }, { id: 'C1', v: 2 }, { id: 'C9', v: 3 }, { id: 'C3', v: 4 }]);
    expect(lines.get('C1')).toEqual({ id: 'C1', v: 1 });
    expect(missing).toEqual(['C2']);
  });
});

describe('reportMarkdown', () => {
  const funnel: Funnel = { registered: 16, submitted: 12, screened: 12, invited: 12, interviewed: 12, shortlisted: 4, flagged: 2 };
  const entry = (rank: number): RankingEntry => ({
    rank,
    submission_id: `s${rank}`,
    interview_id: null,
    name: `Cand | ${rank}`,
    overall: 90 - rank,
    scores: { code_quality: 80, problem_solving: 80, interview: 80, tests_docs: 80 },
    adjusted: [],
    repo_url: 'https://github.com/x/y',
    strengths: 'Good tests.',
    watch_out: 'No logging.',
    ask_in_interview: 'What would you log?',
    note: 'Solid tests;\nquiet',
  });
  it('has the funnel, top 3 and a table for the rest', () => {
    const md = reportMarkdown({ roleTitle: 'Dev', companyName: 'Co', challengeTitle: 'Ch', funnel, ranking: [1, 2, 3, 4].map(entry) });
    expect(md).toContain('**4 shortlisted**');
    expect(md).toContain('How we score: Code quality 30% · Problem solving 30% · Interview 25% · Tests & docs 15%');
    expect(md).toContain('### #1 Cand | 1: 89');
    expect(md).toContain('## Ranks 4–4');
    expect(md).toContain('| 4 | Cand / 4 | 86 |');
    expect(md).toContain('Solid tests; quiet |');
  });
  it('has no table when there are 3 or fewer', () => {
    const md = reportMarkdown({ roleTitle: 'Dev', companyName: 'Co', challengeTitle: 'Ch', funnel, ranking: [entry(1)] });
    expect(md).not.toContain('## Ranks');
  });
});
