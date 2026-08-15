'use client';

import { BellOff, Eye, Search } from 'lucide-react';
import * as React from 'react';
import type { NotificationStatus } from '@platform/contracts';
import { NotificationStatusBadge } from '@/components/status-badge';
import { NotificationDetailDialog } from '@/components/notifications/notification-detail-dialog';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Pagination } from '@/components/ui/pagination';
import { TableSkeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useNotifications } from '@/hooks/use-platform-data';
import { ApiRequestError } from '@/lib/api';
import { formatDateTime } from '@/lib/utils';

const PAGE_SIZE = 20;
const FILTERS = ['ALL', 'PENDING', 'PROCESSING', 'SENT', 'FAILED'] as const;
type Filter = (typeof FILTERS)[number];

export default function NotificationsPage() {
  const [filter, setFilter] = React.useState<Filter>('ALL');
  const [page, setPage] = React.useState(1);
  const [searchInput, setSearchInput] = React.useState('');
  const [search, setSearch] = React.useState('');
  const [selectedId, setSelectedId] = React.useState<string | null>(null);

  React.useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const query = useNotifications({
    page,
    limit: PAGE_SIZE,
    status: filter === 'ALL' ? undefined : (filter as NotificationStatus),
    search: search || undefined,
  });
  const notifications = query.data?.data ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Notifications</h1>
        <p className="text-sm text-muted-foreground">
          Delivery state for every <code className="font-mono text-xs">user.created</code> event consumed from JetStream.
          This view refreshes automatically.
        </p>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b p-4">
          <Tabs
            value={filter}
            onValueChange={(value) => {
              setFilter(value as Filter);
              setPage(1);
            }}
          >
            <TabsList>
              {FILTERS.map((value) => (
                <TabsTrigger key={value} value={value}>
                  {value === 'ALL' ? 'All' : value.charAt(0) + value.slice(1).toLowerCase()}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          <div className="relative w-full sm:ml-auto sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search by recipient or name"
              className="pl-9"
              aria-label="Search notifications"
            />
          </div>
        </div>

        {query.isLoading ? (
          <TableSkeleton rows={6} columns={7} />
        ) : query.isError ? (
          <ErrorState
            title="Unable to load notifications"
            message={(query.error as ApiRequestError).message}
            requestId={(query.error as ApiRequestError).requestId}
            onRetry={() => query.refetch()}
          />
        ) : notifications.length === 0 ? (
          <EmptyState
            icon={BellOff}
            title="No notifications found"
            description={
              filter === 'ALL' && !search
                ? 'Create a user — the resulting welcome notification will appear here within seconds.'
                : 'No notifications match the current filter.'
            }
            action={
              filter !== 'ALL' || search ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setFilter('ALL');
                    setSearchInput('');
                  }}
                >
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Notification ID</TableHead>
                  <TableHead>User</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Attempts</TableHead>
                  <TableHead>Last Error</TableHead>
                  <TableHead>Created At</TableHead>
                  <TableHead>Updated At</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {notifications.map((notification) => (
                  <TableRow key={notification.id}>
                    <TableCell className="font-mono text-xs text-muted-foreground">{notification.id.slice(0, 8)}…</TableCell>
                    <TableCell className="max-w-[14rem] truncate font-medium">{notification.recipient}</TableCell>
                    <TableCell>{notification.type}</TableCell>
                    <TableCell>
                      <NotificationStatusBadge status={notification.status} />
                    </TableCell>
                    <TableCell className="tabular">{notification.attemptCount}</TableCell>
                    <TableCell className="max-w-[16rem]">
                      {notification.lastError ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="block truncate text-xs text-status-error">{notification.lastError}</span>
                          </TooltipTrigger>
                          <TooltipContent>{notification.lastError}</TooltipContent>
                        </Tooltip>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {formatDateTime(notification.createdAt)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {formatDateTime(notification.updatedAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="sm" onClick={() => setSelectedId(notification.id)}>
                        <Eye className="h-3.5 w-3.5" aria-hidden />
                        View
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            {query.data?.pagination && (
              <Pagination pagination={query.data.pagination} onPageChange={setPage} disabled={query.isFetching} />
            )}
          </>
        )}
      </Card>

      <NotificationDetailDialog id={selectedId} onClose={() => setSelectedId(null)} />
    </div>
  );
}
