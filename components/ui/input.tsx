import * as React from 'react';
import { cn } from '@/lib/utils';

export const fieldBase =
  'w-full rounded-btn border-2 border-line bg-card px-3 text-[16px] text-ink placeholder:text-muted/80 outline-none transition-shadow focus-visible:shadow-hard-3 focus-visible:outline-none disabled:opacity-60 aria-[invalid=true]:border-ember-ink aria-[invalid=true]:bg-bad/30';

export function Input({ className, type = 'text', ...props }: React.ComponentProps<'input'>) {
  return <input type={type} className={cn(fieldBase, 'min-h-11 py-2', className)} {...props} />;
}
