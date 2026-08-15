'use client';

import { Bell, LogOut, Menu, User as UserIcon } from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useAuth } from '@/hooks/use-auth';
import { useOverview } from '@/hooks/use-platform-data';
import { initials } from '@/lib/utils';

const ENVIRONMENT = process.env.NEXT_PUBLIC_ENVIRONMENT ?? 'development';

export function TopBar({ onOpenSidebar }: { onOpenSidebar: () => void }) {
  const { user, logout } = useAuth();
  const { data: overview } = useOverview();
  const [confirmingLogout, setConfirmingLogout] = React.useState(false);

  const inFlight = (overview?.notifications.pending ?? 0) + (overview?.notifications.processing ?? 0);
  const failed = overview?.notifications.failed ?? 0;

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={onOpenSidebar} aria-label="Open navigation">
        <Menu className="h-5 w-5" />
      </Button>

      <div className="flex min-w-0 items-center gap-2">
        <span className="truncate text-sm font-semibold">Platform Console</span>
        <Badge variant={ENVIRONMENT === 'production' ? 'error' : 'outline'} className="hidden sm:inline-flex">
          {ENVIRONMENT}
        </Badge>
      </div>

      <div className="ml-auto flex items-center gap-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" asChild aria-label="Notifications">
              <Link href="/notifications" className="relative">
                <Bell className="h-4 w-4" />
                {/* The dot is a hint; the exact counts live in the tooltip and
                    on the notifications page. */}
                {(inFlight > 0 || failed > 0) && (
                  <span
                    className={`absolute right-1.5 top-1.5 h-2 w-2 rounded-full ${
                      failed > 0 ? 'bg-status-error' : 'bg-status-processing animate-pulse-dot'
                    }`}
                  />
                )}
              </Link>
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {inFlight} in flight · {failed} failed
          </TooltipContent>
        </Tooltip>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="h-9 gap-2 px-2" aria-label="Account menu">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-secondary text-xs font-semibold">
                {user ? initials(user.name) : <UserIcon className="h-3.5 w-3.5" />}
              </span>
              <span className="hidden max-w-[10rem] truncate text-sm sm:inline">{user?.name ?? 'Account'}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="space-y-0.5">
              <p className="truncate text-sm">{user?.name}</p>
              <p className="truncate text-xs font-normal text-muted-foreground">{user?.email}</p>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled className="justify-between">
              Role <Badge variant="secondary">{user?.role ?? '—'}</Badge>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem destructive onSelect={() => setConfirmingLogout(true)}>
              <LogOut className="h-4 w-4" aria-hidden />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <Dialog open={confirmingLogout} onOpenChange={setConfirmingLogout}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Sign out?</DialogTitle>
            <DialogDescription>Your session token will be cleared from this browser.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmingLogout(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={logout}>
              <LogOut className="h-4 w-4" aria-hidden />
              Sign out
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </header>
  );
}
