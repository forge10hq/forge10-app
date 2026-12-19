import { describe, expect, it } from 'vitest';
import { candidateShare, TranscriptBuilder } from './transcript';
import { integrityNotes, newIntegrity } from './integrity';

describe('TranscriptBuilder', () => {
  it('joins streamed fragments into turns and closes on speaker change', () => {
    const b = new TranscriptBuilder();
    b.add('interviewer', 'Hi, I am ', 0, 0);
    b.add('interviewer', 'the interviewer.', 0, 100);
    b.add('candidate', ' Hello', 0, 900);
    b.add('candidate', ' there. ', 0, 1000);
    expect(b.turns).toHaveLength(1);
    expect(b.all.at(-1)).toMatchObject({ role: 'candidate', live: true });
    b.close();
    expect(b.turns.map((t) => [t.seq, t.role, t.text])).toEqual([
      [1, 'interviewer', 'Hi, I am the interviewer.'],
      [2, 'candidate', 'Hello there.'],
    ]);
    expect(b.turns[1].t).toBe(900);
  });
  it('continues numbering after a reconnect and returns only unsaved turns', () => {
    const b = new TranscriptBuilder(7);
    b.add('interviewer', 'Q2?', 2, 0);
    b.close();
    b.add('candidate', 'Answer', 2, 10);
    b.close();
    expect(b.since(8).map((t) => t.seq)).toEqual([9]);
  });
  it('keeps a sentence whole when a new question starts mid-turn', () => {
    const b = new TranscriptBuilder();
    b.add('interviewer', "Great. Let's start with the code on", null, 0);
    b.retag(1);
    b.add('interviewer', ' your screen. Why a lock?', 1, 50);
    b.close();
    expect(b.turns).toEqual([{ seq: 1, role: 'interviewer', text: "Great. Let's start with the code on your screen. Why a lock?", q: 1, t: 0 }]);
  });
  it('ignores empty fragments and blank turns', () => {
    const b = new TranscriptBuilder();
    b.add('candidate', '', null, 0);
    b.add('candidate', '   ', null, 0);
    b.close();
    expect(b.turns).toHaveLength(0);
  });
});

describe('talk share and integrity notes', () => {
  it('measures the candidate share of words', () => {
    expect(candidateShare([{ role: 'interviewer', text: 'Why?' }, { role: 'candidate', text: 'Because it is safer' }])).toBe(0.8);
  });
  it('writes plain notes, never a verdict', () => {
    const i = { ...newIntegrity(), blur_count: 2, blur_ms: 12_400, nudges: 1, answer_delays_ms: [1000, 3000, 2000] };
    expect(integrityNotes(i)).toEqual([
      'Left the interview tab 2× (12 s in total).',
      'Silent for 20 s+ 1× (the interviewer rephrased or moved on).',
      'Typical pause before answering: 2.0 s.',
    ]);
  });
});
