import * as React from 'react';
import { cn } from '@/lib/utils';
import { fieldBase } from './input';

export function Textarea({ className, rows = 4, ...props }: React.ComponentProps<'textarea'>) {
  return <textarea rows={rows} className={cn(fieldBase, 'min-h-24 resize-y py-2 leading-[1.5]', className)} {...props} />;
}
