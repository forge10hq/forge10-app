'use client';
import { useCallback, useEffect, useState } from 'react';
import { MessageSquareQuote, RotateCw, Send, XCircle } from 'lucide-react';
import { friendlyDbError, supabase } from '@/lib/supabase';
import { integrityNotes, type Integrity } from '@/lib/interview/integrity';
import { quoteMatches } from '@/lib/interview/transcript';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';

export type InterviewSummary = {
  id: string;
  submission_id: string;
  status: 'scheduled' | 'in_progress' | 'completed' | 'abandoned';
  mode: 'voice' | 'text';
  ready: boolean;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
  scores: InterviewScores | null;
  last_error: string | null;
  answers: number;
};
export type InterviewScores = { interview: number; understanding_of_own_code: number; communication: number; depth: number };

type Full = {
  id: string;
  status: InterviewSummary['status'];
  mode: 'voice' | 'text';
  started_at: string | null;
  ended_at: string | null;
  transcript: Array<{ seq: number; role: 'interviewer' | 'candidate'; text: string; q?: number | null }>;
  integrity: Partial<Integrity> | null;
  scores: InterviewScores | null;
  summary: string | null;
  ask_in_interview: string | null;
  report: { evidence: { quote: string; why: string }[]; concerns: string[]; dropped_quotes: number; talk_ratio: number | null; redactions: number } | null;
  plan: { questions: { question: string; file: string; start_line: number; end_line: number }[]; model?: string } | null;
  model: string | null;
  last_error: string | null;
  expires_at: string | null;
};

export const INTERVIEW_TONE: Record<InterviewSummary['status'], 'neutral' | 'ink' | 'ember' | 'ok' | 'warn' | 'bad' | 'muted'> = {
  scheduled: 'ember',
  in_progress: 'warn',
  completed: 'ink',
  abandoned: 'muted',
};

const SUB_SCORES: { key: keyof InterviewScores; label: string }[] = [
  { key: 'interview', label: 'Interview' },
  { key: 'understanding_of_own_code', label: 'Own code' },
  { key: 'communication', label: 'Communication' },
  { key: 'depth', label: 'Depth' },
];

/** The admin's view of one submission's interview: invite, status, scores with evidence, transcript. */
export function InterviewReport({
  submissionId,
  submissionStatus,
  summary,
  effectiveInterview,
  onChanged,
}: {
  submissionId: string;
  submissionStatus: string;
  summary: InterviewSummary | null;
  effectiveInterview: number | undefined;
  onChanged: () => Promise<void>;
}) {
  const [full, setFull] = useState<{ status: 'idle' | 'loading' | 'error' | 'ready'; data: Full | null }>({ status: 'idle', data: null });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!summary) return setFull({ status: 'ready', data: null });
    setFull((f) => ({ status: f.data ? 'ready' : 'loading', data: f.data }));
    const { data, error } = await supabase()
      .from('interviews')
      .select('id, status, mode, started_at, ended_at, transcript, integrity, scores, summary, ask_in_interview, report, plan, model, last_error, expires_at')
      .eq('id', summary.id)
      .maybeSingle();
    if (error) return setFull({ status: 'error', data: null });
    setFull({ status: 'ready', data: data as unknown as Full });
  }, [summary]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch when the tab opens
    load();
  }, [load]);

  async function act(fn: () => PromiseLike<{ error: { message?: string; code?: string } | null }>, ok: string) {
    setBusy(true);
    const { error } = await fn();
    setBusy(false);
    if (error) return toast.error(friendlyDbError(error));
    toast.success(ok);
    await onChanged();
  }

  const canInvite = ['screened', 'flagged'].includes(submissionStatus) && (!summary || ['completed', 'abandoned'].includes(summary.status));
  const sb = supabase();

  if (!summary) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="m-0 text-[15px] text-muted">
          {canInvite ? 'Not invited yet. The builder gets a short AI interview about their own code (about 15 min, voice or text).' : 'Screen this submission first, then invite it.'}
        </p>
        {canInvite && (
          <Button variant="ember" size="sm" disabled={busy} onClick={() => act(() => sb.rpc('invite_to_interview', { p_submission_id: submissionId }), 'Invited. Questions are being prepared.')}>
            <Send aria-hidden="true" /> Invite to interview
          </Button>
        )}
      </div>
    );
  }

  const d = full.data;
  const evidence = d?.report?.evidence ?? [];
  const notes = integrityNotes(d?.integrity);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={INTERVIEW_TONE[summary.status]}>{summary.status.replace('_', ' ')}</Badge>
        <Badge tone="neutral">{summary.mode}</Badge>
        {summary.status === 'scheduled' && <Badge tone={summary.ready ? 'ok' : 'warn'}>{summary.ready ? 'questions ready' : 'preparing questions'}</Badge>}
        {d?.started_at && (
          <span className="font-mono text-[12px] text-muted">
            {new Date(d.started_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
            {d.ended_at ? ` · ${Math.max(1, Math.round((new Date(d.ended_at).getTime() - new Date(d.started_at).getTime()) / 60000))} min` : ''}
          </span>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {summary.status === 'scheduled' && (
          <>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => act(() => sb.rpc('replan_interview', { p_interview_id: summary.id }), 'Re-planning the questions')}>
              <RotateCw aria-hidden="true" /> Re-plan questions
            </Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => act(() => sb.rpc('cancel_invite', { p_interview_id: summary.id }), 'Invite cancelled')}>
              <XCircle aria-hidden="true" /> Cancel invite
            </Button>
          </>
        )}
        {summary.status === 'completed' && (
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => act(() => sb.rpc('rescore_interview', { p_interview_id: summary.id }), 'Re-scoring queued')}>
            <RotateCw aria-hidden="true" /> Re-score
          </Button>
        )}
        {canInvite && (
          <Button variant="ember" size="sm" disabled={busy} onClick={() => act(() => sb.rpc('invite_to_interview', { p_submission_id: submissionId }), 'Invited again')}>
            <Send aria-hidden="true" /> Invite again
          </Button>
        )}
      </div>

      {(summary.last_error || d?.last_error) && (
        <p className="m-0 rounded-btn border-2 border-ink bg-bad/40 p-3 text-[14px]">{d?.last_error ?? summary.last_error}</p>
      )}

      {full.status === 'loading' && <p className="m-0 text-[15px] text-muted">Loading…</p>}
      {full.status === 'error' && <p className="m-0 text-[15px] text-ember-ink">Could not load the interview.</p>}

      {d?.scores && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
            {SUB_SCORES.map((s) => {
              const v = s.key === 'interview' ? (effectiveInterview ?? d.scores![s.key]) : d.scores![s.key];
              const over = s.key === 'interview' && effectiveInterview !== undefined && effectiveInterview !== d.scores!.interview;
              return (
                <div key={s.key} className={cn('flex min-w-0 flex-col gap-1 rounded-btn border-2 p-2 sm:p-3', s.key === 'interview' ? 'border-ink bg-ember/15' : 'border-ink')}>
                  <span className="font-mono text-[10px] font-bold uppercase leading-tight tracking-[0.04em] text-muted sm:text-[11px]">{s.label}</span>
                  <span className="font-display text-[24px] font-extrabold tabular-nums sm:text-[28px]">{v}</span>
                  {over && <span className="font-mono text-[11px] text-ember-ink">AI said {d.scores!.interview}</span>}
                </div>
              );
            })}
          </div>
          {d.summary && <p className="m-0 whitespace-pre-line text-[16px] leading-[1.55]">{d.summary}</p>}
          {d.ask_in_interview && (
            <p className="m-0 rounded-btn border-2 border-ink bg-warn/60 p-3 text-[15px]">
              <span className="font-mono text-[11px] font-bold uppercase tracking-[0.06em]">Ask in the human interview · </span>
              {d.ask_in_interview}
            </p>
          )}
          {evidence.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="m-0 font-mono text-[12px] font-bold uppercase tracking-[0.06em] text-ember-ink">Evidence (quoted from the transcript)</h3>
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {evidence.map((e, i) => (
                  <li key={i} className="rounded-btn border-2 border-hairline p-3 text-[15px]">
                    <q className="font-bold">{e.quote}</q>
                    <p className="m-0 mt-1 text-body">{e.why}</p>
                  </li>
                ))}
              </ul>
              {!!d.report?.dropped_quotes && (
                <p className="m-0 font-mono text-[11px] text-muted">{d.report.dropped_quotes} quote(s) from the AI were not found in the transcript and were removed.</p>
              )}
            </section>
          )}
          {!!d.report?.concerns.length && (
            <section className="flex flex-col gap-2">
              <h3 className="m-0 font-mono text-[12px] font-bold uppercase tracking-[0.06em] text-ember-ink">Concerns</h3>
              <ul className="m-0 flex flex-col gap-1 pl-5 text-[15px] leading-[1.5]">
                {d.report.concerns.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {summary.status === 'completed' && d && !d.scores && !d.last_error && <p className="m-0 text-[15px] text-muted">Scoring in progress…</p>}

      {d && (notes.length > 0 || d.report?.talk_ratio != null) && (
        <section className="flex flex-col gap-2 rounded-card border-2 border-dashed border-stone p-4">
          <h3 className="m-0 font-mono text-[12px] font-bold uppercase tracking-[0.06em]">Integrity signals · context, not a verdict</h3>
          <ul className="m-0 flex flex-col gap-1 pl-5 text-[14px] leading-[1.5]">
            {d.report?.talk_ratio != null && <li>Candidate spoke {Math.round(d.report.talk_ratio * 100)}% of the words (target 70%+).</li>}
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </section>
      )}

      {d && d.transcript.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="m-0 font-mono text-[12px] font-bold uppercase tracking-[0.06em]">Transcript</h3>
          <ol className="m-0 flex max-h-[420px] list-none flex-col gap-3 overflow-auto rounded-btn border-2 border-hairline p-3">
            {d.transcript.map((t) => {
              const hit = t.role === 'candidate' && evidence.some((e) => quoteMatches(e.quote, t.text));
              return (
                <li key={t.seq} className={cn('flex flex-col gap-0.5 pl-3', hit ? 'border-l-4 border-ember bg-ember/10 py-1' : 'border-l-4 border-transparent')}>
                  <span className={cn('font-mono text-[11px] font-bold uppercase tracking-[0.06em]', t.role === 'candidate' ? 'text-ember-ink' : 'text-muted')}>
                    {t.role === 'candidate' ? 'Candidate' : `Interviewer${t.q ? ` · Q${t.q}` : ''}`}
                    {hit && (
                      <span className="ml-2 inline-flex items-center gap-1 normal-case">
                        <MessageSquareQuote className="size-3" aria-hidden="true" /> evidence
                      </span>
                    )}
                  </span>
                  <p className="m-0 text-[15px] leading-[1.5]">{t.text}</p>
                </li>
              );
            })}
          </ol>
          <p className="m-0 font-mono text-[11px] text-muted">
            {d.mode === 'voice' ? 'Voice transcript from speech-to-text; reported by the candidate’s browser.' : 'Text transcript written by the server.'}
            {d.report ? ` · ${d.report.redactions} personal details redacted before scoring` : ''}
          </p>
        </section>
      )}

      {d?.plan?.questions?.length ? (
        <details className="rounded-btn border-2 border-hairline p-3">
          <summary className="cursor-pointer font-mono text-[12px] font-bold uppercase tracking-[0.04em]">Planned questions ({d.plan.questions.length})</summary>
          <ol className="mt-3 flex flex-col gap-2 pl-5 text-[14px]">
            {d.plan.questions.map((q, i) => (
              <li key={i}>
                {q.question}{' '}
                <span className="font-mono text-[12px] text-muted">
                  {q.file}:{q.start_line}–{q.end_line}
                </span>
              </li>
            ))}
          </ol>
        </details>
      ) : null}
      {(d?.model || d?.plan?.model) && (
        <p className="m-0 font-mono text-[11px] text-muted">
          {d?.plan?.model ? `Questions: ${d.plan.model}` : ''}
          {d?.plan?.model && d?.model ? ' · ' : ''}
          {d?.model ? `Scoring: ${d.model}` : ''}
          {d?.mode === 'voice' ? ' · Voice: Gemini Live' : ''}
        </p>
      )}
    </div>
  );
}
