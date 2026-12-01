'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowUpRight, Download, Share2 } from 'lucide-react';
import Link from 'next/link';
import { exportNodeToPng } from '@/lib/export-image';
import { SecondarySection } from '@/components/platform/secondary-section';
import { PageHeader } from '@/components/shell/page-header';
import { Button } from '@/components/ui/button';

import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { KeyMessageCard, areaKeyMessageQueryKey, useAreaKeyMessage } from '@/components/platform/key-message-card';
import { ProcessDashboard } from '@/components/processes/process-dashboard';
import { Area360Panel } from '@/components/connected/area-360-panel';
import { Vision360Button } from '@/components/connected/vision360-button';
import { api } from '@/lib/api';
import { cn, formatNumber } from '@/lib/utils';

interface OrgNodeOption {
  id: string;
  parentId: string | null;
  name: string;
  code: string | null;
  type: string;
  _count?: { children: number; indicatorsOwned: number };
}

interface IndicatorRow {
  id: string;
  name: string;
  code: string | null;
  unit: string;
  unitLabel: string | null;
  direction: string;
  ownerNode: { id: string; name: string; type: string; parentId: string | null };
  /** O indicador é de outra área e aparece aqui por compartilhamento. */
  shared?: boolean;
  ownerAreaName?: string | null;
  currentTarget: { target: number; lowerBound: number | null; upperBound: number | null } | null;
  last: {
    value: number;
    light: string;
    attainment: number | null;
    deviationPct: number | null;
  } | null;
}

const PLACEHOLDER_CARDS = 8;

const MONTH_NAMES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

// Últimos 12 meses (mais recente primeiro) para o seletor de mês do Painel Executivo.
function recentMonthOptions(): { value: string; label: string }[] {
  const now = new Date();
  const options: { value: string; label: string }[] = [];
  for (let i = 0; i < 12; i += 1) {
    const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    options.push({ value, label: `${MONTH_NAMES[date.getMonth()]}/${String(date.getFullYear()).slice(2)}` });
  }
  return options;
}

const LIGHT_DOT: Record<string, string> = {
  GREEN: 'bg-emerald-700',
  YELLOW: 'bg-amber-500',
  RED: 'bg-red-700 status-red-pulse',
  GRAY: 'bg-slate-400',
};

const LIGHT_TEXT: Record<string, string> = {
  GREEN: 'Sem evento crítico',
  YELLOW: 'Atenção preventiva',
  RED: 'Fora da rota',
  GRAY: 'Sem lançamento',
};

export default function VisualizationPage() {
  const orgNodes = useQuery<OrgNodeOption[]>({
    queryKey: ['visualization', 'orgnodes'],
    queryFn: () => api<OrgNodeOption[]>('/dashboard/areas'),
  });
  const queryClient = useQueryClient();
  const [selectedNodeId, setSelectedNodeId] = useState('');
  const [selectedMonth, setSelectedMonth] = useState('');
  const monthOptions = useMemo(() => recentMonthOptions(), []);
  const [conclusionDraft, setConclusionDraft] = useState('');
  const [conclusionOpen, setConclusionOpen] = useState(false);
  // Filtro Tipo de Indicador (vazio = todos). Sem trava: o usuário decide se vê
  // operacionais e/ou estratégicos no Painel Executivo.
  const [types, setTypes] = useState<string[]>([]);
  const toggleType = (value: string) =>
    setTypes((current) => (current.includes(value) ? current.filter((t) => t !== value) : [...current, value]));
  // Visão Mensal x Acumulado: define como o detalhe do indicador abre ao clicar no
  // card (valor do mês ou acumulado do ano).
  const [view, setView] = useState<'monthly' | 'cumulative'>('monthly');

  // Combobox mostra apenas as áreas-pai (que têm sub-áreas) — ex.: GOIASA, ADMINISTRAÇÃO, INDÚSTRIA, SSMA...
  const orderedNodes = useMemo(
    () => buildIndentedNodes((orgNodes.data ?? []).filter((node) => (node._count?.children ?? 0) > 0 || node.parentId === null)),
    [orgNodes.data],
  );

  useEffect(() => {
    if (!selectedNodeId && orderedNodes.length) {
      setSelectedNodeId(orderedNodes[0].id);
    }
  }, [orderedNodes, selectedNodeId]);

  const indicators = useQuery<IndicatorRow[]>({
    queryKey: ['visualization', 'indicators', selectedNodeId, types.join(','), selectedMonth, view],
    queryFn: () =>
      api<IndicatorRow[]>(
        `/dashboard/area-indicators?ownerNodeId=${encodeURIComponent(selectedNodeId)}${types.length ? `&types=${types.join(',')}` : ''}${selectedMonth ? `&periodRef=${selectedMonth}` : ''}${view === 'cumulative' ? '&mode=cumulative' : ''}`,
      ),
    enabled: Boolean(selectedNodeId),
  });
  const conclusionQuery = useAreaKeyMessage(selectedNodeId);
  const saveConclusionMutation = useMutation({
    mutationFn: (conclusion: string) =>
      api(`/dashboard/area-conclusion?ownerNodeId=${encodeURIComponent(selectedNodeId)}`, {
        method: 'PATCH',
        json: { conclusion },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: areaKeyMessageQueryKey(selectedNodeId) });
      setConclusionOpen(false);
    },
  });

  const indicatorRows = indicators.data ?? [];
  const selectedNode = orderedNodes.find((node) => node.id === selectedNodeId);
  // Mostra TODOS os indicadores da área (sem limite); PLACEHOLDER_CARDS serve só ao skeleton de carregamento.
  const visibleCards = indicatorRows;
  const conclusion = conclusionQuery.data?.conclusion ?? '';

  // Exportação em imagem (para apresentações): cards + leitura executiva + mensagem-chave.
  const exportRef = useRef<HTMLElement | null>(null);
  const [exporting, setExporting] = useState(false);
  const exportPanel = async () => {
    setExporting(true);
    const areaSlug = (selectedNode?.name ?? 'area').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-');
    const ok = await exportNodeToPng(exportRef.current, `painel-executivo-${areaSlug}-${selectedMonth || 'recente'}`, {
      backgroundColor: '#ffffff',
    });
    setExporting(false);
    if (ok) toast.success('Imagem do painel exportada');
    else toast.error('Não foi possível exportar a imagem');
  };

  const openConclusionEditor = () => {
    setConclusionDraft(conclusion);
    setConclusionOpen(true);
  };

  const saveConclusion = () => {
    const clean = conclusionDraft.trim();
    saveConclusionMutation.mutate(clean);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Painel Executivo"
        description="Compare resultados com as metas e acompanhe as prioridades da área."
        actions={
        <div className="flex flex-wrap items-center gap-2">
        <Vision360Button type="ORG_NODE" id={selectedNodeId} label="Visão 360° da área" size="default" />
        <Button type="button" variant="outline" className="gap-2" onClick={exportPanel} disabled={exporting || indicators.isLoading || !selectedNodeId}>
          <Download className="h-4 w-4" />
          {exporting ? 'Exportando...' : 'Exportar imagem'}
        </Button>
        </div>
        }
      >
        <div className="panel grid min-w-0 gap-3 p-3.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,1.3fr)]">
          <div className="min-w-0">
            <Label htmlFor="area-select" className="mb-1.5 block text-xs font-medium">
              Área
            </Label>
            <NativeSelect
              id="area-select"
              value={selectedNodeId}
              onChange={(event) => setSelectedNodeId(event.target.value)}
              className="h-10 w-full"
            >
              {orderedNodes.length === 0 && <option value="">Nenhuma área cadastrada</option>}
              {orderedNodes.map((node) => (
                <option key={node.id} value={node.id}>
                  {`${'\u00A0'.repeat(node.depth * 4)}${node.name}`}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="min-w-0">
            <Label htmlFor="month-select" className="mb-1.5 block text-xs font-medium">
              Mês
            </Label>
            <NativeSelect
              id="month-select"
              value={selectedMonth}
              onChange={(event) => setSelectedMonth(event.target.value)}
              className="h-10 w-full"
            >
              <option value="">Mais recente</option>
              {monthOptions.map((month) => (
                <option key={month.value} value={month.value}>{month.label}</option>
              ))}
            </NativeSelect>
          </div>

          <fieldset className="min-w-0">
            <legend className="mb-1.5 text-xs font-medium">Tipo de indicador</legend>
            <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1">
              {([['OPERATIONAL', 'Operacional'], ['STRATEGIC', 'Estratégico']] as const).map(([key, label]) => (
                <label key={key} className="flex cursor-pointer items-center gap-1.5 text-[13px]">
                  <input type="checkbox" className="size-4 accent-indigo-700" checked={types.includes(key)} onChange={() => toggleType(key)} />{label}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="min-w-0">
            <legend className="mb-1.5 text-xs font-medium">Período do resultado</legend>
            <div className="flex w-fit max-w-full flex-wrap items-center gap-0.5 rounded-lg bg-muted p-1">
              {([['monthly', 'Mensal'], ['cumulative', 'Acumulado']] as const).map(([key, label]) => (
                <label key={key} className="cursor-pointer">
                  <input type="radio" name="executive-view" className="peer sr-only" checked={view === key} onChange={() => setView(key)} />
                  <span className="block rounded-md px-2.5 py-1.5 text-xs font-medium text-muted-foreground peer-checked:bg-card peer-checked:text-foreground peer-checked:shadow-sm peer-focus-visible:ring-2 peer-focus-visible:ring-ring">{label}</span>
                </label>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              {view === 'cumulative' ? 'Média acumulada do ano' : 'Valor do mês selecionado'}
            </p>
          </fieldset>
        </div>
      </PageHeader>

      <section ref={exportRef} aria-label="Resultados da área" className="grid gap-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {indicators.isLoading ? (
            Array.from({ length: PLACEHOLDER_CARDS }).map((_, index) => <ExecutiveIndicatorSkeleton key={`loading-${index}`} />)
          ) : visibleCards.length === 0 ? (
            <ExecutiveIndicatorEmptyState />
          ) : (
            visibleCards.map((indicator) => (
              <ExecutiveIndicatorCard key={indicator.id} indicator={indicator} periodRef={selectedMonth} view={view} />
            ))
          )}
        </div>

        <KeyMessageCard message={conclusion} onEdit={openConclusionEditor} editDisabled={!selectedNodeId} />
        <Area360Panel ownerNodeId={selectedNodeId} />
        <SecondarySection title="Entender os faróis">
          <div className="grid gap-3 sm:grid-cols-3">
            <ExecutiveReadItem color="bg-status-green" title="Dentro da meta" text="Manter rotina, registrar aprendizado e padronizar boas práticas." />
            <ExecutiveReadItem color="bg-status-yellow" title="Atenção" text="Checar tendência, risco de virada e contramedidas preventivas." />
            <ExecutiveReadItem color="bg-status-red" title="Crítico" text="Exigir causa, responsável, prazo e decisão do fórum executivo." />
          </div>
        </SecondarySection>
      </section>
      <ProcessDashboard defaultCollapsed />

      <Dialog open={conclusionOpen} onOpenChange={setConclusionOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Conclusão executiva da área</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="executive-conclusion">Mensagem-chave do mês</Label>
            <Textarea
              id="executive-conclusion"
              rows={5}
              value={conclusionDraft}
              onChange={(event) => setConclusionDraft(event.target.value)}
              placeholder="Resultado geral, maior risco e decisão necessária."
            />
            <p className="text-xs text-muted-foreground">
              Área selecionada: {selectedNode?.name ?? 'nenhuma área selecionada'}
            </p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConclusionOpen(false)}>
              Cancelar
            </Button>
            <Button type="button" onClick={saveConclusion} disabled={saveConclusionMutation.isPending}>
              {saveConclusionMutation.isPending ? 'Salvando...' : 'Salvar conclusão'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ExecutiveIndicatorCard({
  indicator,
  periodRef,
  view,
}: {
  indicator: IndicatorRow;
  periodRef?: string;
  view?: 'monthly' | 'cumulative';
}) {
  const light = indicator.last?.light ?? 'GRAY';
  const targetText = formatTarget(indicator);
  const valueText = formatNumber(indicator.last?.value, { maximumFractionDigits: 2 });
  const unitText = displayUnit(indicator.unitLabel || indicator.unit);
  // Leva o mês e a visão escolhidos no painel para o detalhe, para tratar os
  // desvios daquele mês mesmo que o mês vigente já tenha sido alimentado.
  const params = new URLSearchParams();
  if (periodRef) params.set('periodRef', periodRef);
  if (view) params.set('view', view);
  const href = `/indicators/${indicator.id}${params.toString() ? `?${params.toString()}` : ''}`;
  return (
    <Link
      href={href}
      className="panel-hover group relative flex min-h-[178px] min-w-0 flex-col overflow-hidden rounded-2xl border bg-card p-4 shadow-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      aria-label={`Abrir detalhe do indicador ${indicator.name}`}
    >
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="line-clamp-2 break-words text-sm font-semibold leading-snug text-foreground transition-colors group-hover:text-primary" title={indicator.name}>
            {indicator.name}
          </h2>
          {indicator.code && <div className="mt-1 truncate text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">{indicator.code}</div>}
          {indicator.shared && (
            <div
              className="mt-1.5 inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-muted/45 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
              title={`Indicador compartilhado — área dona: ${indicator.ownerAreaName ?? indicator.ownerNode?.name ?? '-'}`}
            >
              <Share2 className="h-3 w-3 shrink-0" />
              <span className="truncate">Compartilhado · {indicator.ownerAreaName ?? indicator.ownerNode?.name ?? '-'}</span>
            </div>
          )}
        </div>
        <ArrowUpRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-[hsl(var(--workspace-accent))]" />
      </div>

      <div className="mt-4 min-w-0">
        <div className="truncate text-[30px] font-semibold leading-none tabular-nums tracking-tight text-foreground" title={valueText}>
          {valueText}
        </div>
        <div className="mt-1 truncate text-xs font-medium text-muted-foreground">{unitText}</div>
      </div>

      <div className="mt-auto min-w-0 pt-4">
        <div className="truncate text-xs text-muted-foreground" title={`Meta: ${targetText}`}>
          Meta: <span className="font-medium text-foreground">{targetText}</span>
        </div>
        <div className="mt-2 inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-muted/45 px-2 py-1 text-[11px] font-medium text-foreground">
          <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', LIGHT_DOT[light] ?? LIGHT_DOT.GRAY)} />
          <span className="truncate">{LIGHT_TEXT[light] ?? LIGHT_TEXT.GRAY}</span>
        </div>
      </div>
    </Link>
  );
}

function ExecutiveIndicatorEmptyState() {
  return (
    <div className="panel flex min-h-[178px] items-center justify-center border-dashed p-6 text-center text-sm text-muted-foreground sm:col-span-2 xl:col-span-4">
      Nenhum indicador vinculado à área selecionada.
    </div>
  );
}

function ExecutiveIndicatorSkeleton() {
  return (
    <div className="panel min-h-[178px] animate-pulse p-4">
      <div className="h-4 w-3/4 rounded bg-muted" />
      <div className="mt-2 h-3 w-1/3 rounded bg-muted" />
      <div className="mt-7 h-8 w-1/2 rounded bg-muted" />
      <div className="mt-8 h-3 w-2/3 rounded bg-muted" />
      <div className="mt-3 h-6 w-24 rounded-full bg-muted" />
    </div>
  );
}

function ExecutiveReadItem({ color, title, text }: { color: string; title: string; text: string }) {
  return (
    <div className="min-w-0 rounded-md border border-border/70 bg-muted/25 p-3">
      <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', color)} />
        <span className="truncate">{title}</span>
      </div>
      <p className="mt-2 break-words text-xs leading-relaxed text-muted-foreground">{text}</p>
    </div>
  );
}

function formatTarget(indicator: IndicatorRow) {
  const unit = unitSuffix(indicator.unitLabel || indicator.unit || '');
  const lower = indicator.currentTarget?.lowerBound;
  const upper = indicator.currentTarget?.upperBound;
  const target = indicator.currentTarget?.target;

  if (lower !== null && lower !== undefined && upper !== null && upper !== undefined) {
    return `${formatNumber(lower)} a ${formatNumber(upper)}${unit}`;
  }
  if (target === null || target === undefined) return '-';
  const prefix = indicator.direction === 'LOWER_BETTER' ? '<= ' : indicator.direction === 'HIGHER_BETTER' ? '>= ' : '= ';
  return `${prefix}${formatNumber(target)}${unit}`;
}

function displayUnit(unit: string | null | undefined) {
  const clean = unit?.trim();
  if (!clean || clean === 'un') return 'Resultado';
  const labels: Record<string, string> = {
    PERCENT: 'Percentual',
    CURRENCY: 'Moeda',
    QUANTITY: 'Quantidade',
    HOURS: 'Horas',
    DAYS: 'Dias',
    TONS: 'Toneladas',
    LITERS: 'Litros',
    INDEX: 'Índice',
    TEXT: 'Texto',
    CUSTOM: 'Personalizada',
  };
  return labels[clean.toUpperCase()] ?? clean;
}

function unitSuffix(unit: string) {
  const clean = unit.trim();
  if (!clean || clean === 'un') return '';
  const suffixes: Record<string, string> = {
    PERCENT: '%',
    CURRENCY: ' R$',
    QUANTITY: ' quantidade',
    HOURS: ' horas',
    DAYS: ' dias',
    TONS: ' toneladas',
    LITERS: ' litros',
    INDEX: ' índice',
  };
  return clean === '%' ? '%' : suffixes[clean.toUpperCase()] ?? ` ${clean}`;
}

function buildIndentedNodes(nodes: OrgNodeOption[]) {
  const children = new Map<string | null, OrgNodeOption[]>();
  for (const node of nodes) {
    const list = children.get(node.parentId) ?? [];
    list.push(node);
    children.set(node.parentId, list);
  }
  const sortByName = (items: OrgNodeOption[]) => [...items].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const output: Array<OrgNodeOption & { depth: number }> = [];

  const walk = (parentId: string | null, depth: number) => {
    for (const node of sortByName(children.get(parentId) ?? [])) {
      output.push({ ...node, depth });
      walk(node.id, depth + 1);
    }
  };

  walk(null, 0);
  const attached = new Set(output.map((node) => node.id));
  for (const node of sortByName(nodes.filter((item) => !attached.has(item.id)))) {
    output.push({ ...node, depth: 0 });
  }
  return output;
}
