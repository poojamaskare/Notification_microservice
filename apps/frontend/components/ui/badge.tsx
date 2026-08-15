import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground',
        secondary: 'border-transparent bg-secondary text-secondary-foreground',
        outline: 'text-foreground',
        // Status tints: a tinted background plus a saturated foreground keeps
        // contrast above 4.5:1 in both themes.
        success: 'border-status-success/25 bg-status-success/10 text-status-success',
        warning: 'border-status-warning/25 bg-status-warning/10 text-status-warning',
        error: 'border-status-error/25 bg-status-error/10 text-status-error',
        processing: 'border-status-processing/25 bg-status-processing/10 text-status-processing',
        pending: 'border-status-pending/25 bg-status-pending/10 text-status-pending',
        offline: 'border-status-offline/25 bg-status-offline/10 text-status-offline',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { badgeVariants };
