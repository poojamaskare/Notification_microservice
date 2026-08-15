'use client';

import { Activity, Bell, Boxes, LayoutDashboard, Users } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

const NAV_ITEMS = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/users', label: 'Users', icon: Users },
  { href: '/notifications', label: 'Notifications', icon: Bell },
  { href: '/system', label: 'System Status', icon: Activity },
] as const;

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();

  return (
    <div className="flex h-full flex-col gap-1">
      <div className="flex items-center gap-2.5 px-3 py-4">
        <div className="rounded-lg border bg-card p-1.5">
          <Boxes className="h-4 w-4" aria-hidden />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold leading-tight">Platform Console</p>
          <p className="truncate text-xs text-muted-foreground">Event-driven operations</p>
        </div>
      </div>

      <nav className="flex-1 space-y-1 px-2" aria-label="Primary">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              onClick={onNavigate}
              // aria-current is what a screen reader announces; the styling is
              // just the visual counterpart.
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                active ? 'bg-secondary text-secondary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden />
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="border-t px-4 py-3">
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          User Service → <span className="font-medium text-foreground">NATS JetStream</span> → Notification Service
        </p>
      </div>
    </div>
  );
}
