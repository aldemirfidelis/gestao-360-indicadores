'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Building2, CornerDownLeft, LogOut, Moon, Plus, Search, Sun, UserPlus } from 'lucide-react';
import { useTheme } from 'next-themes';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useAdmin } from './admin-context';
import { companyDisplayName, lifecycleLabel } from './admin-format';
import { matchesSection, normalizeSearch, type SectionItem } from './admin-sections';

interface CommandItem {
  id: string;
  group: 'Seções' | 'Empresas' | 'Ações';
  label: string;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
}

/** Busca rápida (Ctrl/⌘ + K): seções, empresas e ações frequentes. */
export function AdminCommandPalette({ open, onOpenChange, sections }: { open: boolean; onOpenChange: (open: boolean) => void; sections: SectionItem[] }) {
  const { navigate, companies, can, logout } = useAdmin();
  const { resolvedTheme, setTheme } = useTheme();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const items = useMemo<CommandItem[]>(() => {
    const close = (fn: () => void) => () => {
      onOpenChange(false);
      setQuery('');
      fn();
    };
    const term = normalizeSearch(query);
    const sectionItems: CommandItem[] = sections
      .filter((section) => matchesSection(section, query))
      .map((section) => ({ id: `section:${section.key}`, group: 'Seções', label: section.label, hint: section.group ?? undefined, icon: section.icon, run: close(() => navigate(section.key)) }));
    const companyItems: CommandItem[] = can('platform.companies.view') && term.length >= 2
      ? companies
          .filter((company) => normalizeSearch(`${company.name} ${company.tradeName ?? ''} ${company.cnpj ?? ''}`).includes(term))
          .slice(0, 6)
          .map((company) => ({
            id: `company:${company.id}`,
            group: 'Empresas',
            label: companyDisplayName(company),
            hint: [company.profile?.planCode, lifecycleLabel(company.profile?.lifecycleStatus ?? company.status)].filter(Boolean).join(' · '),
            icon: Building2,
            run: close(() => navigate('companies', { company: company.id })),
          }))
      : [];
    const actions: CommandItem[] = [
      ...(can('platform.companies.create') ? [{ id: 'action:new-company', group: 'Ações' as const, label: 'Cadastrar empresa', icon: Plus, run: close(() => navigate('companies', { new: '1' })) }] : []),
      ...(can('platform.internal_users.manage') ? [{ id: 'action:invite', group: 'Ações' as const, label: 'Convidar membro da equipe', icon: UserPlus, run: close(() => navigate('team', { new: '1' })) }] : []),
      {
        id: 'action:theme',
        group: 'Ações',
        label: resolvedTheme === 'dark' ? 'Usar tema claro' : 'Usar tema escuro',
        icon: resolvedTheme === 'dark' ? Sun : Moon,
        run: close(() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')),
      },
      { id: 'action:logout', group: 'Ações', label: 'Sair do Admin Global', icon: LogOut, run: close(() => void logout()) },
    ];
    const filteredActions = term ? actions.filter((action) => normalizeSearch(action.label).includes(term)) : actions;
    return [...sectionItems, ...companyItems, ...filteredActions];
  }, [can, companies, logout, navigate, onOpenChange, query, resolvedTheme, sections, setTheme]);

  useEffect(() => setActive(0), [query, open]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((index) => Math.min(index + 1, items.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      items[active]?.run();
    }
  }

  let lastGroup: string | null = null;

  return (
    <Dialog open={open} onOpenChange={(next) => { onOpenChange(next); if (!next) setQuery(''); }}>
      <DialogContent className="top-[12%] max-w-xl translate-y-0 gap-0 overflow-hidden p-0 sm:p-0">
        <DialogTitle className="sr-only">Buscar no Admin Global</DialogTitle>
        <DialogDescription className="sr-only">Digite para filtrar seções, empresas e ações. Use as setas e Enter.</DialogDescription>
        <div className="flex items-center gap-2.5 border-b px-4">
          <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <input
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls="admin-command-list"
            aria-activedescendant={items[active] ? `admin-command-${active}` : undefined}
            aria-label="Buscar seção, empresa ou ação"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Buscar seção, empresa ou ação…"
            className="h-14 min-w-0 flex-1 bg-transparent pr-8 text-base outline-none placeholder:text-muted-foreground sm:text-sm"
          />
        </div>
        <ul id="admin-command-list" ref={listRef} role="listbox" aria-label="Resultados" className="max-h-[min(24rem,60dvh)] overflow-y-auto p-2">
          {items.map((item, index) => {
            const heading = item.group !== lastGroup ? item.group : null;
            lastGroup = item.group;
            const Icon = item.icon;
            return (
              <li key={item.id} role="presentation">
                {heading && <p className="px-2.5 pb-1 pt-2.5 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground first:pt-1">{heading}</p>}
                <div
                  id={`admin-command-${index}`}
                  role="option"
                  aria-selected={index === active}
                  data-index={index}
                  onPointerMove={() => setActive(index)}
                  onClick={item.run}
                  className={cn('flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2.5 text-sm', index === active && 'bg-muted')}
                >
                  <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate font-medium">{item.label}</span>
                  {item.hint && <span className="hidden shrink-0 truncate text-xs text-muted-foreground sm:inline">{item.hint}</span>}
                  {index === active && <CornerDownLeft aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />}
                </div>
              </li>
            );
          })}
          {items.length === 0 && <li className="px-3 py-10 text-center text-sm text-muted-foreground">Nada encontrado para “{query}”.</li>}
        </ul>
        <div className="hidden items-center gap-4 border-t px-4 py-2 text-[11px] text-muted-foreground sm:flex">
          <span><kbd className="rounded border bg-muted px-1 font-mono">↑</kbd> <kbd className="rounded border bg-muted px-1 font-mono">↓</kbd> navegar</span>
          <span><kbd className="rounded border bg-muted px-1 font-mono">Enter</kbd> abrir</span>
          <span><kbd className="rounded border bg-muted px-1 font-mono">Esc</kbd> fechar</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
