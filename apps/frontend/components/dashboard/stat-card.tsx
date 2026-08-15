import type { LucideIcon } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

type Tone = 'default' | 'success' | 'warning' | 'error' | 'processing';

const TONE_CLASS: Record<Tone, string> = {
  default: 'text-foreground',
  success: 'text-status-success',
  warning: 'text-status-warning',
  error: 'text-status-error',
  processing: 'text-status-processing',
};

export function StatCard({
  label,
  value,
  icon: Icon,
  tone = 'default',
  hint,
  loading,
}: {
  label: string;
  value: string | number;
  icon: LucideIcon;
  tone?: Tone;
  hint?: string;
  loading?: boolean;
}) {
  const content = (
    <Card>
      <CardContent className="flex items-start justify-between gap-3 p-4">
        <div className="min-w-0 space-y-1">
          <p className="truncate text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
          {loading ? (
            <Skeleton className="h-8 w-16" />
          ) : (
            <p className={cn('text-2xl font-semibold tabular', TONE_CLASS[tone])}>{value}</p>
          )}
        </div>
        <div className={cn('rounded-md bg-muted p-2', TONE_CLASS[tone])}>
          <Icon className="h-4 w-4" aria-hidden />
        </div>
      </CardContent>
    </Card>
  );

  if (!hint) return content;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div>{content}</div>
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}
