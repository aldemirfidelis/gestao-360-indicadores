'use client';

import { useMemo, useState } from 'react';
import { Building2, Check, ChevronsUpDown } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useAdmin } from './admin-context';
import { companyDisplayName, lifecycleLabel, lifecycleTone, planLabel } from './admin-format';
import { normalizeSearch } from './admin-sections';
import { Pill, SearchField } from './admin-ui';

/** Faixa "Empresa selecionada" das seções que operam sobre um cliente. */
export function CompanyContextBar() {
  const { company, companies, companiesLoading, openCompanySwitcher } = useAdmin();
  const lifecycle = company?.profile?.lifecycleStatus ?? company?.status;
  return (
    <div className="flex min-w-0 items-center gap-2 border-t border-border/60 bg-muted/35 px-4 py-2 lg:px-7">
      <Building2 aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">Empresa selecionada</span>
      <button
        type="button"
        onClick={openCompanySwitcher}
        disabled={companiesLoading || companies.length === 0}
        aria-label={company ? `Trocar empresa (atual: ${companyDisplayName(company)})` : 'Selecionar empresa'}
        className="flex min-h-9 min-w-0 items-center gap-2 rounded-lg border bg-card px-2.5 text-left text-sm font-medium shadow-sm outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
      >
        <span className="min-w-0 truncate">{company ? companyDisplayName(company) : companiesLoading ? 'Carregando empresas…' : 'Nenhuma empresa'}</span>
        {company?.profile?.planCode && <span className="hidden shrink-0 text-xs font-normal text-muted-foreground sm:inline">· {planLabel(company.profile.planCode)}</span>}
        <ChevronsUpDown aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
      </button>
      {company && lifecycle && lifecycle !== 'ACTIVE' && <Pill tone={lifecycleTone(lifecycle)} dot className="hidden sm:inline-flex">{lifecycleLabel(lifecycle)}</Pill>}
    </div>
  );
}

export function CompanySwitcherDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { companies, companyId, setCompanyId } = useAdmin();
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const term = normalizeSearch(query);
    const digits = query.replace(/\D/g, '');
    return companies.filter((company) => {
      if (!term) return true;
      const text = normalizeSearch(`${company.name} ${company.tradeName ?? ''} ${company.slug ?? ''}`);
      return text.includes(term) || (digits.length >= 3 && (company.cnpj ?? '').replace(/\D/g, '').includes(digits));
    });
  }, [companies, query]);

  return (
    <Dialog open={open} onOpenChange={(next) => { onOpenChange(next); if (!next) setQuery(''); }}>
      <DialogContent className="max-w-lg gap-3">
        <DialogHeader>
          <DialogTitle>Trocar empresa</DialogTitle>
          <DialogDescription>Usuários, áreas, configurações e auditoria passam a mostrar a empresa escolhida.</DialogDescription>
        </DialogHeader>
        <SearchField value={query} onChange={setQuery} label="Buscar empresa" placeholder="Nome, nome fantasia ou CNPJ" />
        <ul aria-label="Empresas" className="-mx-1 max-h-[min(26rem,55dvh)] space-y-1 overflow-y-auto px-1">
          {filtered.map((company) => {
            const selected = company.id === companyId;
            const lifecycle = company.profile?.lifecycleStatus ?? company.status;
            return (
              <li key={company.id}>
                <button
                  type="button"
                  aria-current={selected ? 'true' : undefined}
                  onClick={() => {
                    setCompanyId(company.id);
                    onOpenChange(false);
                    setQuery('');
                  }}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring',
                    selected && 'border-primary/40 bg-primary/5',
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{companyDisplayName(company)}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {[company.tradeName && company.tradeName !== company.name ? company.name : null, company.cnpj, company.profile?.planCode ? planLabel(company.profile.planCode) : null].filter(Boolean).join(' · ') || 'Sem CNPJ'}
                    </span>
                  </span>
                  {lifecycle !== 'ACTIVE' && <Pill tone={lifecycleTone(lifecycle)}>{lifecycleLabel(lifecycle)}</Pill>}
                  {selected && <Check aria-hidden="true" className="size-4 shrink-0 text-primary" />}
                </button>
              </li>
            );
          })}
          {filtered.length === 0 && <li className="px-3 py-8 text-center text-sm text-muted-foreground">Nenhuma empresa encontrada.</li>}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
