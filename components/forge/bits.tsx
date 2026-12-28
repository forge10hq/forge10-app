import * as React from 'react';
import { cn } from '@/lib/utils';

/** Mono uppercase eyebrow, as on the website's section labels. */
export function Eyebrow({ className, ...props }: React.ComponentProps<'p'>) {
  return <p className={cn('m-0 font-mono text-[13px] font-bold uppercase tracking-[0.06em] text-ember-ink', className)} {...props} />;
}

export function PageTitle({ className, ...props }: React.ComponentProps<'h1'>) {
  return (
    <h1
      className={cn('m-0 font-display text-[clamp(30px,4vw,44px)] font-extrabold leading-[1.02] tracking-[-0.03em] text-balance', className)}
      {...props}
    />
  );
}

/** Card surface: 2px ink border, 8px radius, hard shadow. `lift` adds the website's hover lift. */
export function Card({ className, shadow = 6, lift, ...props }: React.ComponentProps<'div'> & { shadow?: 0 | 3 | 4 | 6; lift?: boolean }) {
  return (
    <div
      className={cn('rounded-card border-2 border-line bg-card', lift && 'lift', className)}
      style={{ ['--sh' as string]: `${shadow}px`, boxShadow: lift ? undefined : shadow ? `${shadow}px ${shadow}px 0 var(--color-shade)` : undefined }}
      {...props}
    />
  );
}

/** Page container: same 1200px measure as the website. */
export function Container({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn('mx-auto w-full max-w-[1200px] px-4 sm:px-6', className)} {...props} />;
}
