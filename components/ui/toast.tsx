'use client';
import { Toaster as Sonner, toast } from 'sonner';

/** Restyled toast (shadcn uses sonner): card, ink border, hard shadow, square-ish corners. */
export function Toaster() {
  return (
    <Sonner
      position="bottom-right"
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            'flex w-[min(360px,calc(100vw-32px))] items-start gap-3 rounded-card border-2 border-line bg-card p-4 font-sans text-[15px] text-ink shadow-hard-4',
          title: 'font-bold',
          description: 'text-[14px] text-body',
          error: 'bg-bad',
          success: 'bg-card',
        },
      }}
    />
  );
}

export { toast };
