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

// ── In-call retry for one Gemini request (interactive generation with a deadline) ──
/** Never start an attempt with less time than this left: a challenge takes 10–70 s to write. */
export const AI_MIN_ATTEMPT_MS = 20_000;
/** One attempt's own cap, so a hung request still leaves room for a second try. */
export const AI_ATTEMPT_TIMEOUT_MS = 75_000;
/** The first attempt's cap when a fallback model is waiting: do not burn the budget on an overloaded model. */
export const AI_PRIMARY_TIMEOUT_MS = 45_000;
/** Same, when the answer is streamed: a healthy model starts writing within a few seconds. */
export const AI_FIRST_TEXT_TIMEOUT_MS = 20_000;
const AI_MAX_RETRIES = 3;
const AI_MAX_WAIT_MS = 30_000;

export type AiFailureKind = 'timeout' | 'network' | 'server' | 'rate_limited';

/** How long the next attempt may run, given the deadline (epoch ms). Below AI_MIN_ATTEMPT_MS means: do not start it. */
export function aiAttemptTimeoutMs(now: number, deadline: number, cap = AI_ATTEMPT_TIMEOUT_MS): number {
  return Math.max(0, Math.min(cap, deadline - now));
}

/** Attempt 0 uses the main model; once it has failed, every retry uses the fallback (if there is one). */
export function aiModelForAttempt(model: string, fallback: string | undefined, attempt: number): string {
  return attempt > 0 && fallback ? fallback : model;
}

/**
 * Delay before retrying a failed Gemini attempt, or null to give up.
 * `retries` = retries already made. Backoff 2 s → 6 s → 18 s; a 429 waits what the provider asks,
 * but a long wait (daily quota) is not worth retrying. Gives up when no full attempt fits before the deadline.
 */
export function aiRetryDelayMs(kind: AiFailureKind, retries: number, now: number, deadline: number, retryAfterMs?: number): number | null {
  if (retries >= AI_MAX_RETRIES) return null;
  let delay: number;
  if (kind === 'rate_limited') {
    delay = retryAfterMs ?? 10_000;
    if (delay > AI_MAX_WAIT_MS) return null;
  } else {
    delay = Math.min(2_000 * 3 ** retries, AI_MAX_WAIT_MS);
  }
  return now + delay + AI_MIN_ATTEMPT_MS <= deadline ? delay : null;
}
