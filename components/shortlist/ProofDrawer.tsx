'use client';
/** Proof View: what one score is based on. The candidate's own words, then the lines of code. */
import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { FileCode2, MessageSquareQuote } from 'lucide-react';
import type { DemoCandidate, Proof } from '@/lib/demo/shortlist';
import { SCORE_FIELDS, SCORE_LABELS } from '@/lib/report';
import { cn } from '@/lib/utils';
import { SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Transcript } from '@/components/forge/InterviewEvidence';
import { DecisionPanel, type Room } from './decisions';
import { CountUp, EASE, HeatBar } from './heat';

export type ScoreKey = (typeof SCORE_FIELDS)[number];
const H = 'm-0 inline-flex items-center gap-2 font-mono text-[12px] font-bold uppercase tracking-[0.06em] text-ember-ink';

export function ProofDrawer({ c, initial, room }: { c: DemoCandidate; initial: ScoreKey; room: Room | null }) {
  const [key, setKey] = useState<ScoreKey>(initial);
  const e = c.entry;
  const p = c.proofs[key];
  return (
    <SheetContent>
      <div className="flex flex-col gap-7 p-5 pt-16 sm:p-8 sm:pt-8">
        <header className="flex flex-col gap-5">
          <div className="flex items-start justify-between gap-4 pr-12">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="font-mono text-[13px] font-bold text-ember-ink">Forge10 rank #{e.rank}</span>
              <SheetTitle className="break-words pr-0">{e.name}</SheetTitle>
            </div>
            <CountUp value={e.overall} className="font-display text-[52px] font-extrabold leading-none" />
          </div>
          <SheetDescription>Pick a score to see what it is based on.</SheetDescription>
          <div role="group" aria-label="Scores" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {SCORE_FIELDS.map((k, i) => (
              <button
                key={k}
                type="button"
                aria-pressed={k === key}
                onClick={() => setKey(k)}
                className={cn(
                  'flex cursor-pointer flex-col gap-2 rounded-btn border-2 p-3 text-left transition-colors duration-300',
                  k === key ? 'border-ember bg-ember/10' : 'border-line hover:border-ink',
                )}
              >
                <span className="flex w-full items-baseline justify-between gap-2 sm:flex-col sm:gap-0">
                  <span className="text-[14px] text-body">{SCORE_LABELS[k]}</span>
                  <span className="font-display text-[24px] font-extrabold leading-tight tabular-nums">{e.scores[k]}</span>
                </span>
                <HeatBar value={e.scores[k]} delay={i * 0.06} className="h-1.5 w-full" />
              </button>
            ))}
          </div>
        </header>

        <div aria-live="polite">
          <AnimatePresence mode="wait" initial>
            <motion.div key={key} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.3, ease: 'easeOut' }}>
              <ProofBody p={p} transcript={c.transcript} />
            </motion.div>
          </AnimatePresence>
        </div>

        {room && <DecisionPanel id={e.submission_id} name={e.name} room={room} demo />}

        <section className="flex flex-col gap-3 text-[15px] leading-[1.55]">
          <h3 className={H}>The full picture</h3>
          <p className="m-0">
            <strong>Code:</strong> {c.codeSummary}
          </p>
          <p className="m-0">
            <strong>Interview:</strong> {c.summary}
          </p>
          <p className="m-0">
            <strong>Watch out:</strong> {e.watch_out}
          </p>
          <p className="m-0 rounded-btn bg-paper-2 p-3">
            <strong>Ask in interview:</strong> {e.ask_in_interview}
          </p>
        </section>

        <details className="rounded-card border-2 border-line p-4">
          <summary className="cursor-pointer font-bold">Read the whole interview</summary>
          <div className="mt-4">
            <Transcript turns={c.transcript} evidence={SCORE_FIELDS.map((k) => ({ quote: c.proofs[k].quote, why: '' }))} mode="voice" maxHeight={false} />
          </div>
        </details>
      </div>
    </SheetContent>
  );
}

const slide = (delay: number) => ({
  initial: { opacity: 0, x: 40 },
  animate: { opacity: 1, x: 0 },
  transition: { ...EASE, delay },
});

function ProofBody({ p, transcript }: { p: Proof; transcript: DemoCandidate['transcript'] }) {
  const at = transcript.findIndex((t) => t.role === 'candidate' && t.text.includes(p.quote));
  const answer = transcript[at].text;
  const i = answer.indexOf(p.quote);
  return (
    <div className="flex flex-col gap-6">
      <motion.section {...slide(0)} className="flex flex-col gap-3">
        <h3 className={H}>
          <MessageSquareQuote className="size-4" aria-hidden="true" /> What they said
        </h3>
        <p className="m-0 text-[14px] text-muted">{transcript[at - 1]?.text}</p>
        <blockquote className="m-0 border-l-4 border-ember pl-4 text-[17px] leading-[1.6] text-body">
          {answer.slice(0, i)}
          <motion.mark
            className="proof-mark"
            initial={{ backgroundSize: '0% 100%' }}
            animate={{ backgroundSize: '100% 100%' }}
            transition={{ duration: 0.5, ease: 'easeOut', delay: 0.35 }}
          >
            {p.quote}
          </motion.mark>
          {answer.slice(i + p.quote.length)}
        </blockquote>
        <p className="m-0 text-[15px] leading-[1.55]">
          <strong>Why it counts:</strong> {p.why}
        </p>
      </motion.section>

      <motion.section {...slide(0.12)} className="flex flex-col gap-3">
        <h3 className={H}>
          <FileCode2 className="size-4" aria-hidden="true" /> What they wrote
        </h3>
        <div className="overflow-hidden rounded-card border-2 border-line bg-coal">
          <div className="border-b-2 border-soot px-4 py-2 font-mono text-[13px] text-smoke">{p.code.file}</div>
          <div className="overflow-x-auto py-2" tabIndex={0} role="region" aria-label={`Code from ${p.code.file}`}>
            <pre className="m-0 w-max min-w-full font-mono text-[13px] leading-[1.7]">
              {p.code.lines.map((l, n) => (
                <motion.div
                  key={n}
                  className="flex pr-4"
                  initial={{ backgroundColor: 'rgba(249,115,22,0)', boxShadow: 'inset 0px 0 0 #f97316' }}
                  animate={l.hot ? { backgroundColor: 'rgba(249,115,22,0.2)', boxShadow: 'inset 4px 0 0 #f97316' } : undefined}
                  transition={{ duration: 0.4, ease: 'easeOut', delay: 0.4 + n * 0.05 }}
                >
                  <span className="w-12 shrink-0 select-none pr-3 text-right text-ash">{p.code.start + n}</span>
                  <code className={cn('whitespace-pre', l.hot ? 'text-ink' : 'text-ash')}>{l.text || ' '}</code>
                </motion.div>
              ))}
            </pre>
          </div>
        </div>
        <p className="m-0 text-[15px] leading-[1.55] text-body">{p.code.note}</p>
      </motion.section>
    </div>
  );
}
