'use client';

import { BellOff } from 'lucide-react';
import type { UserDto } from '@platform/contracts';
import { NotificationStatusBadge, UserStatusBadge } from '@/components/status-badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/states';
import { useUserNotifications } from '@/hooks/use-platform-data';
import { formatDateTime } from '@/lib/utils';

/** Read-only detail view, including the notifications this user triggered. */
export function UserDetailDialog({ user, onClose }: { user: UserDto | null; onClose: () => void }) {
  const notifications = useUserNotifications(user?.id ?? '', !!user);

  return (
    <Dialog open={!!user} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        {user && (
          <>
            <DialogHeader>
              <DialogTitle>{user.name}</DialogTitle>
              <DialogDescription>{user.email}</DialogDescription>
            </DialogHeader>

            <dl className="grid grid-cols-2 gap-4 rounded-lg border p-4 text-sm sm:grid-cols-3">
              <Field label="User ID" value={<span className="font-mono text-xs break-all">{user.id}</span>} />
              <Field label="Role" value={user.role} />
              <Field label="Status" value={<UserStatusBadge status={user.status} />} />
              <Field label="Created" value={formatDateTime(user.createdAt)} />
              <Field label="Updated" value={formatDateTime(user.updatedAt)} />
            </dl>

            <div className="space-y-2">
              <h3 className="text-sm font-medium">Notifications</h3>
              {notifications.isLoading ? (
                <div className="space-y-2">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : (notifications.data?.length ?? 0) === 0 ? (
                <EmptyState
                  icon={BellOff}
                  title="No notifications yet"
                  description="The welcome notification may still be moving through JetStream — this view refreshes automatically."
                />
              ) : (
                <ul className="divide-y rounded-lg border">
                  {notifications.data?.map((notification) => (
                    <li key={notification.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                      <span className="text-sm font-medium">{notification.type}</span>
                      <NotificationStatusBadge status={notification.status} />
                      <span className="text-xs text-muted-foreground tabular">
                        {notification.attemptCount} attempt{notification.attemptCount === 1 ? '' : 's'}
                      </span>
                      <span className="ml-auto text-xs text-muted-foreground">
                        {formatDateTime(notification.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="text-sm">{value}</dd>
    </div>
  );
}
