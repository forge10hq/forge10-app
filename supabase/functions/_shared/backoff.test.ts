import { describe, expect, it } from 'vitest';
import { AI_ATTEMPT_TIMEOUT_MS, AI_MIN_ATTEMPT_MS, aiAttemptTimeoutMs, aiRetryDelayMs, backoffMs, decideRetry, MAX_ATTEMPTS, aiModelForAttempt, AI_PRIMARY_TIMEOUT_MS } from './backoff';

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

describe('aiRetryDelayMs (in-call Gemini retry)', () => {
  const now = 1_000_000;
  const far = now + 10 * 60_000;

  it('backs off 2 s, 6 s, 18 s, then gives up', () => {
    expect(aiRetryDelayMs('timeout', 0, now, far)).toBe(2_000);
    expect(aiRetryDelayMs('network', 1, now, far)).toBe(6_000);
    expect(aiRetryDelayMs('server', 2, now, far)).toBe(18_000);
    expect(aiRetryDelayMs('server', 3, now, far)).toBeNull();
  });

  it('waits what a 429 asks for, but not a long (daily-quota) wait', () => {
    expect(aiRetryDelayMs('rate_limited', 0, now, far, 12_000)).toBe(12_000);
    expect(aiRetryDelayMs('rate_limited', 0, now, far)).toBe(10_000);
    expect(aiRetryDelayMs('rate_limited', 0, now, far, 3_600_000)).toBeNull();
  });

  it('gives up when a full attempt no longer fits before the deadline', () => {
    expect(aiRetryDelayMs('timeout', 0, now, now + 2_000 + AI_MIN_ATTEMPT_MS)).toBe(2_000);
    expect(aiRetryDelayMs('timeout', 0, now, now + 2_000 + AI_MIN_ATTEMPT_MS - 1)).toBeNull();
  });

  it('caps one attempt, and shrinks it near the deadline', () => {
    expect(aiAttemptTimeoutMs(now, far)).toBe(AI_ATTEMPT_TIMEOUT_MS);
    expect(aiAttemptTimeoutMs(now, now + 30_000)).toBe(30_000);
    expect(aiAttemptTimeoutMs(now, now - 5)).toBe(0);
  });

  it('moves to the fallback model after the first failure, and only then', () => {
    expect(aiModelForAttempt('big', 'lite', 0)).toBe('big');
    expect(aiModelForAttempt('big', 'lite', 1)).toBe('lite');
    expect(aiModelForAttempt('big', undefined, 2)).toBe('big');
    expect(aiAttemptTimeoutMs(now, far, AI_PRIMARY_TIMEOUT_MS)).toBe(45_000);
  });

  it('a 130 s budget fits a 75 s timeout plus a full second attempt', () => {
    const deadline = now + 130_000;
    const afterFirst = now + AI_ATTEMPT_TIMEOUT_MS;
    const wait = aiRetryDelayMs('timeout', 0, afterFirst, deadline);
    expect(wait).toBe(2_000);
    expect(aiAttemptTimeoutMs(afterFirst + wait!, deadline)).toBeGreaterThanOrEqual(50_000);
  });
});
