import * as React from 'react';
import { cn } from '@/lib/utils';

export function Label({ className, ...props }: React.ComponentProps<'label'>) {
  return <label className={cn('block text-[15px] font-bold text-ink', className)} {...props} />;
}

/** Label + hint + control + error, wired for screen readers. Pass the control's id. */
export function Field({
  id,
  label,
  hint,
  error,
  optional,
  children,
  className,
}: {
  id: string;
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: string | null;
  optional?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <Label htmlFor={id}>
        {label}
        {optional && <span className="ml-2 font-mono text-[12px] font-medium uppercase tracking-[0.04em] text-muted">optional</span>}
      </Label>
      {hint && (
        <p id={`${id}-hint`} className="-mt-1 text-[14px] leading-[1.45] text-muted">
          {hint}
        </p>
      )}
      {children}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-[14px] font-semibold text-ember-ink">
          {error}
        </p>
      )}
    </div>
  );
}
