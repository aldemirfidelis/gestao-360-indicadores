'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowLeft,
  ChevronDown,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  Lock,
  Network,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  CRITICALITY_360_LABELS,
  ENTITY_360,
  ENTITY_360_TYPES,
  RELATION_360_TYPES,
  isEntity360Active,
  type Criticality360,
  type Entity360Type,
  type Tone360,
} from '@g360/shared';
import { useVision360 } from './vision360-context';
import { ApiError, api, downloadFile } from '@/lib/api';
import { Button } from './button';
import { Input } from './input';
import { Label } from './label';
import { Textarea } from './textarea';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './dialog';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from './sheet';
import { ConfirmDialog } from '@/components/platform/confirm-dialog';
import { TonePill } from '@/components/connected/tone-pill';
import { cn } from '@/lib/utils';

interface Node360 {
  type: Entity360Type;
  typeLabel: string;
  id: string;
  name: string;
  code: string | null;
  status: string | null;
  statusLabel: string;
  tone: Tone360;
  responsibleName: string | null;
  areaName: string | null;
  href: string | null;
  updatedAt: string | null;
}

interface Edge360 extends Node360 {
  linkId: string;
  origin: 'AUTOMATIC' | 'MANUAL';
  relationLabel: string;
  criticality: Criticality360;
  criticalityLabel: string;
  mandatory: boolean;
  restricted: boolean;
  notes: string | null;
}

interface Links360 {
  summary: Node360;
  breadcrumbs: Array<{ type: string; id: string; label: string; href: string | null }>;
  groups: Array<{ type: Entity360Type; label: string; items: Edge360[]; truncated: boolean }>;
  totals: { all: number; automatic: number; manual: number; restricted: number; critical: number };
  permissions: { canManageLinks: boolean; canSimulate: boolean };
}

interface SearchResult {
  id: string;
  name: string;
  code: string | null;
  statusLabel: string;
  tone: Tone360;
  areaName: string | null;
}

type Filter = 'ALL' | 'CRITICAL' | 'MANUAL';

const LINKABLE_TYPES = ENTITY_360_TYPES.filter((type) => isEntity360Active(type) && type !== 'TREATMENT');
const EMPTY_LINK = { targetEntityType: 'INDICATOR' as Entity360Type, targetEntityId: '', targetName: '', relationshipType: 'referencia', criticality: 'MEDIUM' as Criticality360, isMandatory: false, notes: '' };

export function Vision360Sidebar() {
  const { isOpen, entityType, entityId, historyStack, close, navigateTo, goBack } = useVision360();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [term, setTerm] = useState('');
  const [filter, setFilter] = useState<Filter>('ALL');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [linkOpen, setLinkOpen] = useState(false);
  const [removing, setRemoving] = useState<Edge360 | null>(null);
  const [exporting, setExporting] = useState(false);

  const queryKey = ['vision360-links', entityType, entityId];
  const links = useQuery<Links360, ApiError>({
    queryKey,
    queryFn: () => api<Links360>(`/vision360/links?type=${encodeURIComponent(entityType ?? '')}&id=${encodeURIComponent(entityId ?? '')}`),
    enabled: isOpen && Boolean(entityType && entityId),
    retry: (count, error) => count < 1 && !(error instanceof ApiError && [400, 403, 404].includes(error.status)),
  });
  const data = links.data;

  useEffect(() => {
    setTerm('');
    setFilter('ALL');
  }, [entityType, entityId]);

  const removeLink = useMutation({
    mutationFn: (linkId: string) => api(`/vision360/links/${linkId}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Vínculo removido.');
      void queryClient.invalidateQueries({ queryKey: ['vision360-links'] });
    },
    onError: (error: Error) => toast.error(error.message || 'Não foi possível remover o vínculo.'),
  });

  const groups = useMemo(() => {
    if (!data) return [];
    const needle = term.trim().toLowerCase();
    return data.groups
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => {
          if (filter === 'CRITICAL' && !(item.criticality === 'CRITICAL' || item.criticality === 'HIGH')) return false;
          if (filter === 'MANUAL' && item.origin !== 'MANUAL') return false;
          if (!needle) return true;
          return [item.name, item.code, item.relationLabel, item.responsibleName].some((value) => value?.toLowerCase().includes(needle));
        }),
      }))
      .filter((group) => group.items.length > 0);
  }, [data, term, filter]);

  function openRecord(href: string | null) {
    if (!href) return;
    close();
    router.push(href);
  }

  async function copyLink() {
    if (!data?.summary.href) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${data.summary.href}`);
      toast.success('Link copiado.');
    } catch {
      toast.error('Não foi possível copiar o link neste navegador.');
    }
  }

  async function exportSheet() {
    if (!entityType || !entityId) return;
    setExporting(true);
    try {
      await downloadFile(
        `/vision360/export-xlsx?type=${encodeURIComponent(entityType)}&id=${encodeURIComponent(entityId)}`,
        `visao-360-${entityType.toLowerCase()}-${entityId.slice(0, 8)}.xlsx`,
      );
    } catch (error) {
      toast.error((error as Error).message || 'Não foi possível gerar a planilha.');
    } finally {
      setExporting(false);
    }
  }

  const errorMessage =
    links.error instanceof ApiError
      ? links.error.status === 403
        ? 'Você não tem acesso a este registro.'
        : links.error.status === 404
          ? 'Registro não encontrado ou módulo indisponível.'
          : links.error.message
      : links.error
        ? 'Não foi possível carregar a Visão 360°.'
        : null;

  return (
    <>
      <Sheet open={isOpen} onOpenChange={(open) => !open && close()}>
        <SheetContent size="lg" className="p-0" aria-describedby="vision360-description">
          <div className="border-b border-border/70 bg-card/70 px-5 pb-4 pt-4">
            <div className="flex items-center gap-2 pr-8">
              {historyStack.length > 1 && (
                <Button variant="ghost" size="sm" className="h-8 gap-1 px-2" onClick={goBack}>
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Voltar
                </Button>
              )}
              <Network className="h-4 w-4 text-primary" aria-hidden="true" />
              <SheetTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Visão 360° do registro</SheetTitle>
            </div>
            <SheetDescription id="vision360-description" className="sr-only">
              Tudo o que está ligado ao registro: origem, desdobramentos, responsáveis e situação.
            </SheetDescription>

            {links.isLoading && (
              <div className="mt-4 space-y-2" aria-busy="true">
                <div className="h-5 w-2/3 animate-pulse rounded bg-muted" />
                <div className="h-4 w-1/2 animate-pulse rounded bg-muted" />
              </div>
            )}
            {errorMessage && <p className="mt-4 rounded-md border border-status-red/30 bg-status-red/5 p-3 text-sm text-status-red">{errorMessage}</p>}

            {data && (
              <div className="mt-3 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">{data.summary.typeLabel}</span>
                  {data.summary.code && <span className="font-mono text-xs text-muted-foreground">{data.summary.code}</span>}
                  <TonePill tone={data.summary.tone} label={data.summary.statusLabel} />
                </div>
                <h3 className="text-lg font-semibold leading-snug text-foreground">{data.summary.name}</h3>
                <dl className="grid grid-cols-1 gap-1 text-xs text-muted-foreground sm:grid-cols-2">
                  <div>
                    <dt className="inline">Responsável: </dt>
                    <dd className="inline font-medium text-foreground">{data.summary.responsibleName ?? 'Sem responsável'}</dd>
                  </div>
                  <div>
                    <dt className="inline">Área: </dt>
                    <dd className="inline font-medium text-foreground">{data.summary.areaName ?? 'Empresa'}</dd>
                  </div>
                </dl>
                {data.breadcrumbs.length > 1 && (
                  <nav aria-label="Caminho na estrutura" className="flex flex-wrap items-center gap-1 text-xs">
                    {data.breadcrumbs.map((crumb, index) => (
                      <span key={`${crumb.type}-${crumb.id}`} className="inline-flex items-center gap-1">
                        {index > 0 && <span aria-hidden="true" className="text-muted-foreground/50">›</span>}
                        {crumb.type === 'ORG_NODE' && !(crumb.id === data.summary.id && data.summary.type === 'ORG_NODE') ? (
                          <button type="button" className="text-primary hover:underline" onClick={() => navigateTo('ORG_NODE', crumb.id, crumb.label)}>
                            {crumb.label}
                          </button>
                        ) : (
                          <span className="text-muted-foreground">{crumb.label}</span>
                        )}
                      </span>
                    ))}
                  </nav>
                )}
                <div className="flex flex-wrap gap-2">
                  {data.summary.href && (
                    <Button size="sm" className="gap-1.5" onClick={() => openRecord(data.summary.href)}>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> Abrir registro
                    </Button>
                  )}
                  <Button size="sm" variant="outline" className="gap-1.5" onClick={copyLink} disabled={!data.summary.href}>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Copiar link
                  </Button>
                  <Button size="sm" variant="outline" className="gap-1.5" onClick={exportSheet} disabled={exporting}>
                    {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />}
                    Planilha
                  </Button>
                  {data.permissions.canManageLinks && (
                    <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setLinkOpen(true)}>
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Vincular
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>

          {data && (
            <div className="border-b border-border/70 bg-muted/30 px-5 py-3">
              <p className="mb-2 text-xs text-muted-foreground">
                {data.totals.all === 0
                  ? 'Nenhum registro ligado ainda.'
                  : `${data.totals.all} ${data.totals.all === 1 ? 'registro ligado' : 'registros ligados'} · ${data.totals.critical} de impacto alto · ${data.totals.manual} ${data.totals.manual === 1 ? 'vínculo manual' : 'vínculos manuais'}${data.totals.restricted ? ` · ${data.totals.restricted} com acesso restrito` : ''}`}
              </p>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Localizar nos vínculos" className="h-8 pl-8 text-xs" aria-label="Localizar nos vínculos" />
                </div>
                <div className="flex gap-1" role="group" aria-label="Filtrar vínculos">
                  {([['ALL', 'Todos'], ['CRITICAL', 'Impacto alto'], ['MANUAL', 'Manuais']] as const).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={filter === key}
                      onClick={() => setFilter(key)}
                      className={cn(
                        'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors',
                        filter === key ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground hover:bg-muted',
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
            {data && groups.length === 0 && (
              <p className="py-8 text-center text-sm text-muted-foreground">
                {data.totals.all === 0 ? 'Quando este registro for ligado a indicadores, planos, projetos ou processos, eles aparecem aqui.' : 'Nenhum vínculo corresponde ao filtro.'}
              </p>
            )}
            {groups.map((group) => {
              const isCollapsed = collapsed[group.type] ?? false;
              const panelId = `v360-group-${group.type}`;
              return (
                <section key={group.type} className="overflow-hidden rounded-lg border border-border bg-card">
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-muted/40"
                    aria-expanded={!isCollapsed}
                    aria-controls={panelId}
                    onClick={() => setCollapsed((current) => ({ ...current, [group.type]: !isCollapsed }))}
                  >
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {group.label} <span className="font-normal normal-case">({group.items.length})</span>
                    </span>
                    <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform', !isCollapsed && 'rotate-180')} aria-hidden="true" />
                  </button>
                  {!isCollapsed && (
                    <ul id={panelId} className="divide-y divide-border/70 border-t border-border/70">
                      {group.items.map((item) => (
                        <li key={`${item.linkId}`} className="flex items-start gap-3 px-3 py-2.5">
                          <div className="min-w-0 flex-1">
                            {item.restricted ? (
                              <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                                <Lock className="h-3.5 w-3.5" aria-hidden="true" /> {item.name}
                              </span>
                            ) : (
                              <button
                                type="button"
                                className="block w-full truncate text-left text-sm font-medium text-foreground hover:text-primary hover:underline"
                                onClick={() => navigateTo(item.type, item.id, item.name)}
                                title="Ver os vínculos deste registro"
                              >
                                {item.code ? <span className="mr-1 font-mono text-xs text-muted-foreground">{item.code}</span> : null}
                                {item.name}
                              </button>
                            )}
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              <span className="font-medium text-primary">{item.relationLabel}</span>
                              {item.responsibleName ? ` · ${item.responsibleName}` : ''}
                              {item.areaName && item.type !== 'ORG_NODE' ? ` · ${item.areaName}` : ''}
                              {item.mandatory ? ' · obrigatório' : ''}
                            </p>
                            {item.notes && <p className="mt-1 text-[11px] italic text-muted-foreground">{item.notes}</p>}
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1.5">
                            {!item.restricted && <TonePill tone={item.tone} label={item.statusLabel} />}
                            <div className="flex items-center gap-1">
                              {item.origin === 'MANUAL' && (
                                <span className="rounded border border-border px-1 text-[10px] font-semibold uppercase text-muted-foreground">Manual</span>
                              )}
                              {!item.restricted && item.href && (
                                <Button variant="ghost" size="icon" className="h-7 w-7" asChild>
                                  <Link href={item.href} onClick={() => close()} aria-label={`Abrir ${item.typeLabel.toLowerCase()} ${item.name}`}>
                                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                  </Link>
                                </Button>
                              )}
                              {!item.restricted && item.origin === 'MANUAL' && data?.permissions.canManageLinks && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-destructive hover:bg-destructive/10"
                                  onClick={() => setRemoving(item)}
                                  aria-label="Remover vínculo manual"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </Button>
                              )}
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  {!isCollapsed && group.truncated && (
                    <p className="border-t border-border/70 px-3 py-2 text-[11px] text-muted-foreground">Mostrando os 30 mais recentes. A lista completa está no módulo.</p>
                  )}
                </section>
              );
            })}
          </div>
        </SheetContent>
      </Sheet>

      {data && entityType && entityId && (
        <LinkDialog
          open={linkOpen}
          onOpenChange={setLinkOpen}
          source={{ type: entityType, id: entityId }}
          onCreated={() => void queryClient.invalidateQueries({ queryKey: ['vision360-links'] })}
        />
      )}

      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Remover vínculo manual?"
        description={removing ? `O vínculo com "${removing.name}" deixa de aparecer na Visão 360°. Os registros não são alterados.` : undefined}
        confirmLabel="Remover vínculo"
        destructive
        onConfirm={async () => {
          if (removing) await removeLink.mutateAsync(removing.linkId);
        }}
      />
    </>
  );
}

function LinkDialog({
  open,
  onOpenChange,
  source,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  source: { type: string; id: string };
  onCreated: () => void;
}) {
  const [form, setForm] = useState(EMPTY_LINK);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(search), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!open) {
      setForm(EMPTY_LINK);
      setSearch('');
    }
  }, [open]);

  const results = useQuery<SearchResult[]>({
    queryKey: ['vision360-search', form.targetEntityType, debounced],
    queryFn: () => api<SearchResult[]>(`/vision360/search?type=${form.targetEntityType}&q=${encodeURIComponent(debounced)}`),
    enabled: open && !form.targetEntityId,
    staleTime: 10_000,
  });

  const create = useMutation({
    mutationFn: () =>
      api('/vision360/links', {
        method: 'POST',
        json: {
          sourceEntityType: source.type,
          sourceEntityId: source.id,
          targetEntityType: form.targetEntityType,
          targetEntityId: form.targetEntityId,
          relationshipType: form.relationshipType,
          criticality: form.criticality,
          isMandatory: form.isMandatory,
          notes: form.notes.trim() || null,
        },
      }),
    onSuccess: () => {
      toast.success('Vínculo criado.');
      onCreated();
      onOpenChange(false);
    },
    onError: (error: Error) => toast.error(error.message || 'Não foi possível criar o vínculo.'),
  });

  const selectClass = 'w-full rounded-md border border-input bg-background px-3 py-2 text-sm';
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Vincular a outro registro</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label htmlFor="v360-type">Tipo de registro</Label>
            <select
              id="v360-type"
              className={selectClass}
              value={form.targetEntityType}
              onChange={(event) => setForm({ ...form, targetEntityType: event.target.value as Entity360Type, targetEntityId: '', targetName: '' })}
            >
              {LINKABLE_TYPES.map((type) => (
                <option key={type} value={type}>{ENTITY_360[type].label}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="v360-target">Registro</Label>
            {form.targetEntityId ? (
              <div className="flex items-center justify-between rounded-md border bg-muted/30 px-3 py-2 text-sm">
                <span className="truncate font-medium">{form.targetName}</span>
                <button type="button" onClick={() => setForm({ ...form, targetEntityId: '', targetName: '' })} aria-label="Trocar registro" className="text-muted-foreground hover:text-destructive">
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input id="v360-target" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nome ou código" className="pl-8" autoComplete="off" />
                </div>
                <div className="max-h-48 overflow-y-auto rounded-md border" role="listbox" aria-label="Resultados">
                  {results.isFetching && <p className="px-3 py-2 text-xs text-muted-foreground">Buscando…</p>}
                  {!results.isFetching && (results.data ?? []).length === 0 && <p className="px-3 py-2 text-xs text-muted-foreground">Nenhum registro encontrado.</p>}
                  {(results.data ?? []).filter((item) => !(item.id === source.id && form.targetEntityType === source.type)).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={false}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-muted"
                      onClick={() => setForm({ ...form, targetEntityId: item.id, targetName: item.name })}
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{item.name}</span>
                        <span className="block text-[11px] text-muted-foreground">{[item.code, item.areaName].filter(Boolean).join(' · ')}</span>
                      </span>
                      <TonePill tone={item.tone} label={item.statusLabel} />
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="v360-relation">Tipo de vínculo</Label>
              <select id="v360-relation" className={selectClass} value={form.relationshipType} onChange={(event) => setForm({ ...form, relationshipType: event.target.value })}>
                {Object.entries(RELATION_360_TYPES).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="v360-criticality">Impacto</Label>
              <select id="v360-criticality" className={selectClass} value={form.criticality} onChange={(event) => setForm({ ...form, criticality: event.target.value as Criticality360 })}>
                {Object.entries(CRITICALITY_360_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4" checked={form.isMandatory} onChange={(event) => setForm({ ...form, isMandatory: event.target.checked })} />
            Vínculo obrigatório (a mudança em um exige revisão do outro)
          </label>
          <div className="space-y-1.5">
            <Label htmlFor="v360-notes">Observação</Label>
            <Textarea id="v360-notes" rows={3} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} placeholder="Por que estes registros estão ligados" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button disabled={!form.targetEntityId || create.isPending} onClick={() => create.mutate()}>
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : 'Vincular'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
