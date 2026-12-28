import * as React from 'react';
import { Slot } from 'radix-ui';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

/**
 * Restyled shadcn Button. Uses the website's `.nb` press: lifts on hover, sinks into its shadow on press.
 * primary = ink fill + paper text + ember hard shadow; secondary = card fill + ink border; ember = website CTA.
 */
const buttonVariants = cva(
  'nb inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-btn border-2 border-line font-bold no-underline disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-ink text-paper [--sh:4px] [--shc:#f97316]',
        secondary: 'bg-card text-ink [--sh:3px]',
        ember: 'bg-ember text-coal [--sh:4px]',
        ghost: 'border-transparent bg-transparent text-ink [--sh:0px] hover:border-ink',
        danger: 'bg-bad text-ink [--sh:3px]',
      },
      size: {
        sm: 'min-h-9 px-3 text-[14px]',
        md: 'min-h-11 px-5 text-[16px]',
        lg: 'min-h-[52px] px-6 text-[17px]',
        icon: 'size-11 p-0',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

export type ButtonProps = React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean };

export function Button({ className, variant, size, asChild = false, type, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : 'button';
  return (
    <Comp
      className={cn(buttonVariants({ variant, size }), className)}
      {...(!asChild ? { type: type ?? 'button' } : {})}
      {...props}
    />
  );
}

export { buttonVariants };
