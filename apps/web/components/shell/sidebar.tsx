'use client';

import Link from 'next/link';
import { useState } from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { AccordionNavigation } from '@/components/shell/accordion-navigation';
import { BrandLogo } from '@/components/brand/brand-logo';
import { CompanyLogo, useHasCompanyLogo } from '@/components/brand/company-logo';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function Sidebar() {
  const [collapsed, setCollapsed] = useState(false);
  // Com logo da empresa, a marca Gestão 360 entra em versão ícone: as duas
  // horizontais juntas não cabem nos 248px da barra e o logo saía cortado.
  const hasCompanyLogo = useHasCompanyLogo();

  return (
    <aside
      className={cn(
        'workspace-sidebar hidden shrink-0 border-r border-[hsl(var(--shell-border))] text-[hsl(var(--shell-muted))] motion-safe:transition-[width] motion-safe:duration-200 lg:flex lg:flex-col',
        collapsed ? 'w-[68px]' : 'w-[244px]',
      )}
    >
      <div className={cn('flex shrink-0 items-center gap-2 border-b border-white/10 px-3', collapsed ? 'flex-col py-2' : 'h-[65px]')}>
        <Link
        href="/meu-dia"
        className={cn(
          'flex h-10 min-w-0 flex-1 items-center overflow-hidden rounded-md text-[hsl(var(--shell-foreground))] focus-visible:ring-2 focus-visible:ring-indigo-300',
          collapsed ? 'justify-center' : 'gap-2.5 px-1',
        )}
        aria-label="Gestão 360 — Meu Dia"
      >
        {collapsed ? (
          <BrandLogo variant="icon" size="sm" theme="dark" className="h-7 w-7" />
        ) : hasCompanyLogo ? (
          <>
            <BrandLogo variant="icon" size="sm" theme="dark" className="h-8 w-8 shrink-0" />
            <CompanyLogo imgClassName="h-7" />
          </>
        ) : (
          <>
            <BrandLogo variant="icon" size="sm" theme="dark" className="size-8 shrink-0" />
            <span className="truncate text-[15px] font-semibold tracking-tight">Gestão 360</span>
          </>
        )}
        </Link>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 shrink-0 rounded-lg text-[hsl(var(--shell-muted))] hover:bg-white/10 hover:text-white"
          onClick={() => setCollapsed(!collapsed)}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}
          title={collapsed ? 'Expandir menu' : 'Recolher menu'}
        >
          {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
        </Button>
      </div>

      <AccordionNavigation collapsed={collapsed} />
    </aside>
  );
}
