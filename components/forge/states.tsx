import * as React from 'react';
import { AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';
import { Card } from './bits';

/** Empty state: dashed stone border like the website's placeholders, a clear next step. */
export function EmptyState({
  title,
  body,
  action,
  className,
  as: Heading = 'h2',
}: {
  title: string;
  body?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  /** h1 when the empty state is the whole page (not found) */
  as?: 'h1' | 'h2';
}) {
  return (
    <div className={cn('flex flex-col items-start gap-3 rounded-card border-2 border-dashed border-stone bg-card/60 p-6 sm:p-8', className)}>
      <Heading className="m-0 font-display text-[22px] font-extrabold tracking-[-0.02em]">{title}</Heading>
      {body && <div className="max-w-[56ch] text-[15px] leading-[1.55] text-body">{body}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** Friendly error, never raw error text. `detail` is for a short, human explanation only. */
export function ErrorState({
  title = 'Something went wrong',
  body = 'Please try again. If it keeps happening, tell the Forge10 team.',
  onRetry,
  className,
}: {
  title?: string;
  body?: React.ReactNode;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <Card shadow={4} role="alert" className={cn('flex flex-col items-start gap-3 bg-bad/40 p-6', className)}>
      <div className="flex items-center gap-2">
        <AlertTriangle className="size-5" aria-hidden="true" />
        <h2 className="m-0 font-display text-[20px] font-extrabold tracking-[-0.02em]">{title}</h2>
      </div>
      <div className="text-[15px] leading-[1.5] text-body">{body}</div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="nb mt-1 min-h-10 rounded-btn border-2 border-line bg-card px-4 text-[14px] font-bold [--sh:3px]"
        >
          Try again
        </button>
      )}
    </Card>
  );
}

/** Generic page skeleton: title + a few cards. */
export function PageSkeleton({ cards = 3 }: { cards?: number }) {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading</span>
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-10 w-2/3 max-w-[420px]" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: cards }).map((_, i) => (
          <div key={i} className="flex flex-col gap-3 rounded-card border-2 border-hairline bg-card p-5">
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-4/5" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** "Forging…" inline loading label with the website's dots. */
export function Forging({ label = 'Forging' }: { label?: string }) {
  return (
    <span className="font-mono text-[13px] font-bold uppercase tracking-[0.04em]" role="status">
      {label}
      <span className="dots" aria-hidden="true">
        <span>.</span>
        <span>.</span>
        <span>.</span>
      </span>
    </span>
  );
}
