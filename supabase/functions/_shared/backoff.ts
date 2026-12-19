/** Retry policy for the jobs worker. Pure, unit-tested. */
export const MAX_ATTEMPTS = 3;

/** Delay before retrying after a non-rate-limit failure: attempt 1 → 1 min, attempt 2 → 4 min. */
export function backoffMs(attempt: number): number {
  return 60_000 * 4 ** Math.max(0, attempt - 1);
}

export type RetryDecision =
  | { action: 'requeue'; delayMs: number; countAttempt: boolean }
  | { action: 'fail' };

/**
 * rate-limited → requeue after the provider's delay without spending an attempt;
 * retryable → requeue with backoff until MAX_ATTEMPTS; otherwise fail.
 */
export function decideRetry(e: { retryable: boolean; rateLimited?: boolean; retryAfterMs?: number }, attempts: number): RetryDecision {
  if (e.rateLimited) return { action: 'requeue', delayMs: Math.min(Math.max(e.retryAfterMs ?? 60_000, 5_000), 15 * 60_000), countAttempt: false };
  if (e.retryable && attempts < MAX_ATTEMPTS) return { action: 'requeue', delayMs: backoffMs(attempts), countAttempt: true };
  return { action: 'fail' };
}
