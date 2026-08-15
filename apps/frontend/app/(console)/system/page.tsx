'use client';

import { Database, RefreshCw, Radio, Server } from 'lucide-react';
import { ComponentStatusBadge, StatusDot } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/states';
import { useSystemComponents, POLL_INTERVAL } from '@/hooks/use-platform-data';
import { ApiRequestError } from '@/lib/api';
import { formatDuration, relativeTime } from '@/lib/utils';

const KIND_ICON = { service: Server, database: Database, broker: Radio } as const;

export default function SystemStatusPage() {
  const query = useSystemComponents();

  if (query.isError) {
    const error = query.error as ApiRequestError;
    return (
      <ErrorState
        title="Unable to load system status"
        message={error.message}
        requestId={error.requestId}
        onRetry={() => query.refetch()}
      />
    );
  }

  const components = query.data ?? [];
  const degraded = components.filter((component) => component.status !== 'ONLINE');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">System status</h1>
          <p className="text-sm text-muted-foreground">
            Every component is probed through the service that owns it — polled every{' '}
            {POLL_INTERVAL.system / 1000}s.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => query.refetch()} loading={query.isFetching}>
          {!query.isFetching && <RefreshCw className="h-3.5 w-3.5" aria-hidden />}
          Refresh
        </Button>
      </div>

      {!query.isLoading && (
        <Card className={degraded.length ? 'border-status-warning/40 bg-status-warning/5' : 'border-status-success/40 bg-status-success/5'}>
          <CardContent className="flex items-center gap-3 p-4">
            <StatusDot status={degraded.length ? 'DEGRADED' : 'ONLINE'} />
            <p className="text-sm font-medium">
              {degraded.length === 0
                ? 'All systems operational'
                : `${degraded.length} component${degraded.length === 1 ? '' : 's'} need attention: ${degraded
                    .map((component) => component.name)
                    .join(', ')}`}
            </p>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {query.isLoading
          ? Array.from({ length: 7 }).map((_, index) => <Skeleton key={index} className="h-40 w-full" />)
          : components.map((component) => {
              const Icon = KIND_ICON[component.kind];
              return (
                <Card key={component.name}>
                  <CardHeader className="flex-row items-start justify-between space-y-0 pb-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                      <div className="min-w-0">
                        <CardTitle className="truncate">{component.name}</CardTitle>
                        <CardDescription className="capitalize">{component.kind}</CardDescription>
                      </div>
                    </div>
                    <ComponentStatusBadge status={component.status} />
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    <Row label="Latency" value={formatDuration(component.latencyMs)} />
                    <Row label="Last checked" value={relativeTime(component.lastCheckedAt)} />
                    {Object.entries(component.details ?? {}).map(([key, value]) => (
                      <Row
                        key={key}
                        label={key.replace(/([A-Z])/g, ' $1').replace(/^./, (char) => char.toUpperCase())}
                        value={value === null || value === '' ? '—' : String(value)}
                      />
                    ))}
                    {component.error && (
                      <p className="rounded-md bg-destructive/10 p-2 text-xs text-destructive">{component.error}</p>
                    )}
                  </CardContent>
                </Card>
              );
            })}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle>Communication topology</CardTitle>
          <CardDescription>How each hop is made, and why.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <Row label="Frontend → API Gateway" value="REST over HTTP (JWT)" />
          <Row label="API Gateway → User Service" value="REST (internal key)" />
          <Row label="API Gateway → Notification Service" value="REST (internal key)" />
          <Row
            label="User Service → Notification Service"
            value="NATS JetStream — asynchronous, never REST or WebSocket"
          />
        </CardContent>
      </Card>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
      <span className="truncate text-right text-xs font-medium tabular">{value}</span>
    </div>
  );
}
