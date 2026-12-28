'use client';
/** Score visuals: numbers that spin up like a speedometer, bars that heat from cold steel to amber. */
import { useEffect, useRef } from 'react';
import { animate, motion, useInView, useReducedMotion } from 'motion/react';
import { cn } from '@/lib/utils';

export const EASE = { duration: 0.45, ease: 'easeOut' } as const;

/** Counts from the last shown value (0 at first) to `value`. Screen readers get the final number only. */
export function CountUp({ value, className, duration = 0.5 }: { value: number; className?: string; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(0);
  const seen = useInView(ref, { once: true });
  const still = useReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el || !seen) return;
    const set = (v: number) => {
      shown.current = v;
      el.textContent = String(Math.round(v));
    };
    if (still) return set(value);
    const run = animate(shown.current, value, { duration, ease: 'easeOut', onUpdate: set });
    return () => run.stop();
  }, [value, seen, still, duration]);
  return (
    <span className={cn('tabular-nums', className)}>
      <span ref={ref} aria-hidden="true">
        0
      </span>
      <span className="sr-only">{value}</span>
    </span>
  );
}

/** Cold grey → dull red → molten orange → amber, as far as the score goes. */
const HEAT = ['#57534e', '#9a3412', '#ea580c', '#f97316', '#fbbf24'];
const heatFor = (v: number) => HEAT.slice(0, v >= 85 ? 5 : v >= 70 ? 4 : 3);

export function HeatBar({ value, delay = 0, className }: { value: number; delay?: number; className?: string }) {
  const colors = heatFor(value);
  const end = colors[colors.length - 1];
  return (
    <span className={cn('block h-2.5 overflow-hidden rounded-full bg-hairline', className)} aria-hidden="true">
      <motion.span
        className="block h-full origin-left rounded-full"
        initial={{ scaleX: 0, backgroundColor: colors[0] }}
        whileInView={{ scaleX: value / 100, backgroundColor: colors }}
        viewport={{ once: true }}
        transition={{ duration: 0.5, ease: 'easeOut', delay }}
        style={{ boxShadow: `0 0 12px ${end}` }}
      />
    </span>
  );
}
