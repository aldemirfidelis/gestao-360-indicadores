'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/select';
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { platformAdminApi } from '@/lib/platform-admin-api';
import { cn } from '@/lib/utils';
import { useAdmin } from '../admin-context';
import { apiErrorMessage, auditActionLabel, auditDiff, COMPANY_AUDIT_ACTIONS, companyDisplayName, deviceLabel, displayValue, formatDateTime, formatNumber, formatRelative, payloadActor, resultLabel, resultTone } from '../admin-format';
import type { CompanyAuditEntry } from '../admin-types';
import { downloadText, Empty, ErrorBlock, KeyValueList, LoadingBlock, PageIntro, Panel, Pill, SearchField, useDebouncedValue } from '../admin-ui';

export function CompanyAuditSection() {
  const { company } = useAdmin();
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim());
  const [filters, setFilters] = useState({ action: '', module: '', userId: '', from: '', to: '' });
  const [limit, setLimit] = useState(200);
  const [selected, setSelected] = useState<CompanyAuditEntry | null>(null);

  const audit = useQuery({
    queryKey: ['platform-admin-company-audit', q, filters, limit],
    queryFn: () => {
      const params = new URLSearchParams({ limit: String(limit) });
      if (q) params.set('q', q);
      for (const [key, value] of Object.entries(filters)) {
        if (!value) continue;
        if (key === 'from') params.set('from', new Date(`${value}T00:00:00-03:00`).toISOString());
        else if (key === 'to') params.set('to', new Date(`${value}T23:59:59-03:00`).toISOString());
        else params.set(key, value);
      }
      return platformAdminApi<CompanyAuditEntry[]>(`/company-audit?${params.toString()}`);
    },
    placeholderData: (previous) => previous,
  });
  const rows = useMemo(() => audit.data ?? [], [audit.data]);
  const users = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    rows.forEach((row) => row.user && map.set(row.user.id, row.user));
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [rows]);
  const modules = useMemo(() => Array.from(new Set(rows.map((row) => row.module).filter(Boolean))).sort() as string[], [rows]);

  async function exportCsv() {
    try {
      const csv = await platformAdminApi<string>('/company-audit/exports/csv');
      downloadText(`﻿${csv}`, `auditoria-${(company ? companyDisplayName(company) : 'empresa').toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.csv`);
    } catch (error) {
      toast.error(apiErrorMessage(error, 'Não foi possível exportar.'));
    }
  }

  const set = (key: keyof typeof filters, value: string) => {
    setFilters((current) => ({ ...current, [key]: value }));
    setLimit(200);
  };

  return (
    <div>
      <PageIntro section="companyAudit" actions={<Button variant="outline" className="gap-2" onClick={() => void exportCsv()}><Download aria-hidden="true" className="size-4" /> Exportar CSV</Button>} />
      <Panel bodyClassName="p-0 sm:p-0">
        <div className="grid gap-2 border-b border-border/70 p-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))_auto_auto] sm:p-4">
          <SearchField value={search} onChange={setSearch} label="Buscar na auditoria da empresa" placeholder="Registro, módulo ou conteúdo" />
          <NativeSelect aria-label="Ação" className="h-10 rounded-xl" value={filters.action} onChange={(event) => set('action', event.target.value)}>
            <option value="">Todas as ações</option>
            {COMPANY_AUDIT_ACTIONS.map((value) => <option key={value} value={value}>{auditActionLabel(value)}</option>)}
          </NativeSelect>
          <NativeSelect aria-label="Módulo" className="h-10 rounded-xl" value={filters.module} onChange={(event) => set('module', event.target.value)}>
            <option value="">Todos os módulos</option>
            {modules.map((value) => <option key={value} value={value}>{value}</option>)}
          </NativeSelect>
          <NativeSelect aria-label="Pessoa" className="h-10 rounded-xl" value={filters.userId} onChange={(event) => set('userId', event.target.value)}>
            <option value="">Todas as pessoas</option>
            {users.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}
          </NativeSelect>
          <Input type="date" aria-label="De" className="h-10 rounded-xl" value={filters.from} onChange={(event) => set('from', event.target.value)} />
          <Input type="date" aria-label="Até" className="h-10 rounded-xl" value={filters.to} onChange={(event) => set('to', event.target.value)} />
        </div>
        {audit.isLoading && <LoadingBlock className="p-4" />}
        {audit.isError && <div className="p-4"><ErrorBlock message={apiErrorMessage(audit.error)} onRetry={() => void audit.refetch()} /></div>}
        {audit.data && rows.length === 0 && <div className="p-4"><Empty title="Nenhum registro encontrado" /></div>}
        {rows.length > 0 && (
          <div className={cn('transition-opacity', audit.isFetching && 'opacity-70')}>
            <p className="px-4 pt-3 text-xs text-muted-foreground" aria-live="polite">{formatNumber(rows.length)} registro(s){rows.length >= limit ? ' (mais recentes)' : ''}</p>
            <ul className="divide-y divide-border/70">
              {rows.map((entry) => (
                <li key={entry.id}>
                  <button type="button" onClick={() => setSelected(entry)} className="flex w-full flex-col gap-1 px-4 py-3 text-left outline-none transition-colors hover:bg-muted/40 focus-visible:bg-muted/50 sm:flex-row sm:items-center sm:gap-4">
                    <time dateTime={entry.createdAt} title={formatDateTime(entry.createdAt)} className="w-32 shrink-0 text-xs text-muted-foreground">{formatRelative(entry.createdAt)}</time>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{auditActionLabel(entry.action)}<span className="font-normal text-muted-foreground"> · {entry.recordLabel ?? entry.entity}</span></span>
                      <span className="block truncate text-xs text-muted-foreground">{actorLabel(entry)}{entry.module ? ` · ${entry.module}` : ''}</span>
                    </span>
                    {entry.result && entry.result !== 'SUCCESS' && <Pill tone={resultTone(entry.result)}>{resultLabel(entry.result)}</Pill>}
                  </button>
                </li>
              ))}
            </ul>
            {rows.length >= limit && limit < 1000 && (
              <div className="border-t p-3 text-center">
                <Button size="sm" variant="outline" disabled={audit.isFetching} onClick={() => setLimit((value) => Math.min(value + 200, 1000))}>Carregar mais</Button>
              </div>
            )}
          </div>
        )}
      </Panel>

      <Sheet open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <SheetContent size="lg">
          <SheetHeader className="pr-14">
            <SheetTitle>{selected ? `${auditActionLabel(selected.action)} · ${selected.recordLabel ?? selected.entity}` : 'Registro'}</SheetTitle>
            <SheetDescription>{selected ? `${formatDateTime(selected.createdAt)} · ${selected.user?.name ?? 'Sistema'}` : ''}</SheetDescription>
          </SheetHeader>
          <SheetBody className="space-y-5">
            {selected && (
              <>
                <KeyValueList
                  items={[
                    { label: 'Entidade', value: selected.entity },
                    { label: 'Módulo', value: selected.module ?? '—' },
                    { label: 'Resultado', value: <Pill tone={resultTone(selected.result)}>{resultLabel(selected.result)}</Pill> },
                    { label: 'Pessoa', value: actorLabel(selected) },
                    { label: 'IP', value: selected.ip ?? '—' },
                    { label: 'Dispositivo', value: deviceLabel(selected.userAgent), hidden: !selected.userAgent },
                    { label: 'Registro', value: <span className="font-mono text-xs">{selected.entityId ?? '—'}</span> },
                  ]}
                />
                <ChangeTable entry={selected} />
              </>
            )}
          </SheetBody>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function actorLabel(entry: CompanyAuditEntry) {
  if (entry.user) return `${entry.user.name} · ${entry.user.email}`;
  const actor = payloadActor(entry.payload);
  if (actor) return `${actor.origin} · ${actor.email ?? actor.name}`;
  return 'Sistema';
}

function ChangeTable({ entry }: { entry: CompanyAuditEntry }) {
  const diff = auditDiff(entry.beforeValue, entry.afterValue);
  if (diff && diff.length > 0) {
    return (
      <section>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">O que mudou</h3>
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-xs">
            <thead className="bg-muted/40 text-left text-muted-foreground"><tr><th scope="col" className="px-3 py-2 font-medium">Campo</th><th scope="col" className="px-3 py-2 font-medium">Antes</th><th scope="col" className="px-3 py-2 font-medium">Depois</th></tr></thead>
            <tbody>
              {diff.map((item) => (
                <tr key={item.key} className="border-t align-top">
                  <th scope="row" className="px-3 py-2 text-left font-mono font-medium">{item.key}</th>
                  <td className="max-w-[14rem] break-words px-3 py-2 text-status-red">{displayValue(item.before)}</td>
                  <td className="max-w-[14rem] break-words px-3 py-2 text-status-green">{displayValue(item.after)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
  }
  const blocks = [
    { title: 'Antes', value: entry.beforeValue },
    { title: 'Depois', value: entry.afterValue },
    { title: 'Dados técnicos', value: entry.payload },
  ].filter((block) => block.value);
  if (blocks.length === 0) return <p className="text-sm text-muted-foreground">Sem detalhes adicionais neste registro.</p>;
  return (
    <section className="space-y-3">
      {blocks.map((block) => (
        <div key={block.title}>
          <h3 className="mb-1 text-xs font-semibold text-muted-foreground">{block.title}</h3>
          <pre className="max-h-64 overflow-auto rounded-xl border bg-muted/30 p-3 text-xs">{(() => { try { return JSON.stringify(JSON.parse(block.value!), null, 2); } catch { return block.value; } })()}</pre>
        </div>
      ))}
    </section>
  );
}
