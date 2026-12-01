'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, LogOut, Moon, Search, Sun, UserCog } from 'lucide-react';
import { useTheme } from 'next-themes';
import { BrandLogo } from '@/components/brand/brand-logo';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useAdmin } from './admin-context';
import { sectionByKey } from './admin-sections';
import { Avatar } from './admin-ui';
import { CompanyContextBar } from './admin-company-switcher';

export function AdminHeader() {
  const { section, openCommandPalette, me, navigate, logout } = useAdmin();
  const { resolvedTheme, setTheme } = useTheme();
  const [shortcut, setShortcut] = useState('Ctrl');
  const meta = sectionByKey(section);
  const dark = resolvedTheme === 'dark';

  useEffect(() => {
    if (/Mac|iPhone|iPad/i.test(navigator.platform)) setShortcut('⌘');
  }, []);

  return (
    <header className="relative z-30 shrink-0 border-b border-border/85 bg-card/95 pt-[env(safe-area-inset-top)] backdrop-blur">
      <div className="flex min-h-16 min-w-0 items-center gap-2 px-3 py-2 sm:gap-3 lg:px-7">
        <BrandLogo variant="icon" size="sm" className="size-8 shrink-0 lg:hidden" />
        <nav aria-label="Caminho" className="flex min-w-0 flex-1 items-center gap-1.5 text-sm">
          <span className="hidden shrink-0 text-muted-foreground sm:inline">Admin Global</span>
          {meta.group && (
            <>
              <ChevronRight aria-hidden="true" className="hidden size-3.5 shrink-0 text-muted-foreground/70 md:block" />
              <span className="hidden shrink-0 text-muted-foreground md:inline">{meta.group}</span>
            </>
          )}
          <ChevronRight aria-hidden="true" className="hidden size-3.5 shrink-0 text-muted-foreground/70 sm:block" />
          <span aria-current="page" className="min-w-0 truncate font-semibold">{meta.label}</span>
        </nav>

        <button
          type="button"
          onClick={openCommandPalette}
          aria-keyshortcuts="Control+K Meta+K"
          className="hidden h-10 w-64 shrink-0 items-center gap-2 rounded-xl border bg-muted/50 px-3 text-sm text-muted-foreground outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring md:flex xl:w-80"
        >
          <Search aria-hidden="true" className="size-4" />
          <span className="flex-1 text-left">Buscar seção ou empresa…</span>
          <kbd aria-hidden="true" className="rounded-md border bg-card px-1.5 font-mono text-[10px]">{shortcut} K</kbd>
        </button>
        <Button variant="ghost" size="icon" className="size-10 shrink-0 rounded-xl text-muted-foreground md:hidden" onClick={openCommandPalette} aria-label="Buscar seção ou empresa">
          <Search className="size-[18px]" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="hidden size-10 shrink-0 rounded-xl text-muted-foreground lg:inline-flex"
          onClick={() => setTheme(dark ? 'light' : 'dark')}
          aria-label={dark ? 'Usar tema claro' : 'Usar tema escuro'}
          title={dark ? 'Tema claro' : 'Tema escuro'}
        >
          {dark ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label="Abrir menu da conta" className="flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-1 outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring sm:px-1.5">
              <Avatar name={me.name} className="size-8" />
              <span className="hidden max-w-[9rem] truncate text-xs font-medium xl:block">{me.name}</span>
              <ChevronDown aria-hidden="true" className="hidden size-3.5 text-muted-foreground xl:block" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuLabel className="text-foreground">
              <span className="block truncate text-sm font-semibold">{me.name}</span>
              <span className="block truncate text-xs font-normal text-muted-foreground">{me.email}</span>
              {me.roles.length > 0 && <span className="mt-1 block truncate text-xs font-normal text-muted-foreground">{me.roles.map((role) => role.name).join(', ')}</span>}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => navigate('account')}>
              <UserCog /> Minha conta e senha
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setTheme(dark ? 'light' : 'dark')}>
              {dark ? <Sun /> : <Moon />} {dark ? 'Usar tema claro' : 'Usar tema escuro'}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem destructive onSelect={() => void logout()}>
              <LogOut /> Sair do Admin Global
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {meta.companyScoped && <CompanyContextBar />}
    </header>
  );
}
