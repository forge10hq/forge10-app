'use client';
import * as React from 'react';
import { Progress as ProgressPrimitive } from 'radix-ui';
import { cn } from '@/lib/utils';

/** Flat ember bar in an ink frame (score bars, step progress). value 0–100. */
export function Progress({ className, value = 0, ...props }: React.ComponentProps<typeof ProgressPrimitive.Root>) {
  const v = Math.max(0, Math.min(100, value ?? 0));
  return (
    <ProgressPrimitive.Root
      value={v}
      className={cn('relative h-3 w-full overflow-hidden rounded-chip border-2 border-line bg-card', className)}
      {...props}
    >
      <ProgressPrimitive.Indicator
        className="h-full bg-ember transition-transform duration-300 ease-out motion-reduce:transition-none"
        style={{ transform: `translateX(-${100 - v}%)` }}
      />
    </ProgressPrimitive.Root>
  );
}
