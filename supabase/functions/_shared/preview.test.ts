import { describe, expect, it } from 'vitest';
import { challengePreview } from './preview';

const full = JSON.stringify({ title: 'Slot "Booker"', brief_md: 'Line one\nकाम **bold**', deliverables_md: '- repo', time_limit_hours: 48 });

describe('challengePreview', () => {
  it('reads the finished answer', () => {
    expect(challengePreview(full)).toBe('Slot "Booker"\n\nLine one\nकाम **bold**\n\nWhat to submit\n\n- repo');
  });
  it('never throws and only grows, wherever the stream is cut', () => {
    let last = '';
    for (let i = 0; i <= full.length; i++) {
      const p = challengePreview(full.slice(0, i));
      expect(p.startsWith(last.trimEnd())).toBe(true);
      last = p;
    }
  });
  it('survives a cut inside an escape and caps the length', () => {
    expect(challengePreview('{"title":"a\\')).toBe('a');
    expect(challengePreview('{"title":"a\\u09')).toBe('a');
    expect(challengePreview('{"title":"abcdef"}', 3)).toBe('abc');
  });
});
