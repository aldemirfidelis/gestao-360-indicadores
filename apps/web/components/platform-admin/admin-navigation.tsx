'use client';

import { Menu } from 'lucide-react';
import { BrandLogo } from '@/components/brand/brand-logo';
import { InstallAppButton } from '@/components/pwa/pwa-manager';
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { useAdmin } from './admin-context';
import { initials } from './admin-format';
import { SECTION_GROUPS, sectionByKey, type SectionItem, type SectionKey } from './admin-sections';

function badgeFor(key: SectionKey, inbox: { unreadContacts: number; openTickets: number } | null) {
  if (key !== 'inbox' || !inbox) return 0;
  return inbox.unreadContacts + inbox.openTickets;
}

/** Lista agrupada de seções (barra lateral e menu do celular). */
export function AdminNavList({ sections, dark = false, onSelect }: { sections: SectionItem[]; dark?: boolean; onSelect?: () => void }) {
  const { section: current, navigate, inbox } = useAdmin();
  return (
    <>
      {SECTION_GROUPS.map((group) => {
        const items = sections.filter((section) => section.group === group);
        if (items.length === 0) return null;
        return (
          <div key={group} className="pt-4 first:pt-2">
            <p className={cn('px-2.5 pb-1.5 text-[11px] font-medium uppercase tracking-[0.08em]', dark ? 'text-indigo-200/70' : 'text-muted-foreground')}>{group}</p>
            <ul className="space-y-0.5">
              {items.map((item) => {
                const Icon = item.icon;
                const active = current === item.key;
                const badge = badgeFor(item.key, inbox);
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => {
                        navigate(item.key);
                        onSelect?.();
                      }}
                      className={cn(
                        'group/nav relative flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset',
                        dark
                          ? active
                            ? 'bg-white/[0.14] font-medium text-white focus-visible:ring-white/60'
                            : 'text-slate-200/90 hover:bg-white/[0.08] hover:text-white focus-visible:ring-white/60'
                          : active
                            ? 'bg-primary/10 font-semibold text-primary focus-visible:ring-ring'
                            : 'text-foreground hover:bg-muted focus-visible:ring-ring',
                      )}
                    >
                      {active && <span aria-hidden="true" className={cn('absolute inset-y-2 left-0 w-0.5 rounded-full', dark ? 'bg-indigo-300' : 'bg-primary')} />}
                      <Icon aria-hidden="true" className={cn('size-4 shrink-0', dark && !active && 'text-slate-300/80')} />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {badge > 0 && (
                        <span className={cn('min-w-5 rounded-full px-1.5 text-center text-[11px] font-semibold leading-5', dark ? 'bg-amber-300 text-slate-950' : 'bg-primary text-primary-foreground')}>
                          {badge > 99 ? '99+' : badge}
                          <span className="sr-only"> pendentes</span>
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </>
  );
}

export function AdminSidebar({ sections, version }: { sections: SectionItem[]; version: string }) {
  const { me, navigate, section } = useAdmin();
  return (
    <aside className="workspace-sidebar hidden w-[264px] shrink-0 flex-col border-r border-white/10 text-white lg:flex">
      <div className="flex min-h-16 items-center gap-2.5 border-b border-white/10 px-4">
        <BrandLogo variant="icon" size="sm" theme="dark" />
        <div className="min-w-0">
          <div className="text-sm font-semibold leading-tight">Gestão 360</div>
          <p className="text-xs text-white/70">Administração global</p>
        </div>
      </div>
      <nav aria-label="Seções do Admin Global" className="workspace-nav-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        <AdminNavList sections={sections} dark />
      </nav>
      <div className="space-y-2 border-t border-white/10 p-3">
        <InstallAppButton admin className="h-9 w-full justify-start border-white/15 bg-transparent text-xs text-white hover:bg-white/10 hover:text-white" />
        <button
          type="button"
          onClick={() => navigate('account')}
          aria-current={section === 'account' ? 'page' : undefined}
          className={cn('flex w-full items-center gap-2.5 rounded-xl p-2 text-left outline-none transition-colors hover:bg-white/[0.08] focus-visible:ring-2 focus-visible:ring-white/60', section === 'account' && 'bg-white/[0.14]')}
        >
          <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-white/15 text-xs font-semibold">{initials(me.name)}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium">{me.name}</span>
            <span className="block truncate text-[11px] text-white/60">{me.roles.map((role) => role.name).join(', ') || me.email}</span>
          </span>
        </button>
        <p className="px-2 text-[10px] text-white/45">Versão {version}</p>
      </div>
    </aside>
  );
}

const MOBILE_SHORTCUTS: SectionKey[] = ['dashboard', 'companies', 'users', 'inbox'];

/** Atalhos fixos no rodapé do celular + menu completo em folha inferior. */
export function AdminMobileNav({ sections, open, onOpenChange }: { sections: SectionItem[]; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { section: current, navigate, inbox, me } = useAdmin();
  const allowed = new Set(sections.map((section) => section.key));
  const shortcuts = MOBILE_SHORTCUTS.filter((key) => allowed.has(key)).map(sectionByKey);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <nav
        aria-label="Atalhos do Admin Global"
        className="grid shrink-0 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
        style={{ gridTemplateColumns: `repeat(${shortcuts.length + 1}, minmax(0, 1fr))` }}
      >
        {shortcuts.map((item) => {
          const Icon = item.icon;
          const active = current === item.key;
          const badge = badgeFor(item.key, inbox);
          return (
            <button
              key={item.key}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => navigate(item.key)}
              className={cn('relative flex min-h-[3.75rem] flex-col items-center justify-center gap-0.5 text-[11px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', active ? 'text-primary' : 'text-muted-foreground')}
            >
              <span className={cn('relative grid h-7 w-11 place-items-center rounded-full', active && 'bg-primary/10')}>
                <Icon aria-hidden="true" className="size-[18px]" />
                {badge > 0 && <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-status-red px-1 text-center text-[9px] font-bold leading-4 text-white">{badge > 9 ? '9+' : badge}</span>}
              </span>
              {item.short ?? item.label}
              {badge > 0 && <span className="sr-only">, {badge} pendentes</span>}
            </button>
          );
        })}
        <SheetTrigger asChild>
          <button type="button" aria-label="Abrir menu do Admin Global" className="flex min-h-[3.75rem] flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
            <span className="grid h-7 w-11 place-items-center"><Menu aria-hidden="true" className="size-5" /></span>
            Menu
          </button>
        </SheetTrigger>
      </nav>
      <SheetContent side="bottom" aria-describedby={undefined} className="max-h-[calc(100dvh-1.5rem-env(safe-area-inset-top))] rounded-t-2xl lg:hidden">
        <SheetHeader className="pr-14">
          <SheetTitle>Navegação do Admin Global</SheetTitle>
          <p className="truncate text-xs text-muted-foreground">{me.name} · {me.email}</p>
        </SheetHeader>
        <SheetBody className="min-h-0 px-3 py-1">
          <nav aria-label="Seções do Admin Global">
            <AdminNavList sections={sections} onSelect={() => onOpenChange(false)} />
          </nav>
        </SheetBody>
        <SheetFooter className="shrink-0 flex-row flex-wrap justify-start gap-2 px-3">
          <InstallAppButton admin />
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
