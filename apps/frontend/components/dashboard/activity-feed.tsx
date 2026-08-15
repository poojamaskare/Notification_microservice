import { CheckCircle2, History, RefreshCw, UserPlus, XCircle } from 'lucide-react';
import type { ActivityItem } from '@platform/contracts';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/states';
import { relativeTime } from '@/lib/utils';

const ACTIVITY_STYLE = {
  USER_CREATED: { icon: UserPlus, variant: 'processing' as const, label: 'USER_CREATED' },
  NOTIFICATION_SENT: { icon: CheckCircle2, variant: 'success' as const, label: 'NOTIFICATION_SENT' },
  NOTIFICATION_RETRY: { icon: RefreshCw, variant: 'warning' as const, label: 'NOTIFICATION_RETRY' },
  NOTIFICATION_FAILED: { icon: XCircle, variant: 'error' as const, label: 'NOTIFICATION_FAILED' },
};

export function ActivityFeed({ items, loading }: { items: ActivityItem[]; loading?: boolean }) {
  return (
    <Card className="flex flex-col">
      <CardHeader className="pb-3">
        <CardTitle>Recent activity</CardTitle>
        <CardDescription>Domain events and notification outcomes across both services.</CardDescription>
      </CardHeader>
      <CardContent className="flex-1 p-0">
        {loading ? (
          <div className="space-y-3 p-6 pt-0">
            {Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="space-y-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-56" />
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={History}
            title="No activity yet"
            description="Create a user to see the event flow through NATS JetStream."
          />
        ) : (
          <ul className="divide-y">
            {items.map((item) => {
              const style = ACTIVITY_STYLE[item.type];
              const Icon = style.icon;
              return (
                <li key={item.id} className="flex items-start gap-3 px-6 py-3">
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <Badge variant={style.variant} className="font-mono text-[10px]">
                      {style.label}
                    </Badge>
                    <p className="mt-1 truncate text-sm">{item.message}</p>
                  </div>
                  <time className="shrink-0 text-xs text-muted-foreground" dateTime={item.occurredAt}>
                    {relativeTime(item.occurredAt)}
                  </time>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
