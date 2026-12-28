'use client';
import { RotateCcw } from 'lucide-react';
import { SCORE_FIELDS, SCORE_LABELS } from '@/lib/report';
import { OFFICIAL_WEIGHTS, isOfficial, setWeight, type Weights } from '@/lib/shortlist';

/** Four linked sliders, always 100% in total. Changes the visitor's own ranking, never the official one. */
export function WeightPanel({ weights, onChange }: { weights: Weights; onChange: (w: Weights) => void }) {
  const official = isOfficial(weights);
  return (
    <section aria-labelledby="weights-h" className="z-20 flex flex-col gap-5 rounded-card border-2 border-line bg-card p-5 sm:p-6 lg:sticky lg:top-[104px] lg:gap-3 lg:py-4 lg:shadow-[0_12px_32px_#0a0a0a]">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="weights-h" className="m-0 font-display text-[22px] font-extrabold tracking-[-0.02em]">
            What matters most to you?
          </h2>
          <p className="m-0 text-[15px] text-body" role="status">
            {official ? 'Drag a slider and the list re-ranks. These are Forge10’s weights.' : 'Ranked by your weights. The Forge10 rank stays on every candidate.'}
          </p>
        </div>
        {!official && (
          <button
            type="button"
            onClick={() => onChange(OFFICIAL_WEIGHTS)}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-btn border-2 border-line px-3 text-[14px] font-bold hover:border-ink"
          >
            <RotateCcw className="size-4" aria-hidden="true" /> Forge10 weights
          </button>
        )}
      </div>
      <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
        {SCORE_FIELDS.map((k) => (
          <label key={k} className="flex flex-col gap-1">
            <span className="flex items-baseline justify-between gap-2 text-[15px] font-bold">
              {SCORE_LABELS[k]}
              <span className="font-mono tabular-nums text-ember-ink">{weights[k]}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              value={weights[k]}
              aria-valuetext={`${weights[k]} percent`}
              onChange={(e) => onChange(setWeight(weights, k, Number(e.target.value)))}
              className="heat-range"
              style={{ ['--v' as string]: `${weights[k]}%` }}
            />
          </label>
        ))}
      </div>
    </section>
  );
}
