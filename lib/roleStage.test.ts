import { describe, expect, it } from 'vitest';
import { roleStage } from './roleStage';

describe('roleStage', () => {
  it('stays live until the first submission is screened', () => {
    expect(roleStage('live')).toBe('live');
    expect(roleStage('live', { screened: 0, invited: 0 })).toBe('live');
  });
  it('moves through screening and interviewing while the role is live', () => {
    expect(roleStage('live', { screened: 1, invited: 0 })).toBe('screening');
    expect(roleStage('live', { screened: 5, invited: 2 })).toBe('interviewing');
  });
  it('never moves a role back from a stored later status, or forward from a draft', () => {
    expect(roleStage('interviewing', { screened: 3, invited: 0 })).toBe('interviewing');
    expect(roleStage('shortlisted', { screened: 12, invited: 12 })).toBe('shortlisted');
    expect(roleStage('closed', { screened: 12, invited: 12 })).toBe('closed');
    expect(roleStage('draft', { screened: 0, invited: 0 })).toBe('draft');
  });
});
