/**
 * worker: processes the jobs queue one job at a time (spec §8, free-tier rate limits).
 * Called by pg_cron every minute and right after "Run screening" (via public.wake_worker()).
 * Auth: x-worker-secret header must equal WORKER_SECRET. JWT verification is off for this function.
 *
 * Loop: claim_next_job() → run → done | requeue with backoff | failed. Stops starting new jobs after
 * ~40 s so a single invocation stays inside the 150 s Edge Function wall clock.
 */
import '@supabase/functions-js/edge-runtime.d.ts';
import { withSupabase } from '@supabase/server';
import { AiError } from '../_shared/ai.ts';
import { decideRetry } from '../_shared/backoff.ts';
import { ScreenError, screenSubmission } from '../_shared/screen.ts';
import { planInterview, scoreInterview } from '../_shared/interview-jobs.ts';
import { buildReport, writeFeedback } from '../_shared/report-job.ts';
import { fail, json } from '../_shared/cors.ts';

// Hosted Free plan: 150 s wall clock per invocation. Stop starting jobs after 40 s so one slow AI call (≤ 90 s) still fits.
const TIME_BUDGET_MS = 40_000;

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Classify any error into what the retry policy needs. Messages stay short and secret-free. */
function classify(
  e: unknown,
): {
  retryable: boolean;
  rateLimited?: boolean;
  retryAfterMs?: number;
  message: string;
} {
  if (e instanceof ScreenError) {
    return {
      retryable: e.retryable,
      rateLimited: e.rateLimited,
      retryAfterMs: e.retryAfterMs,
      message: e.message,
    };
  }
  if (e instanceof AiError) {
    if (e.code === 'rate_limited') {
      return {
        retryable: true,
        rateLimited: true,
        retryAfterMs: e.retryAfterMs,
        message: 'AI rate limit reached',
      };
    }
    return {
      retryable: e.code !== 'not_configured',
      message: `AI: ${e.message}`.slice(0, 200),
    };
  }
  return { retryable: true, message: 'Unexpected error' };
}

export default {
  fetch: withSupabase({ auth: 'none' }, async (req, ctx) => {
    if (req.method !== 'POST') {
      return fail(405, 'method_not_allowed', 'Use POST.');
    }
    const expected = Deno.env.get('WORKER_SECRET') ?? '';
    const got = req.headers.get('x-worker-secret') ?? '';
    if (!expected || !safeEqual(got, expected)) {
      return fail(401, 'unauthorized', 'Not allowed.');
    }

    // Reply at once and work in the background: the caller (pg_net / cron) only needs a nudge,
    // and holding its connection for minutes just produces client timeouts.
    const work = drain(ctx.supabaseAdmin).catch((e) =>
      console.error(
        'worker loop failed:',
        e instanceof Error ? e.message : 'unknown',
      )
    );
    // deno-lint-ignore no-explicit-any
    const rt = (globalThis as any).EdgeRuntime;
    if (rt?.waitUntil) rt.waitUntil(work);
    return json({ accepted: true }, 202);
  }),
};

// deno-lint-ignore no-explicit-any
async function drain(admin: any): Promise<void> {
  const started = Date.now();
  const results: Array<{ job: string; outcome: string }> = [];

  while (Date.now() - started < TIME_BUDGET_MS) {
    const { data, error } = await admin.rpc('claim_next_job');
    if (error) {
      console.error('claim_next_job failed:', error.message);
      break;
    }
    const job = Array.isArray(data) ? data[0] : null;
    if (!job) break;

    try {
      let outcome: string;
      if (job.type === 'screen') {
        const r = await screenSubmission(admin, job.ref_id, { since: job.created_at });
        outcome = r.resumedCode ? `${r.status} (code review reused)` : r.status;
      } else if (job.type === 'plan_interview') {
        outcome = await planInterview(admin, job.ref_id);
      } else if (job.type === 'score_interview') {
        outcome = await scoreInterview(admin, job.ref_id);
      } else if (job.type === 'build_report') {
        outcome = await buildReport(admin, job.ref_id);
      } else if (job.type === 'write_feedback') {
        outcome = await writeFeedback(admin, job.ref_id);
      } else {
        throw new ScreenError(`Job type ${job.type} is not handled yet.`, false);
      }
      await admin.from('jobs').update({ status: 'done', last_error: null }).eq('id', job.id);
      results.push({ job: job.id, outcome });
    } catch (e) {
      const c = classify(e);
      if (c.message === 'Unexpected error') {
        console.error(`job ${job.type} failed:`, e instanceof Error ? e.message.slice(0, 300) : 'unknown');
      }
      const d = decideRetry(c, job.attempts);
      if (d.action === 'requeue') {
        await admin
          .from('jobs')
          .update({
            status: 'queued',
            run_after: new Date(Date.now() + d.delayMs).toISOString(),
            attempts: d.countAttempt ? job.attempts : Math.max(0, job.attempts - 1),
            last_error: c.message,
          })
          .eq('id', job.id);
        results.push({
          job: job.id,
          outcome: `requeued in ${Math.round(d.delayMs / 1000)}s`,
        });
        if (c.rateLimited) break; // the provider asked us to wait: stop this run
      } else {
        await admin.from('jobs').update({
          status: 'failed',
          last_error: c.message,
        }).eq('id', job.id);
        if (job.type === 'screen') {
          // back to 'submitted' so "Run screening" can pick it up again
          await admin.from('submissions').update({ status: 'submitted' }).eq(
            'id',
            job.ref_id,
          ).eq('status', 'screening');
        }
        if (job.type === 'plan_interview' || job.type === 'score_interview') {
          // shown to the admin, who can re-plan / re-score
          await admin.from('interviews').update({ last_error: c.message }).eq('id', job.ref_id);
        }
        if (job.type === 'build_report' || job.type === 'write_feedback') {
          // shown on the admin shortlist page, which offers "Build again"
          const prefix = job.type === 'write_feedback' ? 'Feedback: ' : '';
          await admin.from('shortlists').upsert({ role_id: job.ref_id, last_error: `${prefix}${c.message}`.slice(0, 200) }, { onConflict: 'role_id' });
        }
        results.push({ job: job.id, outcome: 'failed' });
      }
    }
  }
  if (results.length) console.log('worker processed', JSON.stringify(results));
}
