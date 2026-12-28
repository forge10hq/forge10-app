import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 whitespace-nowrap rounded-chip border-2 border-line px-2 py-[3px] font-mono text-[12px] font-bold uppercase leading-none tracking-[0.04em]',
  {
    variants: {
      tone: {
        neutral: 'bg-card',
        ink: 'bg-ink text-paper',
        ember: 'bg-ember text-coal',
        ok: 'bg-ok',
        warn: 'bg-warn',
        bad: 'bg-bad',
        muted: 'border-hairline bg-paper-2 text-muted',
      },
    },
    defaultVariants: { tone: 'neutral' },
  },
);

export function Badge({ className, tone, ...props }: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
