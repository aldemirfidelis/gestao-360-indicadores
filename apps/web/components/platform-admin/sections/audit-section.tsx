'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/select';
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { platformAdminApi } from '@/lib/platform-admin-api';
import { cn } from '@/lib/utils';
import { useAdmin } from '../admin-context';
import { apiErrorMessage, auditActionLabel, auditDiff, companyDisplayName, displayValue, formatDateTime, formatNumber, formatRelative, PLATFORM_AUDIT_FILTERS, resultLabel, resultTone } from '../admin-format';
import type { AuditRow } from '../admin-types';
import { csvCell, downloadText, Empty, ErrorBlock, KeyValueList, LoadingBlock, PageIntro, Panel, Pill, SearchField, useDebouncedValue } from '../admin-ui';

const PAGE = 50;

export function AuditSection() {
  const { companies } = useAdmin();
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim());
  const [action, setAction] = useState('');
  const [result, setResult] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [take, setTake] = useState(PAGE);
  const [selected, setSelected] = useState<AuditRow | null>(null);
  const companyName = useMemo(() => new Map(companies.map((company) => [company.id, companyDisplayName(company)])), [companies]);

  const audit = useQuery({
    queryKey: ['platform-admin', 'audit', q, action, result, companyId, from, to, take],
    queryFn: () => {
      const params = new URLSearchParams({ take: String(take) });
      if (q) params.set('q', q);
      if (action) params.set('action', action);
      if (result) params.set('result', result);
      if (companyId) params.set('companyId', companyId);
      if (from) params.set('from', new Date(`${from}T00:00:00-03:00`).toISOString());
      if (to) params.set('to', new Date(`${to}T23:59:59-03:00`).toISOString());
      return platformAdminApi<{ rows: AuditRow[]; total: number }>(`/audit?${params.toString()}`);
    },
    placeholderData: (previous) => previous,
  });
  const rows = audit.data?.rows ?? [];

  function exportCsv() {
    const header = ['data_hora', 'usuario', 'acao', 'alvo', 'empresa', 'modulo', 'resultado', 'justificativa'];
    const lines = rows.map((row) => [formatDateTime(row.createdAt), row.userEmail ?? '', auditActionLabel(row.action), row.targetLabel ?? '', row.companyId ? companyName.get(row.companyId) ?? row.companyId : '', row.moduleCode ?? '', resultLabel(row.result), row.justification ?? ''].map(csvCell).join(';'));
    downloadText(`﻿${[header.join(';'), ...lines].join('\n')}`, 'auditoria-portal-admin.csv');
  }

  return (
    <div>
      <PageIntro section="audit" actions={<Button variant="outline" className="gap-2" onClick={exportCsv} disabled={rows.length === 0}><Download aria-hidden="true" className="size-4" /> Exportar CSV</Button>} />
      <Panel bodyClassName="p-0 sm:p-0">
        <div className="grid gap-2 border-b border-border/70 p-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))_auto_auto] sm:p-4">
          <SearchField value={search} onChange={(value) => { setSearch(value); setTake(PAGE); }} label="Buscar na auditoria" placeholder="Pessoa, alvo ou justificativa" />
          <NativeSelect aria-label="Ação" className="h-10 rounded-xl" value={action} onChange={(event) => { setAction(event.target.value); setTake(PAGE); }}>
            <option value="">Todas as ações</option>
            {PLATFORM_AUDIT_FILTERS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </NativeSelect>
          <NativeSelect aria-label="Empresa" className="h-10 rounded-xl" value={companyId} onChange={(event) => { setCompanyId(event.target.value); setTake(PAGE); }}>
            <option value="">Todas as empresas</option>
            {companies.map((company) => <option key={company.id} value={company.id}>{companyDisplayName(company)}</option>)}
          </NativeSelect>
          <NativeSelect aria-label="Resultado" className="h-10 rounded-xl" value={result} onChange={(event) => { setResult(event.target.value); setTake(PAGE); }}>
            <option value="">Todos os resultados</option>
            <option value="SUCCESS">Sucesso</option>
            <option value="ERROR">Erro</option>
            <option value="DENIED">Negado</option>
          </NativeSelect>
          <Input type="date" aria-label="De" className="h-10 rounded-xl" value={from} onChange={(event) => { setFrom(event.target.value); setTake(PAGE); }} />
          <Input type="date" aria-label="Até" className="h-10 rounded-xl" value={to} onChange={(event) => { setTo(event.target.value); setTake(PAGE); }} />
        </div>
        {audit.isLoading && <LoadingBlock className="p-4" />}
        {audit.isError && <div className="p-4"><ErrorBlock message={apiErrorMessage(audit.error)} onRetry={() => void audit.refetch()} /></div>}
        {audit.data && rows.length === 0 && <div className="p-4"><Empty title="Nenhum registro encontrado" description="Ajuste a busca ou os filtros." /></div>}
        {rows.length > 0 && (
          <div className={cn('transition-opacity', audit.isFetching && 'opacity-70')}>
            <p className="px-4 pt-3 text-xs text-muted-foreground" aria-live="polite">{formatNumber(audit.data?.total ?? rows.length)} registro(s)</p>
            <ul className="divide-y divide-border/70">
              {rows.map((row) => (
                <li key={row.id}>
                  <button type="button" onClick={() => setSelected(row)} className="flex w-full flex-col gap-1 px-4 py-3 text-left outline-none transition-colors hover:bg-muted/40 focus-visible:bg-muted/50 sm:flex-row sm:items-center sm:gap-4">
                    <time dateTime={row.createdAt} title={formatDateTime(row.createdAt)} className="w-32 shrink-0 text-xs text-muted-foreground">{formatRelative(row.createdAt)}</time>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{auditActionLabel(row.action)}{row.targetLabel && <span className="font-normal text-muted-foreground"> · {row.targetLabel}</span>}</span>
                      <span className="block truncate text-xs text-muted-foreground">{row.userEmail ?? 'Sistema'}{row.companyId ? ` · ${companyName.get(row.companyId) ?? 'empresa'}` : ''}</span>
                    </span>
                    <Pill tone={resultTone(row.result)}>{resultLabel(row.result)}</Pill>
                  </button>
                </li>
              ))}
            </ul>
            {(audit.data?.total ?? 0) > rows.length && (
              <div className="border-t p-3 text-center">
                <Button size="sm" variant="outline" disabled={audit.isFetching || take >= 500} onClick={() => setTake((value) => Math.min(value + PAGE, 500))}>
                  {take >= 500 ? 'Refine os filtros para ver mais' : `Carregar mais (${formatNumber((audit.data?.total ?? 0) - rows.length)} restantes)`}
                </Button>
              </div>
            )}
          </div>
        )}
      </Panel>
      <AuditDetailSheet row={selected} companyName={selected?.companyId ? companyName.get(selected.companyId) : undefined} onClose={() => setSelected(null)} />
    </div>
  );
}

function pretty(value?: string | null) {
  if (!value) return '—';
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}

function AuditDetailSheet({ row, companyName, onClose }: { row: AuditRow | null; companyName?: string; onClose: () => void }) {
  const diff = row ? auditDiff(row.beforeValue, row.afterValue) : null;
  return (
    <Sheet open={row !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent size="lg">
        <SheetHeader className="pr-14">
          <SheetTitle>{row ? auditActionLabel(row.action) : 'Registro'}</SheetTitle>
          <SheetDescription>{row ? `${formatDateTime(row.createdAt)} · ${row.userEmail ?? 'Sistema'}` : ''}</SheetDescription>
        </SheetHeader>
        <SheetBody className="space-y-5">
          {row && (
            <>
              <KeyValueList
                items={[
                  { label: 'Resultado', value: <Pill tone={resultTone(row.result)}>{resultLabel(row.result)}</Pill> },
                  { label: 'Alvo', value: row.targetLabel ?? '—' },
                  { label: 'Tipo', value: row.targetType ?? '—' },
                  { label: 'Empresa', value: companyName ?? (row.companyId ? row.companyId : '—') },
                  { label: 'Módulo', value: row.moduleCode ?? '—', hidden: !row.moduleCode },
                  { label: 'Justificativa', value: row.justification ?? '—', hidden: !row.justification },
                  { label: 'IP', value: row.ip ?? '—', hidden: !row.ip },
                ]}
              />
              {diff && diff.length > 0 && (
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
              )}
              {(!diff || diff.length === 0) && (row.beforeValue || row.afterValue) && (
                <section className="space-y-3">
                  {row.beforeValue && <div><h3 className="mb-1 text-xs font-semibold text-muted-foreground">Antes</h3><pre className="max-h-64 overflow-auto rounded-xl border bg-muted/30 p-3 text-xs">{pretty(row.beforeValue)}</pre></div>}
                  {row.afterValue && <div><h3 className="mb-1 text-xs font-semibold text-muted-foreground">Depois</h3><pre className="max-h-64 overflow-auto rounded-xl border bg-muted/30 p-3 text-xs">{pretty(row.afterValue)}</pre></div>}
                </section>
              )}
            </>
          )}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
