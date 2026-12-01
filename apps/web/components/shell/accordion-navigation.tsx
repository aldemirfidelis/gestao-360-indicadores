'use client';

import { isProductModuleActive } from '@g360/shared';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/components/auth/auth-provider';
import { usePortalConfig } from '@/components/portal-admin/portal-config-provider';
import { isActivePath, visibleNavSections, type NavItem } from '@/components/shell/navigation';
import { PortalServicesMenu } from '@/components/shell/portal-services-menu';
import { api } from '@/lib/api';
import type { ConversationSummary } from '@/lib/communication/types';
import { cn } from '@/lib/utils';

const workGroups = [
  { title: 'Área de trabalho', routes: ['/meu-dia', '/tarefas', '/central-impactos'] },
  { title: 'Estratégia e resultados', routes: ['/visualization', '/org', '/strategy', '/okrs', '/indicators', '/deviations', '/reports'] },
  { title: 'Execução', routes: ['/actions', '/projects/cronograma', '/processes', '/documents', '/monthly-results', '/meetings', '/projects'] },
];

const navLabelClass = 'px-2 pb-1.5 text-[11px] font-medium text-[hsl(var(--shell-muted)/0.9)]';

export function AccordionNavigation({
  collapsed = false,
  onNavigate,
  mobile = false,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
  mobile?: boolean;
}) {
  const pathname = usePathname();
  const currentSearch = useSearchParams().toString();
  const { user } = useAuth();
  const { navHidden, sectionHidden, navLabel } = usePortalConfig();
  const sections = useMemo(() => (
    visibleNavSections(user)
      .filter((section) => !sectionHidden(section.heading))
      .map((section) => ({
        ...section,
        items: section.items
          .filter((item) => !navHidden(item.href))
          .map((item) => ({ ...item, label: navLabel(item.href) ?? item.label })),
      }))
      .filter((section) => section.items.length > 0)
  ), [user, navHidden, sectionHidden, navLabel]);
  const flatItems = new Map(sections.filter((section) => section.flat).map(({ items: [item] }) => [item.href, item]));
  const groups = workGroups.map(({ title, routes }) => ({ title, items: routes.flatMap((route) => flatItems.get(route) ?? []) }));
  const groupedRoutes = new Set(workGroups.flatMap(({ routes }) => routes));
  const otherSections = sections.filter((section) => !section.flat || !groupedRoutes.has(section.items[0].href));
  const currentHeading = sections.find((section) => section.items.some((item) => isActivePath(pathname, item.href, item.exact, currentSearch)))?.heading;
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!currentHeading) return;
    setExpanded((previous) => previous[currentHeading] === false ? { ...previous, [currentHeading]: true } : previous);
  }, [currentHeading]);

  const conversations = useQuery<ConversationSummary[]>({
    queryKey: ['conversations', user?.companyId],
    queryFn: () => api('/communication/conversations'),
    enabled: !!user && isProductModuleActive('communication'),
    refetchInterval: 30_000,
  });
  const unreadMessages = (conversations.data ?? []).reduce((sum, item) => sum + item.unread, 0);

  function renderItem(item: NavItem, nested = false) {
    const Icon = item.icon;
    const active = isActivePath(pathname, item.href, item.exact, currentSearch);
    const unread = item.href === '/comunicacao' ? unreadMessages : 0;
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={onNavigate}
        aria-current={active ? 'page' : undefined}
        aria-label={collapsed ? item.label : undefined}
        title={collapsed ? item.label : item.description}
        className={cn(
          'relative flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] leading-snug outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-300',
          mobile && 'min-h-11',
          collapsed && 'justify-center px-0',
          nested && 'text-xs',
          active
            ? 'bg-white/13 font-semibold text-[hsl(var(--shell-foreground))] ring-1 ring-inset ring-white/12'
            : 'font-medium text-[hsl(var(--shell-muted))] hover:bg-white/7 hover:text-[hsl(var(--shell-foreground))]',
        )}
      >
        <Icon aria-hidden="true" className={cn('size-4 shrink-0', active ? 'text-indigo-200' : 'opacity-80')} />
        {!collapsed && <span className="min-w-0 flex-1">{item.label}</span>}
        {unread > 0 && (
          <span className={cn('rounded-full bg-status-red text-white', collapsed ? 'absolute right-1 top-1 size-2' : 'px-1.5 py-0.5 text-[10px] tabular-nums')} aria-label={`${unread} mensagens não lidas`}>
            {!collapsed && (unread > 99 ? '99+' : unread)}
          </span>
        )}
      </Link>
    );
  }

  return (
    <nav aria-label="Navegação principal" className="flex min-h-0 flex-1 flex-col">
      <div className="workspace-nav-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3">
        <div className="space-y-4">
          {groups.map(({ title, items }, index) => items.length > 0 && (
            <div key={title}>
              {!collapsed && <div className={navLabelClass}>{title}</div>}
              <div className={cn('space-y-0.5', collapsed && index > 0 && 'border-t border-white/10 pt-2')}>{items.map((item) => renderItem(item))}</div>
            </div>
          ))}
          {otherSections.length > 0 && (
            <div className="space-y-0.5">
              {!collapsed && <div className={navLabelClass}>Outros módulos</div>}
              {otherSections.map((section) => {
                if (section.flat) return renderItem(section.items[0]);
                const Icon = section.icon;
                const active = section.heading === currentHeading;
                const open = collapsed || (expanded[section.heading] ?? active);
                return (
                  <div key={section.heading}>
                    {!collapsed && (
                      <button
                        type="button"
                        onClick={() => setExpanded((previous) => ({ ...previous, [section.heading]: !open }))}
                        aria-expanded={open}
                        className={cn(
                          'flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-medium leading-snug outline-none transition-colors hover:bg-white/7 hover:text-white focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-300',
                          mobile && 'min-h-11',
                          active && 'text-[hsl(var(--shell-foreground))]',
                        )}
                      >
                        <Icon aria-hidden="true" className="size-4 shrink-0 opacity-85" />
                        <span className="min-w-0 flex-1">{section.heading}</span>
                        <ChevronDown aria-hidden="true" className={cn('size-3.5 shrink-0 opacity-70 transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
                      </button>
                    )}
                    {open && (
                      <div className={cn('space-y-0.5', !collapsed && 'my-1 ml-4 border-l border-white/14 pl-2')}>
                        {section.items.map((item) => renderItem(item, true))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
      <PortalServicesMenu collapsed={collapsed} mobile={mobile} onNavigate={onNavigate} />
    </nav>
  );
}
