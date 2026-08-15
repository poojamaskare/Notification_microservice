import { ArrowDown, Bell, Database, Radio, Send, UserPlus } from 'lucide-react';
import type { NotificationMetrics } from '@platform/contracts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

/**
 * Visualises the actual path a registration takes through the system, annotated
 * with live counters so the asynchronous hop through JetStream is visible rather
 * than merely asserted.
 */
export function EventFlow({ userCount, metrics }: { userCount: number; metrics: NotificationMetrics }) {
  const steps = [
    { icon: UserPlus, title: 'User created', detail: `${userCount} total`, note: 'POST /api/users → User Service → user_db' },
    { icon: Radio, title: 'Event published', detail: 'user.created', note: 'Published to the EVENTS stream with a unique eventId' },
    {
      icon: Database,
      title: 'NATS JetStream',
      detail: `${metrics.messagesProcessed} processed`,
      note: 'File-backed stream; events persist while consumers are offline',
    },
    {
      icon: Bell,
      title: 'Notification processing',
      detail: `${metrics.pending + metrics.processing} in flight`,
      note: 'Durable consumer, explicit ack, bounded retries',
    },
    {
      icon: Send,
      title: 'Notification sent',
      detail: `${metrics.sent} sent · ${metrics.failed} failed`,
      note: 'Message acknowledged only after a terminal outcome',
    },
  ];

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>Event processing pipeline</CardTitle>
        <CardDescription>User creation returns immediately; delivery happens asynchronously.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-0">
        {steps.map(({ icon: Icon, title, detail, note }, index) => (
          <div key={title}>
            <div className="flex items-start gap-3 rounded-md p-2 transition-colors hover:bg-muted/50">
              <div className="mt-0.5 rounded-md border bg-card p-1.5">
                <Icon className="h-3.5 w-3.5" aria-hidden />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <p className="text-sm font-medium">{title}</p>
                  <p className="text-xs text-muted-foreground tabular">{detail}</p>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>
              </div>
            </div>
            {index < steps.length - 1 && (
              <div className="flex justify-start pl-[1.4rem]">
                <ArrowDown className="h-3.5 w-3.5 text-muted-foreground/60" aria-hidden />
              </div>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
