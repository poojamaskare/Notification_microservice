'use client';

import { Database, Radio, Server } from 'lucide-react';
import Link from 'next/link';
import type { ComponentHealth } from '@platform/contracts';
import { StatusDot } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDuration } from '@/lib/utils';

const KIND_ICON = { service: Server, database: Database, broker: Radio } as const;

export function ServiceHealthCard({ components, loading }: { components: ComponentHealth[]; loading?: boolean }) {
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between space-y-0 pb-3">
        <div className="space-y-1">
          <CardTitle>Service health</CardTitle>
          <CardDescription>Live status of every component.</CardDescription>
        </div>
        <Button variant="ghost" size="sm" asChild>
          <Link href="/system">Details</Link>
        </Button>
      </CardHeader>
      <CardContent className="space-y-1">
        {loading
          ? Array.from({ length: 6 }).map((_, index) => <Skeleton key={index} className="h-8 w-full" />)
          : components.map((component) => {
              const Icon = KIND_ICON[component.kind];
              return (
                <div key={component.name} className="flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-muted/50">
                  <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-sm">{component.name}</span>
                  <span className="text-xs text-muted-foreground tabular">{formatDuration(component.latencyMs)}</span>
                  <span className="flex w-24 items-center justify-end gap-1.5">
                    <StatusDot status={component.status} />
                    <span className="text-xs font-medium">{component.status}</span>
                  </span>
                </div>
              );
            })}
      </CardContent>
    </Card>
  );
}
