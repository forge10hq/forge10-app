'use client';
import { MessageSquareQuote } from 'lucide-react';
import { integrityNotes, type Integrity } from '@/lib/interview/integrity';
import { quoteMatches } from '@/lib/interview/transcript';
import { cn } from '@/lib/utils';

export type Evidence = { quote: string; why: string };
export type TranscriptTurn = { seq: number; role: 'interviewer' | 'candidate'; text: string; q?: number | null };

const H = 'm-0 font-mono text-[12px] font-bold uppercase tracking-[0.06em]';

/** Quotes the Interview Scorer used, each verified against the transcript. */
export function EvidenceList({ evidence, dropped }: { evidence: Evidence[]; dropped?: number }) {
  if (!evidence.length) return null;
  return (
    <section className="flex flex-col gap-2">
      <h3 className={cn(H, 'text-ember-ink')}>Evidence (quoted from the transcript)</h3>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {evidence.map((e, i) => (
          <li key={i} className="rounded-btn border-2 border-hairline p-3 text-[15px]">
            <q className="font-bold">{e.quote}</q>
            <p className="m-0 mt-1 text-body">{e.why}</p>
          </li>
        ))}
      </ul>
      {!!dropped && <p className="m-0 font-mono text-[11px] text-muted">{dropped} quote(s) from the AI were not found in the transcript and were removed.</p>}
    </section>
  );
}

/** Integrity signals: context for a human, never a verdict. */
export function IntegrityBox({ integrity, talkRatio }: { integrity: Partial<Integrity> | null | undefined; talkRatio?: number | null }) {
  const notes = integrityNotes(integrity);
  if (!notes.length && talkRatio == null) return null;
  return (
    <section className="flex flex-col gap-2 rounded-card border-2 border-dashed border-stone p-4">
      <h3 className={H}>Integrity signals · context, not a verdict</h3>
      <ul className="m-0 flex flex-col gap-1 pl-5 text-[14px] leading-[1.5]">
        {talkRatio != null && <li>Candidate spoke {Math.round(talkRatio * 100)}% of the words (target 70%+).</li>}
        {notes.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
    </section>
  );
}

/** The interview transcript; candidate turns that contain an evidence quote are highlighted. */
export function Transcript({
  turns,
  evidence,
  mode,
  redactions,
  maxHeight = true,
}: {
  turns: TranscriptTurn[];
  evidence: Evidence[];
  mode: 'voice' | 'text';
  redactions?: number | null;
  maxHeight?: boolean;
}) {
  if (!turns.length) return null;
  return (
    <section className="flex flex-col gap-2">
      <h3 className={H}>Transcript</h3>
      <ol
        className={cn('m-0 flex list-none flex-col gap-3 rounded-btn border-2 border-hairline p-3', maxHeight && 'max-h-[420px] overflow-auto')}
        tabIndex={maxHeight ? 0 : undefined}
        aria-label="Interview transcript"
      >
        {turns.map((t) => {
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
        {mode === 'voice' ? 'Voice transcript from speech-to-text; reported by the candidate’s browser.' : 'Text transcript written by the server.'}
        {redactions != null ? ` · ${redactions} personal details redacted before scoring` : ''}
      </p>
    </section>
  );
}
