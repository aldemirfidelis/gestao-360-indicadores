'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, ChevronRight, Clock, ExternalLink, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import type { Tone360 } from '@g360/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/components/auth/auth-provider';
import { PageHeader } from '@/components/shell/page-header';
import { MetricCard } from '@/components/platform/metric-card';
import { EmptyState } from '@/components/platform/empty-state';
import { TonePill } from '@/components/connected/tone-pill';
import { Vision360Button } from '@/components/connected/vision360-button';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn, formatDate } from '@/lib/utils';

interface PendingImpact {
  id: string;
  status: 'PENDING' | 'RESOLVED' | string;
  sourceType: string;
  sourceTypeLabel: string;
  sourceId: string;
  sourceHref: string | null;
  operationLabel: string;
  changeSummary: string;
  justification: string | null;
  affectedType: string;
  affectedTypeLabel: string;
  affectedId: string;
  affectedName: string;
  affectedHref: string | null;
  relationshipPath: string | null;
  reason: string | null;
  recommendedAction: string | null;
  criticality: string;
  criticalityLabel: string;
  responsible: string;
  dueDate: string | null;
  createdAt: string;
  createdBy: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  resolutionNote: string | null;
  canResolve: boolean;
}

const CRITICALITY_TONE: Record<string, Tone360> = { CRITICAL: 'red', HIGH: 'red', MEDIUM: 'yellow', LOW: 'blue', INFO: 'gray' };

export default function CentralImpactosPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Carregando a Central de Impactos…</div>}>
      <CentralImpactos />
    </Suspense>
  );
}

function CentralImpactos() {
  const params = useSearchParams();
  const focusId = params.get('item');
  const { hasPermission, user } = useAuth();
  const canSeeAll = hasPermission(['vision360:impact']);
  const queryClient = useQueryClient();
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const [status, setStatus] = useState<'PENDING' | 'RESOLVED' | 'ALL'>('PENDING');
  const [term, setTerm] = useState('');
  const [resolving, setResolving] = useState<PendingImpact | null>(null);
  const [note, setNote] = useState('');

  const query = useQuery<PendingImpact[]>({
    queryKey: ['pending-impacts', scope, status],
    queryFn: () => api<PendingImpact[]>(`/vision360/pending-impacts?scope=${scope}&status=${status}`),
  });

  const resolve = useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) =>
      api(`/vision360/impact-items/${id}/resolve`, { method: 'PATCH', json: { note: text.trim() || null } }),
    onSuccess: () => {
      toast.success('Pendência resolvida.');
      setResolving(null);
      setNote('');
      void queryClient.invalidateQueries({ queryKey: ['pending-impacts'] });
      void queryClient.invalidateQueries({ queryKey: ['my-day'] });
    },
    onError: (error: Error) => toast.error(error.message || 'Não foi possível resolver a pendência.'),
  });

  const items = useMemo(() => {
    const needle = term.trim().toLowerCase();
    const rows = query.data ?? [];
    if (!needle) return rows;
    return rows.filter((row) =>
      [row.changeSummary, row.affectedName, row.affectedTypeLabel, row.responsible, row.reason].some((value) => value?.toLowerCase().includes(needle)),
    );
  }, [query.data, term]);

  const now = Date.now();
  const stats = useMemo(() => {
    const pending = (query.data ?? []).filter((row) => row.status === 'PENDING');
    return {
      pending: pending.length,
      critical: pending.filter((row) => row.criticality === 'CRITICAL' || row.criticality === 'HIGH').length,
      overdue: pending.filter((row) => row.dueDate && new Date(row.dueDate).getTime() < now).length,
      resolved: (query.data ?? []).filter((row) => row.status !== 'PENDING').length,
    };
  }, [query.data, now]);

  useEffect(() => {
    if (!focusId || !query.data) return;
    const element = document.getElementById(`impacto-${focusId}`);
    element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [focusId, query.data]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Central de Impactos"
        description="Acompanhe mudanças que afetam registros ligados e registre a revisão."
        actions={
          <Button variant="outline" size="sm" onClick={() => query.refetch()} disabled={query.isFetching} className="gap-1.5">
            <RefreshCw className={cn('h-3.5 w-3.5', query.isFetching && 'animate-spin')} aria-hidden="true" /> Atualizar
          </Button>
        }
        summary={
          <div className={cn('grid grid-cols-2 gap-2.5', status === 'ALL' ? 'lg:grid-cols-4' : 'sm:grid-cols-3')}>
            {status !== 'RESOLVED' && (
              <>
                <MetricCard compact title="Pendentes" value={stats.pending} icon={<Clock className="size-4" />} tone="blue" />
                <MetricCard compact title="Impacto alto ou crítico" value={stats.critical} icon={<ShieldAlert className="size-4" />} tone={stats.critical ? 'red' : 'neutral'} />
                <MetricCard compact title="Prazo vencido" value={stats.overdue} icon={<AlertTriangle className="size-4" />} tone={stats.overdue ? 'red' : 'neutral'} />
              </>
            )}
            {status !== 'PENDING' && <MetricCard compact title="Resolvidas" value={stats.resolved} icon={<CheckCircle2 className="size-4" />} tone="green" />}
          </div>
        }
      />

      <div className="panel flex flex-wrap items-center gap-2.5 p-3">
        <div className="flex items-center gap-0.5 rounded-lg bg-muted p-1" role="group" aria-label="Situação">
          {([['PENDING', 'Pendentes'], ['RESOLVED', 'Resolvidas'], ['ALL', 'Todas']] as const).map(([key, label]) => (
            <Button key={key} size="sm" className="h-8 px-2.5" variant={status === key ? 'outline' : 'ghost'} aria-pressed={status === key} onClick={() => setStatus(key)}>
              {label}
            </Button>
          ))}
        </div>
        {canSeeAll && (
          <NativeSelect value={scope} aria-label="Responsabilidade das pendências" className="w-auto max-w-full" onChange={(event) => setScope(event.target.value === 'all' ? 'all' : 'mine')}>
            <option value="mine">Minhas pendências</option>
            <option value="all">Toda a empresa</option>
          </NativeSelect>
        )}
        <div className="relative min-w-0 flex-[1_1_14rem] lg:ml-auto lg:max-w-80">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input type="search" value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Mudança, registro ou responsável" className="pl-8" aria-label="Buscar pendências" />
        </div>
      </div>

      {query.isLoading && <p role="status" className="py-10 text-center text-sm text-muted-foreground">Carregando pendências…</p>}
      {query.isError && <p role="alert" className="rounded-xl border border-status-red/30 bg-status-red/5 p-4 text-sm text-status-red">Não foi possível carregar as pendências. Tente atualizar.</p>}
      {!query.isLoading && !query.isError && items.length === 0 && (
        <EmptyState
          icon={<CheckCircle2 aria-hidden="true" className="size-5 text-status-green" />}
          title={term.trim() ? 'Nenhum resultado para a busca' : status === 'RESOLVED' ? 'Nenhuma resolução no histórico' : 'Nada pendente por aqui.'}
          description={term.trim() ? 'Tente outro termo ou limpe a busca.' : status === 'RESOLVED' ? 'As revisões concluídas aparecem aqui.' : undefined}
          action={term.trim() ? <Button variant="outline" onClick={() => setTerm('')}>Limpar busca</Button> : undefined}
        />
      )}

      <ul className="space-y-3">
        {items.map((item) => {
          const overdue = item.status === 'PENDING' && item.dueDate && new Date(item.dueDate).getTime() < now;
          return (
            <li
              key={item.id}
              id={`impacto-${item.id}`}
              className={cn('rounded-xl border bg-card p-4 shadow-sm', focusId === item.id ? 'border-primary ring-2 ring-primary/30' : 'border-border/70')}
            >
              <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <TonePill tone={CRITICALITY_TONE[item.criticality] ?? 'gray'} label={`Impacto ${item.criticalityLabel.toLowerCase()}`} />
                    {item.status !== 'PENDING' ? <TonePill tone="green" label="Resolvida" /> : overdue ? <TonePill tone="red" label="Prazo vencido" /> : null}
                    <span className="text-xs text-muted-foreground">
                      {item.operationLabel} em {item.sourceTypeLabel.toLowerCase()} · {formatDate(item.createdAt)} por {item.createdBy}
                    </span>
                  </div>
                  <p className="font-semibold leading-snug">{item.changeSummary}</p>
                  <p className="text-sm">
                    Afeta {item.affectedTypeLabel.toLowerCase()}:{' '}
                    {item.affectedHref ? (
                      <Link href={item.affectedHref} className="font-medium text-primary hover:underline">{item.affectedName}</Link>
                    ) : (
                      <span className="font-medium">{item.affectedName}</span>
                    )}
                  </p>
                  {item.recommendedAction && <p className="rounded-lg bg-muted/50 px-3 py-2 text-sm">{item.recommendedAction}</p>}
                  {(item.relationshipPath || item.reason || item.justification) && (
                    <details className="group">
                      <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 rounded text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                        <ChevronRight aria-hidden="true" className="size-3.5 group-open:rotate-90" /> Detalhes da mudança
                      </summary>
                      <div className="mt-2 space-y-1 border-l pl-3 text-xs leading-relaxed text-muted-foreground">
                        {item.relationshipPath && <p><strong>Caminho</strong> {item.relationshipPath}</p>}
                        {item.reason && <p><strong>Motivo</strong> {item.reason}</p>}
                        {item.justification && <p><strong>Justificativa</strong> {item.justification}</p>}
                      </div>
                    </details>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Responsável: <span className="font-medium text-foreground">{item.responsible}</span>
                    {item.dueDate ? ` · prazo ${formatDate(item.dueDate)}` : ''}
                  </p>
                  {item.status !== 'PENDING' && (
                    <p className="text-xs text-status-green">
                      Resolvida{item.resolvedAt ? ` em ${formatDate(item.resolvedAt)}` : ''}{item.resolvedBy ? ` por ${item.resolvedBy}` : ''}
                      {item.resolutionNote ? ` — ${item.resolutionNote}` : ''}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-wrap gap-2 md:flex-col md:items-stretch">
                  {item.affectedHref && (
                    <Button asChild size="sm" variant="outline" className="gap-1.5">
                      <Link href={item.affectedHref}><ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> Abrir registro</Link>
                    </Button>
                  )}
                  <Vision360Button type={item.affectedType} id={item.affectedId} />
                  {item.canResolve && !user?.isDemo && (
                    <Button size="sm" className="gap-1.5" onClick={() => { setResolving(item); setNote(''); }}>
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Marcar como resolvida
                    </Button>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <Dialog open={Boolean(resolving)} onOpenChange={(open) => !open && setResolving(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Resolver pendência</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <p className="text-sm text-muted-foreground">{resolving?.affectedTypeLabel}: <span className="font-medium text-foreground">{resolving?.affectedName}</span></p>
            <Label htmlFor="impact-note">O que foi feito (opcional)</Label>
            <Textarea id="impact-note" rows={4} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Ex.: meta do indicador ajustada ao novo cenário" />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setResolving(null)}>Cancelar</Button>
            <Button disabled={resolve.isPending} onClick={() => resolving && resolve.mutate({ id: resolving.id, text: note })}>
              {resolve.isPending ? 'Salvando…' : 'Confirmar resolução'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
