'use client';

import { Eye, Search, Users as UsersIcon } from 'lucide-react';
import * as React from 'react';
import type { UserDto } from '@platform/contracts';
import { UserStatusBadge } from '@/components/status-badge';
import { CreateUserDialog } from '@/components/users/create-user-dialog';
import { UserDetailDialog } from '@/components/users/user-detail-dialog';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Pagination } from '@/components/ui/pagination';
import { TableSkeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useUsers } from '@/hooks/use-platform-data';
import { ApiRequestError } from '@/lib/api';
import { formatDateTime } from '@/lib/utils';

const PAGE_SIZE = 20;

export default function UsersPage() {
  const [page, setPage] = React.useState(1);
  const [searchInput, setSearchInput] = React.useState('');
  const [search, setSearch] = React.useState('');
  const [selected, setSelected] = React.useState<UserDto | null>(null);

  // Debounced so typing does not fire a request per keystroke.
  React.useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const query = useUsers({ page, limit: PAGE_SIZE, search: search || undefined });
  const users = query.data?.data ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Users</h1>
          <p className="text-sm text-muted-foreground">
            Creating a user publishes <code className="font-mono text-xs">user.created</code> to NATS JetStream.
          </p>
        </div>
        <CreateUserDialog />
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b p-4">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search by name or email"
              className="pl-9"
              aria-label="Search users"
            />
          </div>
          {query.isFetching && !query.isLoading && <span className="text-xs text-muted-foreground">Updating…</span>}
        </div>

        {query.isLoading ? (
          <TableSkeleton rows={6} columns={6} />
        ) : query.isError ? (
          <ErrorState
            title="Unable to load users"
            message={(query.error as ApiRequestError).message}
            requestId={(query.error as ApiRequestError).requestId}
            onRetry={() => query.refetch()}
          />
        ) : users.length === 0 ? (
          <EmptyState
            icon={UsersIcon}
            title={search ? 'No users match your search' : 'No users yet'}
            description={
              search
                ? 'Try a different name or email.'
                : 'Create the first user to see the full event-driven notification flow.'
            }
            action={search ? <Button variant="outline" size="sm" onClick={() => setSearchInput('')}>Clear search</Button> : undefined}
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>ID</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Created At</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell className="font-mono text-xs text-muted-foreground">{user.id.slice(0, 8)}…</TableCell>
                    <TableCell className="font-medium">{user.name}</TableCell>
                    <TableCell className="text-muted-foreground">{user.email}</TableCell>
                    <TableCell>
                      <UserStatusBadge status={user.status} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(user.createdAt)}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="sm" onClick={() => setSelected(user)}>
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

      <UserDetailDialog user={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
