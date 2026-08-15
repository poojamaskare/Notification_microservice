import { AlertTriangle, CheckCircle2, Clock, Loader2, PlugZap, XCircle } from 'lucide-react';
import type { ComponentStatus, NotificationStatus, UserStatus } from '@platform/contracts';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

type Variant = NonNullable<BadgeProps['variant']>;

/**
 * One mapping from status → colour + icon, used by every table, card and
 * status row. Colour is never the only signal: each badge also carries an icon
 * and a text label, which is what makes the states readable for colour-blind
 * users and in a screenshot.
 */
const NOTIFICATION_STATUS: Record<NotificationStatus, { variant: Variant; icon: typeof CheckCircle2; label: string }> = {
  SENT: { variant: 'success', icon: CheckCircle2, label: 'Sent' },
  PENDING: { variant: 'pending', icon: Clock, label: 'Pending' },
  PROCESSING: { variant: 'processing', icon: Loader2, label: 'Processing' },
  FAILED: { variant: 'error', icon: XCircle, label: 'Failed' },
};

export function NotificationStatusBadge({ status, className }: { status: NotificationStatus; className?: string }) {
  const { variant, icon: Icon, label } = NOTIFICATION_STATUS[status];
  return (
    <Badge variant={variant} className={className}>
      <Icon className={cn('h-3 w-3', status === 'PROCESSING' && 'animate-spin')} aria-hidden />
      {label}
    </Badge>
  );
}

const COMPONENT_STATUS: Record<ComponentStatus, { variant: Variant; label: string }> = {
  ONLINE: { variant: 'success', label: 'Online' },
  DEGRADED: { variant: 'warning', label: 'Degraded' },
  OFFLINE: { variant: 'error', label: 'Offline' },
};

export function ComponentStatusBadge({ status, label }: { status: ComponentStatus; label?: string }) {
  const config = COMPONENT_STATUS[status];
  const Icon = status === 'ONLINE' ? CheckCircle2 : status === 'DEGRADED' ? AlertTriangle : PlugZap;
  return (
    <Badge variant={config.variant}>
      <Icon className="h-3 w-3" aria-hidden />
      {label ?? config.label}
    </Badge>
  );
}

/** Small coloured dot for dense status lists, always next to a text label. */
export function StatusDot({ status, className }: { status: ComponentStatus; className?: string }) {
  return (
    <span
      className={cn(
        'inline-block h-2 w-2 shrink-0 rounded-full',
        status === 'ONLINE' && 'bg-status-success animate-pulse-dot',
        status === 'DEGRADED' && 'bg-status-warning',
        status === 'OFFLINE' && 'bg-status-error',
        className,
      )}
      aria-hidden
    />
  );
}

export function UserStatusBadge({ status }: { status: UserStatus }) {
  return (
    <Badge variant={status === 'ACTIVE' ? 'success' : 'offline'}>
      {status === 'ACTIVE' ? <CheckCircle2 className="h-3 w-3" aria-hidden /> : <XCircle className="h-3 w-3" aria-hidden />}
      {status === 'ACTIVE' ? 'Active' : 'Inactive'}
    </Badge>
  );
}
