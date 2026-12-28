'use client';
/** The pipeline as a forge floor: five stations, embers moving between them, counts that spin up in order. */
import { motion } from 'motion/react';
import { Anvil, Flame, Hammer, Mic, ScanSearch } from 'lucide-react';
import type { Funnel } from '@/lib/report';
import { cn } from '@/lib/utils';
import { CountUp } from '@/components/shortlist/heat';

const STATIONS = [
  { key: 'registered', label: 'Applied', Icon: Flame },
  { key: 'submitted', label: 'Challenged', Icon: Hammer },
  { key: 'screened', label: 'Screened', Icon: ScanSearch },
  { key: 'interviewed', label: 'Interviewed', Icon: Mic },
  { key: 'shortlisted', label: 'Shortlisted', Icon: Anvil },
] as const;

export function ForgeFloor({ funnel }: { funnel: Partial<Funnel> }) {
  return (
    <ol aria-label="Pipeline" className="m-0 flex list-none flex-col p-0 md:flex-row">
      {STATIONS.map(({ key, label, Icon }, i) => {
        const n = funnel[key] ?? 0;
        const next = i < STATIONS.length - 1 ? (funnel[STATIONS[i + 1].key] ?? 0) : 0;
        const last = i === STATIONS.length - 1;
        return (
          <motion.li
            key={key}
            initial={{ opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.45, ease: 'easeOut', delay: i * 0.12 }}
            className={cn('relative flex min-w-0 items-center gap-4 pb-9 last:pb-0 md:flex-col md:items-start md:gap-3 md:pb-0', !last && 'md:flex-1')}
          >
            {!last && (
              <span className="absolute bottom-0 left-[27px] top-14 w-0.5 bg-hairline md:bottom-auto md:left-14 md:right-0 md:top-[27px] md:h-0.5 md:w-auto" aria-hidden="true">
                {n > 0 && next > 0 && [0, 1, 2].slice(0, next > 9 ? 3 : 1).map((d) => <span key={d} className="floor-ember" style={{ animationDelay: `${d * 0.8 + i * 0.3}s` }} />)}
              </span>
            )}
            <span className={cn('relative flex size-14 shrink-0 items-center justify-center rounded-card border-2 bg-card', n > 0 ? 'border-ember text-ember-ink' : 'border-line text-muted', last && n > 0 && 'bg-ember text-coal')}>
              <Icon className="size-6" aria-hidden="true" />
            </span>
            <span className="flex items-baseline gap-3 md:flex-col md:gap-0">
              <CountUp value={n} className="font-display text-[40px] font-extrabold leading-none" />
              <span className="text-[15px] text-body">{label}</span>
            </span>
          </motion.li>
        );
      })}
    </ol>
  );
}
