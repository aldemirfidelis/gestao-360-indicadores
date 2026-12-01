'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { isActivePath, visibleMobileItems } from '@/components/shell/navigation';
import { useAuth } from '@/components/auth/auth-provider';
import { cn } from '@/lib/utils';

import { usePortalConfig } from '@/components/portal-admin/portal-config-provider';

export function MobileNav() {
  const pathname = usePathname();
  const { user } = useAuth();
  const { navHidden } = usePortalConfig();
  const items = visibleMobileItems(user).filter((item) => !navHidden(item.href));

  return (
    <nav aria-label="Atalhos de navegação" className="fixed inset-x-0 bottom-0 z-40 border-t border-border/80 bg-card/95 pl-[max(0.25rem,env(safe-area-inset-left))] pr-[max(0.25rem,env(safe-area-inset-right))] pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_#10182808] backdrop-blur lg:hidden">
      <div className="grid h-[60px]" style={{ gridTemplateColumns: `repeat(${Math.max(items.length, 1)}, minmax(0, 1fr))` }}>
        {items.map((item) => {
          const Icon = item.icon;
          const active = isActivePath(pathname, item.href, item.exact);
          return (
            <Link
              key={`${item.href}-${item.label}`}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 text-[10px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                active ? 'font-semibold text-[hsl(var(--workspace-accent))]' : 'text-muted-foreground',
              )}
            >
              <span className={cn('grid h-7 w-10 place-items-center rounded-full', active && 'bg-[hsl(var(--workspace-accent-soft))]')}>
                <Icon aria-hidden="true" className="size-[17px]" strokeWidth={active ? 2.25 : 1.75} />
              </span>
              <span className="max-w-full truncate">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
