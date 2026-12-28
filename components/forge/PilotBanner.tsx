import { env } from '@/lib/env';

/** Shown while AI_TIER=free: free-tier Gemini may use data for model improvement (spec rule 7). */
export function PilotBanner() {
  if (env.aiTier !== 'free') return null;
  return (
    <div className="on-ink border-b-2 border-line bg-coal text-ink" role="note">
      <p className="mx-auto m-0 flex max-w-[1200px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-[6px] font-mono text-[12px] font-bold uppercase tracking-[0.06em] sm:px-6">
        <span className="rounded-chip bg-ember px-[6px] py-[1px] text-coal">Pilot / test mode</span>
        <span className="font-medium normal-case tracking-normal text-smoke">
          <span className="sm:hidden">Test data only.</span>
          <span className="hidden sm:inline">Use test data or consenting pilot participants only.</span>
        </span>
      </p>
    </div>
  );
}
