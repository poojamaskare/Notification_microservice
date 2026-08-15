'use client';

import { AlertTriangle, CheckCircle2, Clock, RefreshCw, Send, Timer, Users } from 'lucide-react';
import { ActivityFeed } from '@/components/dashboard/activity-feed';
import { EventFlow } from '@/components/dashboard/event-flow';
import { ServiceHealthCard } from '@/components/dashboard/service-health';
import { StatCard } from '@/components/dashboard/stat-card';
import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/ui/states';
import { useOverview, useSystemComponents } from '@/hooks/use-platform-data';
import { ApiRequestError } from '@/lib/api';
import { formatDuration } from '@/lib/utils';

export default function DashboardPage() {
  const overview = useOverview();
  const system = useSystemComponents();

  const metrics = overview.data?.notifications;
  const loading = overview.isLoading;

  if (overview.isError) {
    const error = overview.error as ApiRequestError;
    return (
      <ErrorState
        title="Unable to load the dashboard"
        message={error.message}
        requestId={error.requestId}
        onRetry={() => overview.refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Operational overview of user registration and asynchronous notification delivery.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => { overview.refetch(); system.refetch(); }} loading={overview.isFetching}>
          {!overview.isFetching && <RefreshCw className="h-3.5 w-3.5" aria-hidden />}
          Refresh
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label="Total users" value={overview.data?.users.total ?? 0} icon={Users} loading={loading} />
        <StatCard
          label="Notifications sent"
          value={metrics?.sent ?? 0}
          icon={CheckCircle2}
          tone="success"
          loading={loading}
        />
        <StatCard
          label="Notifications pending"
          value={(metrics?.pending ?? 0) + (metrics?.processing ?? 0)}
          icon={Clock}
          tone="processing"
          hint="Queued or currently being delivered."
          loading={loading}
        />
        <StatCard label="Notifications failed" value={metrics?.failed ?? 0} icon={AlertTriangle} tone="error" loading={loading} />
        <StatCard
          label="Messages processed"
          value={metrics?.messagesProcessed ?? 0}
          icon={Send}
          hint="Events that reached a terminal outcome and were acknowledged."
          loading={loading}
        />
        <StatCard
          label="Messages retried"
          value={metrics?.messagesRetried ?? 0}
          icon={RefreshCw}
          tone="warning"
          hint="Notifications that needed more than one delivery attempt."
          loading={loading}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <ActivityFeed items={overview.data?.activity ?? []} loading={loading} />
        </div>
        <div className="space-y-4">
          <ServiceHealthCard components={system.data ?? []} loading={system.isLoading} />
          <StatCard
            label="Average processing time"
            value={formatDuration(metrics?.averageProcessingMs ?? null)}
            icon={Timer}
            hint="Median wall-clock time from event creation to a SENT notification."
            loading={loading}
          />
        </div>
      </div>

      {metrics && <EventFlow userCount={overview.data?.users.total ?? 0} metrics={metrics} />}
    </div>
  );
}
