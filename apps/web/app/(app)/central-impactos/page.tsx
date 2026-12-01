'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, Clock, ExternalLink, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import type { Tone360 } from '@g360/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/components/auth/auth-provider';
import { PageHeader } from '@/components/shell/page-header';
import { MetricCard } from '@/components/platform/metric-card';
import { TonePill } from '@/components/connected/tone-pill';
import { Vision360Button } from '@/components/connected/vision360-button';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
        description="Mudanças em indicadores, processos e outros registros que exigem revisão de quem responde pelos registros ligados."
        actions={
          <Button variant="outline" size="sm" onClick={() => query.refetch()} disabled={query.isFetching} className="gap-1.5">
            <RefreshCw className={cn('h-3.5 w-3.5', query.isFetching && 'animate-spin')} aria-hidden="true" /> Atualizar
          </Button>
        }
        summary={
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <MetricCard title="Pendentes" value={stats.pending} description={scope === 'mine' ? 'Atribuídas a você' : 'Na empresa'} icon={<Clock className="h-4 w-4" />} tone="blue" />
            <MetricCard title="Impacto alto" value={stats.critical} description="Crítico ou alto" icon={<ShieldAlert className="h-4 w-4" />} tone={stats.critical ? 'red' : 'green'} />
            <MetricCard title="Prazo vencido" value={stats.overdue} description="Revisão atrasada" icon={<AlertTriangle className="h-4 w-4" />} tone={stats.overdue ? 'red' : 'green'} />
            <MetricCard title="Resolvidas" value={stats.resolved} description="No filtro atual" icon={<CheckCircle2 className="h-4 w-4" />} tone="green" />
          </div>
        }
      />

      <div className="flex flex-col gap-3 rounded-xl border border-border/70 bg-card p-3 md:flex-row md:items-center">
        {canSeeAll && (
          <div className="flex gap-1" role="group" aria-label="De quem">
            {([['mine', 'Minhas'], ['all', 'Toda a empresa']] as const).map(([key, label]) => (
              <Button key={key} size="sm" variant={scope === key ? 'default' : 'outline'} aria-pressed={scope === key} onClick={() => setScope(key)}>
                {label}
              </Button>
            ))}
          </div>
        )}
        <div className="flex gap-1" role="group" aria-label="Situação">
          {([['PENDING', 'Pendentes'], ['RESOLVED', 'Resolvidas'], ['ALL', 'Todas']] as const).map(([key, label]) => (
            <Button key={key} size="sm" variant={status === key ? 'default' : 'outline'} aria-pressed={status === key} onClick={() => setStatus(key)}>
              {label}
            </Button>
          ))}
        </div>
        <div className="relative md:ml-auto md:w-80">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Buscar mudança, registro ou responsável" className="pl-8" aria-label="Buscar pendências" />
        </div>
      </div>

      {query.isLoading && <p className="py-10 text-center text-sm text-muted-foreground">Carregando pendências…</p>}
      {query.isError && <p className="rounded-md border border-status-red/30 bg-status-red/5 p-4 text-sm text-status-red">Não foi possível carregar as pendências. Tente atualizar.</p>}
      {!query.isLoading && !query.isError && items.length === 0 && (
        <div className="rounded-xl border border-dashed border-border p-10 text-center">
          <CheckCircle2 className="mx-auto h-8 w-8 text-status-green" aria-hidden="true" />
          <p className="mt-2 font-medium">Nada pendente por aqui.</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Quando alguém alterar ou excluir um registro ligado aos seus, a revisão necessária aparece nesta lista e no seu Meu Dia.
          </p>
        </div>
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
                  {item.relationshipPath && <p className="text-xs text-muted-foreground">Caminho: {item.relationshipPath}</p>}
                  {item.reason && <p className="text-sm text-muted-foreground">Motivo: {item.reason}</p>}
                  {item.recommendedAction && <p className="text-sm">Ação recomendada: {item.recommendedAction}</p>}
                  {item.justification && <p className="text-xs text-muted-foreground">Justificativa da mudança: {item.justification}</p>}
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
