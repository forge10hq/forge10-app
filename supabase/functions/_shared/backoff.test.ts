import { describe, expect, it } from 'vitest';
import { backoffMs, decideRetry, MAX_ATTEMPTS } from './backoff';

describe('backoff', () => {
  it('waits 1 min, then 4 min', () => {
    expect(backoffMs(1)).toBe(60_000);
    expect(backoffMs(2)).toBe(240_000);
  });

  it('rate limits requeue without spending an attempt', () => {
    expect(decideRetry({ retryable: true, rateLimited: true, retryAfterMs: 12_000 }, 3)).toEqual({ action: 'requeue', delayMs: 12_000, countAttempt: false });
  });

  it('clamps provider delays to 5 s – 15 min', () => {
    expect(decideRetry({ retryable: true, rateLimited: true, retryAfterMs: 10 }, 1)).toMatchObject({ delayMs: 5_000 });
    expect(decideRetry({ retryable: true, rateLimited: true, retryAfterMs: 10 ** 9 }, 1)).toMatchObject({ delayMs: 900_000 });
  });

  it('retries retryable errors until the last attempt, then fails', () => {
    expect(decideRetry({ retryable: true }, 1)).toEqual({ action: 'requeue', delayMs: 60_000, countAttempt: true });
    expect(decideRetry({ retryable: true }, MAX_ATTEMPTS)).toEqual({ action: 'fail' });
    expect(decideRetry({ retryable: false }, 1)).toEqual({ action: 'fail' });
  });
});
