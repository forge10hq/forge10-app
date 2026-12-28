import * as React from 'react';
import { cn } from '@/lib/utils';

export function Table({ className, ...props }: React.ComponentProps<'table'>) {
  return (
    <div tabIndex={0} role="region" aria-label="Table" className="w-full overflow-x-auto rounded-card border-2 border-line bg-card">
      <table className={cn('w-full border-collapse text-left text-[15px]', className)} {...props} />
    </div>
  );
}
export function TableHeader(props: React.ComponentProps<'thead'>) {
  return <thead className="border-b-2 border-line bg-paper-2" {...props} />;
}
export function TableBody(props: React.ComponentProps<'tbody'>) {
  return <tbody {...props} />;
}
export function TableRow({ className, ...props }: React.ComponentProps<'tr'>) {
  return <tr className={cn('border-b border-hairline last:border-b-0', className)} {...props} />;
}
export function TableHead({ className, ...props }: React.ComponentProps<'th'>) {
  return <th className={cn('px-4 py-3 font-mono text-[12px] font-bold uppercase tracking-[0.04em]', className)} {...props} />;
}
export function TableCell({ className, ...props }: React.ComponentProps<'td'>) {
  return <td className={cn('px-4 py-3 align-middle', className)} {...props} />;
}
