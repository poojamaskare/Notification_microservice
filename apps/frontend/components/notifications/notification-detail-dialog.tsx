'use client';

import { CheckCircle2, XCircle } from 'lucide-react';
import { NotificationStatusBadge } from '@/components/status-badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/states';
import { useNotification } from '@/hooks/use-platform-data';
import { ApiRequestError } from '@/lib/api';
import { formatDateTime, formatDuration } from '@/lib/utils';

/**
 * Shows the per-attempt history, which is what makes the reliability design
 * (bounded retries, backoff, terminal failure) observable rather than implied.
 */
export function NotificationDetailDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const query = useNotification(id);
  const notification = query.data;

  return (
    <Dialog open={!!id} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Notification details</DialogTitle>
          <DialogDescription>Delivery state and the full attempt history for this event.</DialogDescription>
        </DialogHeader>

        {query.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : query.isError ? (
          <ErrorState
            message={(query.error as ApiRequestError).message}
            requestId={(query.error as ApiRequestError).requestId}
            onRetry={() => query.refetch()}
          />
        ) : notification ? (
          <>
            <dl className="grid grid-cols-2 gap-4 rounded-lg border p-4 text-sm sm:grid-cols-3">
              <Field label="Notification ID" value={<Mono>{notification.id}</Mono>} />
              <Field label="Event ID" value={<Mono>{notification.eventId}</Mono>} />
              <Field label="User ID" value={<Mono>{notification.userId}</Mono>} />
              <Field label="Recipient" value={notification.recipient} />
              <Field label="Type" value={notification.type} />
              <Field label="Status" value={<NotificationStatusBadge status={notification.status} />} />
              <Field label="Attempts" value={<span className="tabular">{notification.attemptCount}</span>} />
              <Field label="Created" value={formatDateTime(notification.createdAt)} />
              <Field label="Updated" value={formatDateTime(notification.updatedAt)} />
            </dl>

            {notification.lastError && notification.status === 'FAILED' && (
              <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
                <span className="font-medium">Last error: </span>
                {notification.lastError}
              </p>
            )}

            <div className="space-y-2">
              <h3 className="text-sm font-medium">Processing history</h3>
              {(notification.attempts?.length ?? 0) === 0 ? (
                <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
                  No delivery attempt has been recorded yet — the event is still queued in JetStream.
                </p>
              ) : (
                <ol className="space-y-2">
                  {notification.attempts?.map((attempt) => {
                    const succeeded = attempt.status === 'SUCCESS';
                    const Icon = succeeded ? CheckCircle2 : XCircle;
                    return (
                      <li
                        key={attempt.attemptNumber}
                        className={`flex items-start gap-3 rounded-md border p-3 ${
                          succeeded ? 'border-status-success/30 bg-status-success/5' : 'border-status-error/30 bg-status-error/5'
                        }`}
                      >
                        <Icon
                          className={`mt-0.5 h-4 w-4 shrink-0 ${succeeded ? 'text-status-success' : 'text-status-error'}`}
                          aria-hidden
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <p className="text-sm font-medium">
                              Attempt #{attempt.attemptNumber} — {succeeded ? 'Success' : 'Failed'}
                            </p>
                            <span className="text-xs text-muted-foreground tabular">
                              {formatDateTime(attempt.createdAt)}
                              {attempt.durationMs !== null && ` · ${formatDuration(attempt.durationMs)}`}
                            </span>
                          </div>
                          <p className="mt-0.5 text-sm text-muted-foreground">
                            {succeeded ? 'Notification sent successfully' : (attempt.error ?? 'Unknown error')}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

const Mono = ({ children }: { children: React.ReactNode }) => (
  <span className="break-all font-mono text-xs">{children}</span>
);

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="text-sm">{value}</dd>
    </div>
  );
}
