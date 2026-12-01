'use client';
import { formatQuantity, isProductModuleActive } from '@g360/shared';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, AtSign, Bookmark, CalendarDays, CheckCircle2, CheckSquare, Clock3, Columns3, EyeOff, FileText, FileWarning, Inbox, LayoutList, Megaphone, MessageSquare, Pin, Plus, RefreshCw, Search, ShieldAlert, SlidersHorizontal, Sparkles, Table2, Target, Stamp, ThumbsDown, ThumbsUp, UserPlus, Users, Workflow, Star, BarChart3, Clock, Goal, GanttChartSquare, Waypoints, BadgeCheck, PencilLine } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { NativeSelect } from '@/components/ui/select';
import { useAuth } from '@/components/auth/auth-provider';
import { useVision360 } from '@/components/ui/vision360-context';
import { PageHeader } from '@/components/shell/page-header';
import { MetricCard } from '@/components/platform/metric-card';
import { SecondarySection } from '@/components/platform/secondary-section';
import { api } from '@/lib/api';
import { cn, formatDate } from '@/lib/utils';

interface WorkItem {
  id: string;
  itemType: string;
  title: string;
  summary?: string | null;
  status: string;
  priority: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'INFO';
  priorityReason?: string | null;
  criticality?: string | null;
  dueAt?: string | null;
  overdueDays: number;
  slaStatus?: string | null;
  sourceModule: string;
  sourceEntityType: string;
  sourceEntityId: string;
  workflowInstanceId?: string | null;
  requiresDecision: boolean;
  isBlocking?: boolean;
  recommendedAction?: string | null;
  availableActions?: Array<{ key: string; label: string; kind?: string; inline?: boolean; requiresJustification?: boolean; href?: string | null }> | null;
  contextData?: { delegatedFromName?: string; delegationReason?: string } | null;
  isDelegated?: boolean;
  delegatedFromUserId?: string | null;
  isFollowed?: boolean;
  isPinned?: boolean;
  followedAt?: string | null;
  pinnedAt?: string | null;
}
interface Summary {
  pending: number; overdue: number; dueToday: number; approvals: number;
  indicatorsOffTarget: number; risksCritical: number; documentsToReview: number;
  trainingsPending: number; meetingsToday: number; unreadMessages: number;
}

const TYPE_META: Record<string, { label: string; icon: typeof Inbox }> = {
  TASK: { label: 'Tarefa', icon: CheckSquare },
  OVERDUE_ACTION: { label: 'Ação atrasada', icon: AlertTriangle },
  WORKFLOW_TASK: { label: 'Tarefa de fluxo', icon: Workflow },
  APPROVAL: { label: 'Aprovação', icon: Stamp },
  DOCUMENT_REVIEW: { label: 'Documento', icon: FileText },
  DOCUMENT_READ: { label: 'Leitura obrigatória', icon: FileText },
  PROCESS_REVIEW: { label: 'Revisão de processo', icon: Workflow },
  DOCUMENT_EDIT_APPROVAL: { label: 'Liberar documento', icon: FileText },
  DOCUMENT_EDIT: { label: 'Editar documento', icon: FileText },
  RISK_CRITICAL: { label: 'Risco', icon: ShieldAlert },
  MEETING: { label: 'Reunião', icon: CalendarDays },
  NONCONFORMITY: { label: 'Não conformidade', icon: FileWarning },
  INDICATOR_OFF_TARGET: { label: 'Indicador', icon: Target },
  INDICATOR_FEED: { label: 'Lançar resultado', icon: PencilLine },
  DEVIATION: { label: 'Desvio', icon: AlertTriangle },
  EFFECTIVENESS_CHECK: { label: 'Eficácia', icon: BadgeCheck },
  OKR_CHECKIN: { label: 'Check-in de OKR', icon: Goal },
  MONTHLY_FOLLOW_UP: { label: 'Reunião Mensal', icon: CalendarDays },
  PROJECT_MILESTONE: { label: 'Marco de projeto', icon: GanttChartSquare },
  IMPACT_REVIEW: { label: 'Revisão de impacto', icon: Waypoints },
  COMMUNICATION_UNREAD: { label: 'Comunicado', icon: Megaphone },
  SECURITY_INCIDENT: { label: 'Ocorrência', icon: ShieldAlert },
  ALERT: { label: 'Alerta', icon: AlertTriangle },
  MESSAGE: { label: 'Mensagem', icon: MessageSquare },
  MENTION: { label: 'Menção', icon: AtSign },
};
const PRIORITY_META: Record<string, { label: string; cls: string }> = {
  CRITICAL: { label: 'Crítica', cls: 'bg-rose-100 text-rose-700' },
  HIGH: { label: 'Alta', cls: 'bg-orange-100 text-orange-700' },
  MEDIUM: { label: 'Média', cls: 'bg-amber-100 text-amber-700' },
  LOW: { label: 'Baixa', cls: 'bg-emerald-100 text-emerald-700' },
  INFO: { label: 'Info', cls: 'bg-sky-100 text-sky-700' },
};
const VISION360_TYPE: Record<string, string> = {
  ACTION_PLAN: 'ACTION_PLAN', DOCUMENT: 'DOCUMENT', RISK_REGISTER: 'RISK',
  NON_CONFORMITY: 'NON_CONFORMITY', MEETING: 'MEETING', INDICATOR: 'INDICATOR',
  DEVIATION: 'DEVIATION', OKR_OBJECTIVE: 'OKR_OBJECTIVE', PROCESS: 'PROCESS',
};
const TABS = [
  { key: 'overview', label: 'Visão geral' },
  { key: 'priorities', label: 'Prioridades' },
  { key: 'today', label: 'Hoje' },
  { key: 'pending', label: 'Pendentes' },
  ...(isProductModuleActive('automations') ? [{ key: 'approvals', label: 'Aprovações' }] : []),
  { key: 'overdue', label: 'Atrasados' },
  { key: 'upcoming', label: 'Próximos prazos' },
];

const EXTRA_TABS = [
  { key: 'delegated', label: 'Delegados' },
  { key: 'following', label: 'Acompanhando' },
  { key: 'pinned', label: 'Fixados' },
];

interface DelegationUser { id: string; name: string; email: string; jobTitle?: string | null }
interface DelegationPayload {
  given: Array<{ id: string; status: string; startsAt: string; endsAt?: string | null; reason?: string | null; delegate: { id: string; name: string; email: string } }>;
  received: Array<{ id: string; status: string; startsAt: string; endsAt?: string | null; reason?: string | null; delegator: { id: string; name: string; email: string } }>;
  users: {
    scope: 'managed' | 'company' | 'none';
    team: DelegationUser[];
    others: DelegationUser[];
    users: DelegationUser[];
  };
}

interface AssistantResult {
  enabled: boolean;
  disclaimer: string;
  generatedAt: string;
  summary: string | null;
  recommendations: Array<{ key: string; severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'INFO'; title: string; explanation: string; suggestion: string; relatedItemIds?: string[]; pattern?: string }>;
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Bom dia';
  if (h < 18) return 'Boa tarde';
  return 'Boa noite';
}

function formatTodayDate(compact = false) {
  const d = new Date();
  if (compact) return d.toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' });
  const options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' };
  const dateStr = d.toLocaleDateString('pt-BR', options);
  const weekday = d.toLocaleDateString('pt-BR', { weekday: 'long' });
  const capitalizedWeekday = weekday.charAt(0).toUpperCase() + weekday.slice(1);
  return `${dateStr}  |  ${capitalizedWeekday}`;
}

const CARD_META: Record<string, { icon: typeof CheckSquare; iconColor: string }> = {
  pending: { icon: CheckSquare, iconColor: 'text-blue-500 bg-blue-50' },
  overdue: { icon: Clock, iconColor: 'text-red-500 bg-red-50' },
  today: { icon: CalendarDays, iconColor: 'text-orange-500 bg-orange-50' },
  approvals: { icon: Stamp, iconColor: 'text-purple-500 bg-purple-50' },
  indicators: { icon: Target, iconColor: 'text-cyan-500 bg-cyan-50' },
  risksCritical: { icon: AlertTriangle, iconColor: 'text-amber-500 bg-amber-50' },
  documentsToReview: { icon: FileText, iconColor: 'text-blue-600 bg-blue-50' },
  meetingsToday: { icon: Users, iconColor: 'text-green-500 bg-green-50' },
};

function shortDue(it: WorkItem) {
  if (it.overdueDays > 0) return `Atrasado ${it.overdueDays}d`;
  if (!it.dueAt) return '';
  const d = new Date(it.dueAt);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Hoje';
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (d.toDateString() === tomorrow.toDateString()) return 'Amanhã';
  return formatDate(it.dueAt);
}

function timeLabel(iso: string) {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function ItemRow({ it, onClick }: { it: WorkItem; onClick: () => void }) {
  const prio = PRIORITY_META[it.priority] ?? PRIORITY_META.MEDIUM;
  const due = shortDue(it);
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/25 p-3 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="min-w-0 flex-[1_1_9rem]">
        <div className="break-words text-[13px] font-semibold">{it.title}</div>
        {it.summary && <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{it.summary}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-bold', prio.cls)}>{prio.label}</span>
        {due && <span className="whitespace-nowrap text-[11px] font-medium text-muted-foreground">{due}</span>}
      </div>
    </button>
  );
}

function PanelEmpty({ children }: { children: string }) {
  return <div className="rounded-xl bg-muted/45 px-3 py-5 text-center text-xs leading-relaxed text-muted-foreground">{children}</div>;
}

export default function MeuDiaPage() {
  const { user } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const vision = useVision360();

  const [tab, setTab] = useState('overview');
  const [typeFilter, setTypeFilter] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [actOn, setActOn] = useState<WorkItem | null>(null);
  const [view, setView] = useState<'list' | 'table' | 'kanban' | 'calendar' | 'timeline'>('list');
  const [compact, setCompact] = useState(false);
  const [hiddenCards, setHiddenCards] = useState<string[]>([]);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [delegationsOpen, setDelegationsOpen] = useState(false);
  const prefsInit = useRef(false);

  const overview = useQuery<{ summary: Summary; isManager: boolean; items?: WorkItem[] }>({ queryKey: ['my-day', 'overview'], queryFn: () => api('/my-day') });
  const itemsQuery = useQuery<{ rows: WorkItem[]; total: number }>({
    queryKey: ['my-day', 'items', tab, typeFilter, q],
    queryFn: () => api(`/my-day/items?tab=${tab}${typeFilter ? `&itemType=${typeFilter}` : ''}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`),
  });

  const refresh = useMutation({
    mutationFn: () => api('/my-day/refresh', { method: 'POST' }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['my-day'] }); toast.success('Atualizado'); },
  });

  const prefs = useQuery<any>({ queryKey: ['my-day', 'preferences'], queryFn: () => api('/my-day/preferences') });
  const savedFilters = useQuery<any[]>({ queryKey: ['my-day', 'saved-filters'], queryFn: () => api('/my-day/saved-filters') });
  const delegations = useQuery<DelegationPayload>({ queryKey: ['my-day', 'delegations'], queryFn: () => api('/my-day/delegations'), enabled: delegationsOpen });
  const assistant = useQuery<AssistantResult>({ queryKey: ['my-day', 'assistant'], queryFn: () => api('/my-day/assistant') });

  // Paineis da Visao geral: reusam o endpoint real /my-day/items (sem dados ficticios).
  const onOverview = tab === 'overview';
  const panelApprovals = useQuery<{ rows: WorkItem[] }>({ queryKey: ['my-day', 'panel', 'approvals'], queryFn: () => api('/my-day/items?tab=approvals&pageSize=4'), enabled: onOverview && isProductModuleActive('automations') });
  const panelMeetings = useQuery<{ rows: WorkItem[] }>({ queryKey: ['my-day', 'panel', 'meetings'], queryFn: () => api('/my-day/items?itemType=MEETING&pageSize=4'), enabled: onOverview });
  const panelRisks = useQuery<{ rows: WorkItem[] }>({ queryKey: ['my-day', 'panel', 'risks'], queryFn: () => api('/my-day/items?itemType=RISK_CRITICAL&pageSize=4'), enabled: onOverview && isProductModuleActive('risks') });
  const panelDocs = useQuery<{ rows: WorkItem[] }>({ queryKey: ['my-day', 'panel', 'docs'], queryFn: () => api('/my-day/items?itemType=DOCUMENTS&pageSize=4'), enabled: onOverview && isProductModuleActive('documents') });
  const panelIndicators = useQuery<{ rows: WorkItem[] }>({ queryKey: ['my-day', 'panel', 'indicators'], queryFn: () => api('/my-day/items?itemType=INDICATOR_OFF_TARGET&pageSize=4'), enabled: onOverview });
  const panelFollowing = useQuery<{ rows: WorkItem[] }>({ queryKey: ['my-day', 'panel', 'following'], queryFn: () => api('/my-day/items?tab=following&pageSize=4'), enabled: onOverview });

  useEffect(() => {
    if (prefsInit.current || !prefs.data) return;
    prefsInit.current = true;
    if (['table', 'kanban', 'list', 'calendar', 'timeline'].includes(prefs.data.defaultView)) setView(prefs.data.defaultView);
    if (prefs.data.compactMode) setCompact(true);
    const hidden = prefs.data.visibleWidgets?.hidden;
    if (Array.isArray(hidden)) setHiddenCards(hidden);
  }, [prefs.data]);

  const savePrefs = useMutation({
    mutationFn: (patch: any) => api('/my-day/preferences', { method: 'PUT', json: patch }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['my-day', 'preferences'] }); setPrefsOpen(false); toast.success('Preferências salvas'); },
  });
  const addFilter = useMutation({
    mutationFn: (body: any) => api('/my-day/saved-filters', { method: 'POST', json: body }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['my-day', 'saved-filters'] }); setSaveOpen(false); toast.success('Filtro salvo'); },
  });
  const delFilter = useMutation({
    mutationFn: (id: string) => api(`/my-day/saved-filters/${id}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['my-day', 'saved-filters'] }),
  });
  const followMut = useMutation({
    mutationFn: ({ id, pinned }: { id: string; pinned: boolean }) => api(`/my-day/items/${id}/follow`, { method: 'POST', json: { pinned } }),
    onSuccess: () => { invalidate(); toast.success('Acompanhamento atualizado'); },
    onError: (e: any) => toast.error(e?.message ?? 'Falha ao acompanhar item'),
  });
  const unfollowMut = useMutation({
    mutationFn: (id: string) => api(`/my-day/items/${id}/follow`, { method: 'DELETE' }),
    onSuccess: () => { invalidate(); toast.success('Item removido do acompanhamento'); },
    onError: (e: any) => toast.error(e?.message ?? 'Falha ao remover acompanhamento'),
  });
  const createDelegation = useMutation({
    mutationFn: (body: any) => api('/my-day/delegations', { method: 'POST', json: body }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['my-day', 'delegations'] }); toast.success('Delegação criada'); },
    onError: (e: any) => toast.error(e?.message ?? 'Falha ao criar delegação'),
  });
  const revokeDelegation = useMutation({
    mutationFn: (id: string) => api(`/my-day/delegations/${id}`, { method: 'DELETE' }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['my-day', 'delegations'] }); invalidate(); toast.success('Delegação encerrada'); },
    onError: (e: any) => toast.error(e?.message ?? 'Falha ao encerrar delegação'),
  });
  const hideRecommendation = useMutation({
    mutationFn: (key: string) => api(`/my-day/assistant/${encodeURIComponent(key)}/hide`, { method: 'POST' }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['my-day', 'assistant'] }); toast.success('Recomendação ocultada'); },
  });
  const feedbackRecommendation = useMutation({
    mutationFn: ({ key, helpful }: { key: string; helpful: boolean }) => api(`/my-day/assistant/${encodeURIComponent(key)}/feedback`, { method: 'POST', json: { helpful } }),
    onSuccess: () => toast.success('Retorno registrado'),
  });

  function applyFilter(f: any) {
    if (f.view) setView(f.view);
    setTab(f.tab || 'priorities');
    setTypeFilter(f.itemType || null);
    setQ(f.q || '');
  }

  function invalidate() { void qc.invalidateQueries({ queryKey: ['my-day'] }); }
  function toggleFollow(it: WorkItem) {
    if (user?.isDemo) { toast.info('A demonstração permite somente consulta.'); return; }
    if (it.isFollowed && !it.isPinned) unfollowMut.mutate(it.id);
    else followMut.mutate({ id: it.id, pinned: false });
  }
  function togglePin(it: WorkItem) {
    if (user?.isDemo) { toast.info('A demonstração permite somente consulta.'); return; }
    followMut.mutate({ id: it.id, pinned: !it.isPinned });
  }
  function openItem(it: WorkItem) {
    const href = it.availableActions?.find((a) => a.key === 'open')?.href;
    if (href) router.push(href);
  }
  function inspectItem(it: WorkItem) {
    if (user?.isDemo) openItem(it);
    else setActOn(it);
  }
  function openVision(it: WorkItem) {
    const t = VISION360_TYPE[it.sourceEntityType];
    if (t) vision.open(t, it.sourceEntityId);
    else toast.info('Visão 360° indisponível para este tipo de item');
  }
  function pickCard(type: 'pending' | 'overdue' | 'today' | 'approvals' | 'indicators' | 'risksCritical' | 'documentsToReview' | 'meetingsToday') {
    setTypeFilter(null);
    if (type === 'pending') setTab('pending');
    else if (type === 'overdue') setTab('overdue');
    else if (type === 'today') setTab('today');
    else if (type === 'approvals') { setTab('priorities'); setTypeFilter('APPROVAL'); }
    else if (type === 'indicators') { setTab('priorities'); setTypeFilter('INDICATOR_OFF_TARGET'); }
    else if (type === 'risksCritical') { setTab('priorities'); setTypeFilter('RISK_CRITICAL'); }
    else if (type === 'documentsToReview') { setTab('priorities'); setTypeFilter('DOCUMENTS'); }
    else if (type === 'meetingsToday') { setTab('priorities'); setTypeFilter('MEETING'); }
  }

  const s = overview.data?.summary;
  const isManager = overview.data?.isManager;
  const priorities = overview.data?.items ?? [];
  const cards = useMemo(() => ([
    { key: 'pending', label: 'Pendentes', value: s?.pending ?? 0, cls: 'text-slate-700' },
    { key: 'overdue', label: 'Vencidos', value: s?.overdue ?? 0, cls: 'text-rose-600' },
    { key: 'today', label: 'Vencendo hoje', value: s?.dueToday ?? 0, cls: 'text-amber-600' },
    { key: 'approvals', label: 'Aprovações', value: s?.approvals ?? 0, cls: 'text-indigo-600' },
    { key: 'indicators', label: 'Indicadores', value: s?.indicatorsOffTarget ?? 0, cls: 'text-fuchsia-600' },
    { key: 'risksCritical', label: 'Riscos críticos', value: s?.risksCritical ?? 0, cls: 'text-orange-600' },
    { key: 'documentsToReview', label: 'Documentos', value: s?.documentsToReview ?? 0, cls: 'text-sky-600' },
    { key: 'meetingsToday', label: 'Reuniões hoje', value: s?.meetingsToday ?? 0, cls: 'text-emerald-600' },
  ] as const).filter((card) => !['approvals', 'risksCritical', 'documentsToReview'].includes(card.key)), [s]);

  const rows = itemsQuery.data?.rows ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Meu Dia"
        highlight={onOverview}
        title={greeting() + ', ' + (user?.name?.split(' ')[0] ?? 'bem-vindo') + '!'}
        description={onOverview
          ? ((s?.overdue ?? 0) > 0
            ? `${formatQuantity(s?.overdue ?? 0, 'item vencido', 'itens vencidos')}. Veja o que precisa de atenção hoje.`
            : 'Veja suas prioridades e os próximos compromissos.')
          : (s?.pending ?? 0) > 0
            ? 'Você possui ' + formatQuantity(s?.pending ?? 0, 'item', 'itens') + ' para tratar — ' + formatQuantity(s?.overdue ?? 0, 'item vencido', 'itens vencidos') + '.'
            : 'Tudo em dia! Nenhuma pendência atribuída a você.'}
        actions={onOverview ? (
          <>
            <div className="flex items-center gap-2 rounded-xl border border-white/20 bg-white/8 px-3 py-2 text-xs font-medium text-indigo-50">
              <CalendarDays aria-hidden="true" className="size-4" />
              <span className="sm:hidden">{formatTodayDate(true)}</span>
              <span className="hidden sm:inline">{formatTodayDate()}</span>
            </div>
            {!user?.isDemo && (
              <Button variant="outline" size="sm" className="gap-2 rounded-xl border-white/20 bg-white/8 text-white hover:bg-white/15 hover:text-white" onClick={() => setPrefsOpen(true)}>
                <SlidersHorizontal aria-hidden="true" className="size-4" />Personalizar
              </Button>
            )}
          </>
        ) : (
          <>
            <div className="relative min-w-0 flex-1 sm:flex-none">
              <Search className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input className="h-9 w-full pl-8 sm:w-56" placeholder="Buscar nos meus itens..." value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            {isManager && <Button variant="outline" size="sm" onClick={() => router.push('/meu-dia/equipe')}><Users className="mr-2 h-4 w-4" />Equipe</Button>}
            <Button variant="outline" size="sm" disabled={user?.isDemo} onClick={() => setDelegationsOpen(true)}><UserPlus className="mr-2 h-4 w-4" />Delegações</Button>
            <Button variant="outline" size="sm" onClick={() => refresh.mutate()} disabled={user?.isDemo || refresh.isPending}><RefreshCw className={cn('mr-2 h-4 w-4', refresh.isPending && 'animate-spin')} />Atualizar</Button>
          </>
        )}
        summary={
          <div role="group" aria-label="Resumo do Meu Dia" className="grid auto-cols-[6.8rem] grid-flow-col snap-x snap-proximity gap-2.5 overflow-x-auto pb-1 sm:auto-cols-auto sm:grid-flow-row sm:grid-cols-3 sm:overflow-visible sm:pb-0 xl:grid-cols-5">
            {cards.filter((c) => !hiddenCards.includes(c.key)).map((c) => {
              const Icon = CARD_META[c.key]?.icon ?? CheckSquare;
              const tone = c.key === 'overdue' ? 'red' : c.key === 'today' ? 'yellow' : c.key === 'meetingsToday' ? 'green' : c.key === 'indicators' ? 'purple' : 'blue';
              return (
                <button key={c.key} type="button" onClick={() => pickCard(c.key as any)} className="min-w-0 snap-start rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                  <MetricCard compact title={c.label} value={c.value} tone={tone} icon={<Icon className="size-4" />} className="transition-colors hover:border-indigo-400/60 hover:bg-muted/40 max-sm:p-2.5" />
                </button>
              );
            })}
          </div>
        }
      />

      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b">
        <NativeSelect aria-label="Seção do Meu Dia" className="h-9 min-w-0 flex-1 sm:hidden" value={tab} onChange={(event) => { setTab(event.target.value); setTypeFilter(null); }}>
          <optgroup label="Prioridades e prazos">
            {TABS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </optgroup>
          <optgroup label="Acompanhamento">
            {EXTRA_TABS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </optgroup>
        </NativeSelect>
        <div role="group" aria-label="Períodos e prioridades" className="hidden min-w-0 flex-1 items-center gap-1 overflow-x-auto px-0.5 pt-0.5 sm:flex">
        {TABS.map((t) => (
          <button key={t.key} type="button"
            onClick={() => { setTab(t.key); setTypeFilter(null); }}
            aria-pressed={tab === t.key}
            className={cn('shrink-0 rounded-t-lg border-b-2 px-3 py-2.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
              tab === t.key ? 'border-[hsl(var(--workspace-accent))] text-[hsl(var(--workspace-accent))]' : 'border-transparent text-muted-foreground hover:bg-muted/70 hover:text-foreground')}>
            {t.label}
          </button>
        ))}
        </div>
        <NativeSelect aria-label="Mais visualizações do Meu Dia" className="hidden h-9 w-auto max-w-full sm:block" value={EXTRA_TABS.some((t) => t.key === tab) ? tab : ''} onChange={(event) => { if (event.target.value) { setTab(event.target.value); setTypeFilter(null); } }}>
          <option value="" disabled>Mais visualizações</option>
          {EXTRA_TABS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
        </NativeSelect>
        {typeFilter && (
          <span className="mb-2 inline-flex items-center gap-2 rounded-full bg-muted px-2.5 py-1 text-xs font-medium">
            {TYPE_META[typeFilter]?.label ?? typeFilter}
            <button type="button" className="rounded-full px-1 font-semibold focus-visible:ring-2 focus-visible:ring-ring" aria-label="Remover filtro de tipo" onClick={() => setTypeFilter(null)}>×</button>
          </span>
        )}
      </div>

      {!onOverview && (
        <div className="panel flex flex-wrap items-center justify-between gap-2 p-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
              <NativeSelect aria-label="Visualização dos meus itens" className="h-9 w-auto sm:hidden" value={view} onChange={(event) => setView(event.target.value as typeof view)}>
                <option value="list">Lista</option><option value="table">Tabela</option><option value="kanban">Kanban</option>
                <option value="calendar">Calendário</option><option value="timeline">Linha do tempo</option>
              </NativeSelect>
              <div role="group" aria-label="Visualização dos meus itens" className="hidden rounded-lg bg-muted p-1 sm:inline-flex">
                {([['list', LayoutList, 'Lista'], ['table', Table2, 'Tabela'], ['kanban', Columns3, 'Kanban'], ['calendar', CalendarDays, 'Calendário'], ['timeline', Clock3, 'Linha do tempo']] as const).map(([v, Ic, lbl]) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setView(v)}
                    aria-pressed={view === v}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                      view === v
                        ? 'bg-card text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <Ic className="h-3.5 w-3.5" />{lbl}
                  </button>
                ))}
              </div>
              {(savedFilters.data ?? []).length > 0 && (
                <NativeSelect aria-label="Filtros salvos" className="h-9 w-44 text-xs font-medium rounded-lg" value="" onChange={(e) => { const f = (savedFilters.data ?? []).find((x) => x.id === e.target.value); if (f) applyFilter(f); }}>
                  <option value="">Filtros salvos…</option>
                  {(savedFilters.data ?? []).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </NativeSelect>
              )}
              <Button variant="ghost" size="sm" className="h-9 rounded-lg text-muted-foreground" onClick={() => setSaveOpen(true)}>
                <Bookmark className="mr-1 size-3.5" />Salvar filtro
              </Button>
          </div>
          {!user?.isDemo && <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setPrefsOpen(true)}><SlidersHorizontal className="size-4" />Personalizar</Button>}
        </div>
      )}

      {/* Lista de itens ou Painel Visão Geral */}
      {tab === 'overview' ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {/* Prioridades do dia — itens reais priorizados (overview.items) */}
          <div className="panel space-y-4 p-4 sm:p-5 xl:col-span-2">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <Star className="h-4.5 w-4.5 text-amber-500 fill-amber-500" />
                <h2 className="text-[15px] font-semibold tracking-tight">Prioridades do dia</h2>
              </div>
              <button type="button" className="rounded px-1 text-xs font-medium text-[hsl(var(--workspace-accent))] hover:underline focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setTab('priorities')}>Ver todas</button>
            </div>

            <div className="space-y-3">
              {overview.isPending ? (
                <div className="h-16 animate-pulse rounded-xl bg-muted/30" />
              ) : priorities.length === 0 ? (
                <PanelEmpty>Nenhuma prioridade no momento.</PanelEmpty>
              ) : (
                priorities.slice(0, 4).map((it) => <ItemRow key={it.id} it={it} onClick={() => inspectItem(it)} />)
              )}
            </div>
          </div>

          {/* Aprovações pendentes — itens reais (itemType APPROVAL) */}
          {isProductModuleActive('automations') && (panelApprovals.data?.rows ?? []).length > 0 && (<div className="rounded-2xl border border-border bg-card p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <Stamp className="h-4.5 w-4.5 text-purple-600" />
                <h3 className="font-bold text-slate-800 text-sm tracking-tight">Aprovações pendentes</h3>
              </div>
              <span className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer" onClick={() => { setTab('priorities'); setTypeFilter('APPROVAL'); }}>Ver todas</span>
            </div>
            <div className="space-y-3">
              {panelApprovals.isPending ? (
                <div className="h-16 animate-pulse rounded-xl bg-muted/30" />
              ) : (panelApprovals.data?.rows ?? []).length === 0 ? (
                <PanelEmpty>Nenhuma aprovação pendente.</PanelEmpty>
              ) : (
                (panelApprovals.data?.rows ?? []).map((it) => <ItemRow key={it.id} it={it} onClick={() => inspectItem(it)} />)
              )}
            </div>
          </div>)}

          {/* Próximas reuniões — reuniões reais atribuídas (itemType MEETING) */}
          <div className="panel space-y-4 p-4 sm:p-5">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <CalendarDays className="h-4.5 w-4.5 text-blue-600" />
                <h2 className="text-[15px] font-semibold tracking-tight">Próximas reuniões</h2>
              </div>
              <button type="button" className="rounded px-1 text-xs font-medium text-[hsl(var(--workspace-accent))] hover:underline focus-visible:ring-2 focus-visible:ring-ring" onClick={() => router.push('/meetings')}>Ver agenda</button>
            </div>
            <div className="space-y-3">
              {panelMeetings.isPending ? (
                <div className="h-16 animate-pulse rounded-xl bg-muted/30" />
              ) : (panelMeetings.data?.rows ?? []).length === 0 ? (
                <PanelEmpty>Nenhuma reunião atribuída a você.</PanelEmpty>
              ) : (
                (panelMeetings.data?.rows ?? []).map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => { const href = it.availableActions?.find((a) => a.key === 'open')?.href; router.push(href ?? '/meetings'); }}
                    className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/25 p-3 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      {it.dueAt && <span className="mt-0.5 shrink-0 text-xs font-semibold tabular-nums">{timeLabel(it.dueAt)}</span>}
                      <div className="min-w-0">
                        <h3 className="break-words text-[13px] font-semibold">{it.title}</h3>
                        {it.summary && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{it.summary}</p>}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{shortDue(it) || 'Agendada'}</span>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Riscos críticos — itens reais (itemType RISK_CRITICAL) */}
          {isProductModuleActive('risks') && (panelRisks.data?.rows ?? []).length > 0 && (<div className="rounded-2xl border border-border bg-card p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4.5 w-4.5 text-red-500" />
                <h3 className="font-bold text-slate-800 text-sm tracking-tight">Riscos críticos</h3>
              </div>
              {(s?.risksCritical ?? 0) > 0 && <span className="bg-red-100 text-red-700 text-[9px] font-bold h-5 min-w-5 px-1.5 flex items-center justify-center rounded-full">{s?.risksCritical}</span>}
            </div>
            <div className="space-y-3">
              {panelRisks.isPending ? (
                <div className="h-16 animate-pulse rounded-xl bg-muted/30" />
              ) : (panelRisks.data?.rows ?? []).length === 0 ? (
                <PanelEmpty>Nenhum risco crítico no momento.</PanelEmpty>
              ) : (
                (panelRisks.data?.rows ?? []).map((it) => <ItemRow key={it.id} it={it} onClick={() => openVision(it)} />)
              )}
            </div>
          </div>)}

          {/* Documentos — itens reais (revisão, aprovação, edição e leitura obrigatória) */}
          {isProductModuleActive('documents') && (panelDocs.data?.rows ?? []).length > 0 && (<div className="rounded-2xl border border-border bg-card p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <FileText className="h-4.5 w-4.5 text-blue-500" />
                <h3 className="font-bold text-slate-800 text-sm tracking-tight">Documentos pendentes</h3>
              </div>
              <span className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer" onClick={() => router.push('/documents?tab=caixa')}>Ver todos</span>
            </div>
            <div className="space-y-3">
              {panelDocs.isPending ? (
                <div className="h-16 animate-pulse rounded-xl bg-muted/30" />
              ) : (panelDocs.data?.rows ?? []).length === 0 ? (
                <PanelEmpty>Nenhum documento pendente para você.</PanelEmpty>
              ) : (
                (panelDocs.data?.rows ?? []).map((it) => <ItemRow key={it.id} it={it} onClick={() => inspectItem(it)} />)
              )}
            </div>
          </div>)}

          {/* Indicadores fora da meta — itens reais (INDICATOR_OFF_TARGET) */}
          {(panelIndicators.data?.rows ?? []).length > 0 && <div className="rounded-2xl border border-border bg-card p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4.5 w-4.5 text-cyan-600" />
                <h3 className="font-bold text-slate-800 text-sm tracking-tight">Indicadores fora da meta</h3>
              </div>
              <span className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer" onClick={() => router.push('/indicators')}>Ver painel</span>
            </div>
            <div className="space-y-3">
              {panelIndicators.isPending ? (
                <div className="h-16 animate-pulse rounded-xl bg-muted/30" />
              ) : (panelIndicators.data?.rows ?? []).length === 0 ? (
                <PanelEmpty>Todos os indicadores dentro da meta.</PanelEmpty>
              ) : (
                (panelIndicators.data?.rows ?? []).map((it) => <ItemRow key={it.id} it={it} onClick={() => openVision(it)} />)
              )}
            </div>
          </div>}

          {/* Acompanhamentos — itens reais que você segue (tab following) */}
          {(panelFollowing.data?.rows ?? []).length > 0 && <div className="panel space-y-4 p-5 md:col-span-2 xl:col-span-3">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <Bookmark className="h-4.5 w-4.5 text-emerald-600" />
                <h3 className="font-bold text-slate-800 text-sm tracking-tight">Acompanhamentos</h3>
              </div>
              <span className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer" onClick={() => setTab('following')}>Ver todos</span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {panelFollowing.isPending ? (
                <div className="h-16 animate-pulse rounded-xl bg-muted/30 sm:col-span-2 lg:col-span-3" />
              ) : (panelFollowing.data?.rows ?? []).length === 0 ? (
                <div className="sm:col-span-2 lg:col-span-3"><PanelEmpty>Você ainda não acompanha nenhum item. Use o marcador nos itens para acompanhá-los aqui.</PanelEmpty></div>
              ) : (
                (panelFollowing.data?.rows ?? []).map((it) => <ItemRow key={it.id} it={it} onClick={() => inspectItem(it)} />)
              )}
            </div>
          </div>}
        </div>
      ) : (
        <div className="space-y-2">
          {itemsQuery.isPending ? (
            <div className="space-y-2">{[0, 1, 2, 3].map((i) => <div key={i} className="h-20 animate-pulse rounded-lg border bg-muted/30" />)}</div>
          ) : rows.length === 0 ? (
            <Card><CardContent className="p-10 text-center">
              <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-500" />
              <div className="mt-2 text-base font-semibold">Nada por aqui</div>
              <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">Nenhum item para esta visão. Aproveite para adiantar outras frentes.</p>
            </CardContent></Card>
          ) : view === 'table' ? (
            <ItemsTable rows={rows} onAct={inspectItem} onFollow={toggleFollow} onPin={togglePin} />
          ) : view === 'kanban' ? (
            <ItemsKanban rows={rows} onAct={inspectItem} onFollow={toggleFollow} onPin={togglePin} />
          ) : view === 'calendar' ? (
            <ItemsCalendar rows={rows} onAct={inspectItem} onFollow={toggleFollow} onPin={togglePin} />
          ) : view === 'timeline' ? (
            <ItemsTimeline rows={rows} onAct={inspectItem} onFollow={toggleFollow} onPin={togglePin} />
          ) : (
            rows.map((it) => {
              const meta = TYPE_META[it.itemType] ?? { label: it.itemType, icon: Inbox };
              const Icon = meta.icon;
              const prio = PRIORITY_META[it.priority] ?? PRIORITY_META.MEDIUM;
              return (
                <Card key={it.id} className={cn(it.overdueDays > 0 && 'border-l-4 border-l-rose-400')}>
                  <CardContent className={cn('flex flex-wrap items-start gap-3', compact ? 'p-2' : 'p-3')}>
                    <div className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground"><Icon className="h-4 w-4" /></div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={cn('rounded px-1.5 py-0.5 text-[11px] font-medium', prio.cls)}>{prio.label}</span>
                        <span className="text-[11px] uppercase tracking-wide text-muted-foreground">{meta.label}</span>
                        {it.overdueDays > 0 && <Badge variant="outline" className="border-rose-300 text-rose-600">Atrasado {it.overdueDays}d</Badge>}
                        {it.isDelegated && <Badge variant="outline">Delegado por {it.contextData?.delegatedFromName ?? 'usuário'}</Badge>}
                        {it.isPinned && <Badge variant="outline">Fixado</Badge>}
                        {it.dueAt && it.overdueDays === 0 && <span className="text-xs text-muted-foreground">vence {formatDate(it.dueAt)}</span>}
                      </div>
                      <div className="mt-1 truncate font-medium">{it.title}</div>
                      {it.summary && <div className="truncate text-xs text-muted-foreground">{it.summary}</div>}
                      {it.recommendedAction && (
                        <div className="mt-1 text-xs text-primary">→ {it.recommendedAction}</div>
                      )}
                      {it.priorityReason && <div className="mt-0.5 text-[11px] text-muted-foreground">{it.priorityReason}</div>}
                    </div>
                    <div className="flex shrink-0 flex-col gap-1.5">
                      <div className="flex gap-1">
                        <Button size="sm" variant={it.isFollowed ? 'secondary' : 'outline'} onClick={() => toggleFollow(it)} title="Acompanhar">
                          <Bookmark className="h-4 w-4" />
                        </Button>
                        <Button size="sm" variant={it.isPinned ? 'secondary' : 'outline'} onClick={() => togglePin(it)} title="Fixar">
                          <Pin className="h-4 w-4" />
                        </Button>
                      </div>
                      <Button size="sm" onClick={() => inspectItem(it)}>{user?.isDemo ? 'Consultar' : 'Agir agora'}</Button>
                      {VISION360_TYPE[it.sourceEntityType] && (
                        <Button size="sm" variant="outline" onClick={() => openVision(it)}>Visão 360°</Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
          {itemsQuery.data && itemsQuery.data.total > rows.length && (
            <div className="pt-1 text-center text-xs text-muted-foreground">Mostrando {rows.length} de {itemsQuery.data.total} itens</div>
          )}
        </div>
      )}

      {onOverview && assistant.data?.enabled && (
        <SecondarySection title="Resumo assistido">
          <AssistantPanel
            data={assistant.data}
            loading={assistant.isPending}
            onRefresh={() => void qc.invalidateQueries({ queryKey: ['my-day', 'assistant'] })}
            onHide={(key) => hideRecommendation.mutate(key)}
            onFeedback={(key, helpful) => feedbackRecommendation.mutate({ key, helpful })}
          />
        </SecondarySection>
      )}
      {prefsOpen && (
        <PersonalizeDialog
          initial={{ view, compact, hiddenCards, landingPage: prefs.data?.landingPage ?? '/meu-dia' }}
          cards={cards.map((c) => ({ key: c.key, label: c.label }))}
          saving={savePrefs.isPending}
          onClose={() => setPrefsOpen(false)}
          onSave={(p) => {
            setView(p.view); setCompact(p.compact); setHiddenCards(p.hiddenCards);
            savePrefs.mutate({ defaultView: p.view, compactMode: p.compact, visibleWidgets: { hidden: p.hiddenCards }, landingPage: p.landingPage });
          }}
        />
      )}
      {saveOpen && (
        <SaveFilterDialog
          saving={addFilter.isPending}
          existing={savedFilters.data ?? []}
          onDelete={(id) => delFilter.mutate(id)}
          onClose={() => setSaveOpen(false)}
          onSave={(name) => addFilter.mutate({ name, view, tab, itemType: typeFilter, q })}
        />
      )}
      {delegationsOpen && (
        <DelegationsDialog
          data={delegations.data}
          loading={delegations.isPending}
          creating={createDelegation.isPending}
          revoking={revokeDelegation.isPending}
          onClose={() => setDelegationsOpen(false)}
          onCreate={(body) => createDelegation.mutate(body)}
          onRevoke={(id) => revokeDelegation.mutate(id)}
        />
      )}
      {actOn && (
        <ActNowDialog item={actOn} onClose={() => setActOn(null)} onDone={() => { setActOn(null); invalidate(); }}
          onOpen={() => { openItem(actOn); setActOn(null); }}
          onVision={() => { openVision(actOn); setActOn(null); }} />
      )}
    </div>
  );
}

function AssistantPanel({ data, loading, onRefresh, onHide, onFeedback }: {
  data?: AssistantResult;
  loading: boolean;
  onRefresh: () => void;
  onHide: (key: string) => void;
  onFeedback: (key: string, helpful: boolean) => void;
}) {
  if (loading) return <div className="h-24 animate-pulse rounded-lg border bg-muted/30" />;
  if (!data) return null;
  return (
    <Card className="border-primary/20">
      <CardContent className="p-3">
        <div className="flex flex-wrap items-start gap-3">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-primary/10 text-primary"><Sparkles className="h-4 w-4" /></div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <div className="text-sm font-semibold">Resumo assistido do Meu Dia</div>
              {!data.enabled && <Badge variant="outline">Desativado</Badge>}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{data.disclaimer}</p>
            {data.summary && <p className="mt-2 text-sm">{data.summary}</p>}
          </div>
          <Button size="sm" variant="outline" onClick={onRefresh}><RefreshCw className="mr-1 h-4 w-4" />Atualizar</Button>
        </div>
        {data.enabled && data.recommendations.length > 0 && (
          <div className="mt-3 grid gap-2 lg:grid-cols-2">
            {data.recommendations.map((rec) => {
              const cls = PRIORITY_META[rec.severity]?.cls ?? PRIORITY_META.INFO.cls;
              return (
                <div key={rec.key} className="rounded-md border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={cn('rounded px-1.5 py-0.5 text-[11px] font-medium', cls)}>{rec.severity}</span>
                    <span className="text-sm font-medium">{rec.title}</span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{rec.explanation}</p>
                  <p className="mt-2 text-sm text-primary">{rec.suggestion}</p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    <Button size="sm" variant="ghost" onClick={() => onFeedback(rec.key, true)}><ThumbsUp className="mr-1 h-3.5 w-3.5" />Útil</Button>
                    <Button size="sm" variant="ghost" onClick={() => onFeedback(rec.key, false)}><ThumbsDown className="mr-1 h-3.5 w-3.5" />Não útil</Button>
                    <Button size="sm" variant="ghost" onClick={() => onHide(rec.key)}><EyeOff className="mr-1 h-3.5 w-3.5" />Ocultar</Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ActNowDialog({ item, onClose, onDone, onOpen, onVision }: {
  item: WorkItem; onClose: () => void; onDone: () => void; onOpen: () => void; onVision: () => void;
}) {
  const [justification, setJustification] = useState('');
  const { user } = useAuth();
  const isApproval = item.itemType === 'APPROVAL';
  const isTask = ['TASK', 'OVERDUE_ACTION'].includes(item.itemType) && item.sourceEntityType === 'ACTION_PLAN';
  const isNotification = item.sourceEntityType === 'NOTIFICATION';
  const isDocumentEditApproval = item.itemType === 'DOCUMENT_EDIT_APPROVAL';
  const isDocumentEdit = item.itemType === 'DOCUMENT_EDIT';

  const act = useMutation({
    mutationFn: (action: string) => api(`/my-day/items/${item.id}/action`, { method: 'POST', json: { action, justification } }),
    onSuccess: (res: any) => {
      if (res?.redirect) { window.location.href = res.redirect; return; }
      toast.success(res?.message ?? 'Ação registrada');
      onDone();
    },
    onError: (e: any) => toast.error(e?.message ?? 'Falha ao executar ação'),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Agir agora</DialogTitle></DialogHeader>
        <div className="rounded-md border bg-muted/20 p-3">
          <div className="text-sm font-semibold">{item.title}</div>
          {item.summary && <div className="mt-0.5 text-xs text-muted-foreground">{item.summary}</div>}
          {item.recommendedAction && <div className="mt-1 text-xs text-primary">Próxima ação: {item.recommendedAction}</div>}
        </div>

        {isApproval ? (
          <div className="space-y-3">
            <div>
              <Label>Justificativa <span className="text-xs text-muted-foreground">(obrigatória para reprovar/ajustes)</span></Label>
              <Textarea rows={3} value={justification} onChange={(e) => setJustification(e.target.value)} placeholder="Descreva o motivo da sua decisão..." />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button disabled={user?.isDemo || act.isPending} onClick={() => act.mutate('approve')}>Aprovar</Button>
              <Button variant="outline" className="border-rose-300 text-rose-600" disabled={user?.isDemo || act.isPending} onClick={() => act.mutate('reject')}>Reprovar</Button>
              <Button variant="outline" disabled={user?.isDemo || act.isPending} onClick={() => act.mutate('changes')}>Solicitar ajustes</Button>
            </div>
          </div>
        ) : isDocumentEditApproval ? (
          <div className="space-y-3">
            <div>
              <Label>Justificativa <span className="text-xs text-muted-foreground">(obrigatória para rejeitar)</span></Label>
              <Textarea rows={3} value={justification} onChange={(e) => setJustification(e.target.value)} placeholder="Oriente o solicitante, quando necessário." />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button disabled={user?.isDemo || act.isPending} onClick={() => act.mutate('approve')}>Liberar edição</Button>
              <Button variant="outline" className="border-rose-300 text-rose-600" disabled={user?.isDemo || act.isPending} onClick={() => act.mutate('reject')}>Rejeitar</Button>
            </div>
          </div>
        ) : isDocumentEdit ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">Abra o documento para editar pela web. Ao finalizar, marque a tarefa como concluída.</p>
            <Button disabled={user?.isDemo || act.isPending} onClick={() => act.mutate('complete')}>Concluir edição</Button>
          </div>
        ) : isTask ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">Conclua a tarefa aqui, ou abra o registro para atualizar progresso, anexar evidências e comentar.</p>
            <Button disabled={user?.isDemo || act.isPending} onClick={() => act.mutate('complete')}>Concluir tarefa</Button>
          </div>
        ) : isNotification ? (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">{item.summary || 'Notificação'}</p>
            <Button disabled={user?.isDemo || act.isPending} onClick={() => act.mutate('markRead')}>Marcar como lida</Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Esta ação é concluída no módulo de origem. Abra o registro para executar com todo o contexto, ou consulte os vínculos na Visão 360°.
          </p>
        )}

        <DialogFooter className="flex-wrap gap-2">
          <Button variant="ghost" onClick={onClose}>Fechar</Button>
          {VISION360_TYPE[item.sourceEntityType] && <Button variant="outline" onClick={onVision}>Abrir Visão 360°</Button>}
          <Button variant="outline" onClick={onOpen}>Abrir registro</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ItemsTable({ rows, onAct, onFollow, onPin }: { rows: WorkItem[]; onAct: (it: WorkItem) => void; onFollow: (it: WorkItem) => void; onPin: (it: WorkItem) => void }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead className="bg-muted/40 text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 text-left">Prioridade</th>
            <th className="px-3 py-2 text-left">Tipo</th>
            <th className="px-3 py-2 text-left">Item</th>
            <th className="px-3 py-2 text-left">Prazo</th>
            <th className="px-3 py-2 text-right">Ação</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((it) => {
            const prio = PRIORITY_META[it.priority] ?? PRIORITY_META.MEDIUM;
            const meta = TYPE_META[it.itemType] ?? { label: it.itemType, icon: Inbox };
            return (
              <tr key={it.id} className="border-t">
                <td className="px-3 py-2"><span className={cn('rounded px-1.5 py-0.5 text-[11px] font-medium', prio.cls)}>{prio.label}</span></td>
                <td className="px-3 py-2 text-xs text-muted-foreground">{meta.label}</td>
                <td className="px-3 py-2"><div className="font-medium">{it.title}</div>{it.summary && <div className="text-xs text-muted-foreground">{it.summary}</div>}</td>
                <td className="px-3 py-2 text-xs">{it.overdueDays > 0 ? <span className="text-rose-600">atrasado {it.overdueDays}d</span> : it.dueAt ? formatDate(it.dueAt) : '—'}</td>
                <td className="px-3 py-2 text-right">
                  <div className="inline-flex items-center gap-1">
                    <Button size="sm" variant={it.isFollowed ? 'secondary' : 'outline'} onClick={() => onFollow(it)}><Bookmark className="h-4 w-4" /></Button>
                    <Button size="sm" variant={it.isPinned ? 'secondary' : 'outline'} onClick={() => onPin(it)}><Pin className="h-4 w-4" /></Button>
                    <Button size="sm" onClick={() => onAct(it)}>Agir</Button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const KANBAN_LANES = [
  { key: 'new', label: 'Novo' },
  { key: 'progress', label: 'Em andamento' },
  { key: 'waiting', label: 'Aguardando' },
  { key: 'blocked', label: 'Bloqueado' },
];
function laneOf(it: WorkItem): string {
  if (it.isBlocking) return 'blocked';
  if (it.itemType === 'APPROVAL') return 'waiting';
  if (it.status === 'IN_PROGRESS') return 'progress';
  return 'new';
}
function ItemsKanban({ rows, onAct, onFollow, onPin }: { rows: WorkItem[]; onAct: (it: WorkItem) => void; onFollow: (it: WorkItem) => void; onPin: (it: WorkItem) => void }) {
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {KANBAN_LANES.map((lane) => {
        const items = rows.filter((it) => laneOf(it) === lane.key);
        return (
          <div key={lane.key} className="rounded-lg border bg-muted/20 p-2">
            <div className="mb-2 flex items-center justify-between px-1 text-xs font-semibold text-muted-foreground">
              <span>{lane.label}</span><span>{items.length}</span>
            </div>
            <div className="space-y-2">
              {items.map((it) => {
                const prio = PRIORITY_META[it.priority] ?? PRIORITY_META.MEDIUM;
                return (
                  <div key={it.id}
                    className={cn('w-full rounded-md border bg-card p-2 text-left hover:border-primary/40', it.overdueDays > 0 && 'border-l-2 border-l-rose-400')}>
                    <div className="flex items-center gap-1.5">
                      <span className={cn('rounded px-1 py-0.5 text-[10px] font-medium', prio.cls)}>{prio.label}</span>
                      <span className="text-[10px] uppercase text-muted-foreground">{TYPE_META[it.itemType]?.label ?? it.itemType}</span>
                    </div>
                    <div className="mt-1 line-clamp-2 text-xs font-medium">{it.title}</div>
                    {it.overdueDays > 0 && <div className="mt-0.5 text-[10px] text-rose-600">atrasado {it.overdueDays}d</div>}
                    <div className="mt-2 flex items-center gap-1">
                      <Button size="sm" variant={it.isFollowed ? 'secondary' : 'outline'} onClick={() => onFollow(it)}><Bookmark className="h-3.5 w-3.5" /></Button>
                      <Button size="sm" variant={it.isPinned ? 'secondary' : 'outline'} onClick={() => onPin(it)}><Pin className="h-3.5 w-3.5" /></Button>
                      <Button size="sm" className="ml-auto" onClick={() => onAct(it)}>Agir</Button>
                    </div>
                  </div>
                );
              })}
              {items.length === 0 && <div className="px-1 py-4 text-center text-[11px] text-muted-foreground">—</div>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function dayKey(value?: string | null) {
  if (!value) return 'Sem prazo';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'Sem prazo';
  return d.toISOString().slice(0, 10);
}

function ItemsCalendar({ rows, onAct, onFollow, onPin }: { rows: WorkItem[]; onAct: (it: WorkItem) => void; onFollow: (it: WorkItem) => void; onPin: (it: WorkItem) => void }) {
  const groups = useMemo(() => {
    const map = new Map<string, WorkItem[]>();
    for (const row of rows) {
      const key = dayKey(row.dueAt);
      map.set(key, [...(map.get(key) ?? []), row]);
    }
    return [...map.entries()].sort(([a], [b]) => (a === 'Sem prazo' ? 1 : b === 'Sem prazo' ? -1 : a.localeCompare(b)));
  }, [rows]);
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {groups.map(([key, items]) => (
        <Card key={key}>
          <CardContent className="p-3">
            <div className="mb-2 flex items-center justify-between text-sm font-semibold">
              <span>{key === 'Sem prazo' ? key : formatDate(key)}</span>
              <span className="text-xs text-muted-foreground">{formatQuantity(items.length, 'item', 'itens')}</span>
            </div>
            <div className="space-y-2">
              {items.map((it) => <MiniWorkItem key={it.id} item={it} onAct={onAct} onFollow={onFollow} onPin={onPin} />)}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function ItemsTimeline({ rows, onAct, onFollow, onPin }: { rows: WorkItem[]; onAct: (it: WorkItem) => void; onFollow: (it: WorkItem) => void; onPin: (it: WorkItem) => void }) {
  const ordered = [...rows].sort((a, b) => {
    const da = a.dueAt ? new Date(a.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
    const db = b.dueAt ? new Date(b.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
    return da - db || b.overdueDays - a.overdueDays;
  });
  return (
    <div className="space-y-2">
      {ordered.map((it) => (
        <div key={it.id} className="grid gap-3 rounded-lg border bg-card p-3 sm:grid-cols-[140px_1fr]">
          <div className="text-xs text-muted-foreground">
            {it.overdueDays > 0 ? <span className="font-medium text-rose-600">Atrasado {it.overdueDays}d</span> : it.dueAt ? formatDate(it.dueAt) : 'Sem prazo'}
          </div>
          <MiniWorkItem item={it} onAct={onAct} onFollow={onFollow} onPin={onPin} unframed />
        </div>
      ))}
    </div>
  );
}

function MiniWorkItem({ item, onAct, onFollow, onPin, unframed }: { item: WorkItem; onAct: (it: WorkItem) => void; onFollow: (it: WorkItem) => void; onPin: (it: WorkItem) => void; unframed?: boolean }) {
  const prio = PRIORITY_META[item.priority] ?? PRIORITY_META.MEDIUM;
  return (
    <div className={cn(!unframed && 'rounded-md border p-2')}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={cn('rounded px-1.5 py-0.5 text-[11px] font-medium', prio.cls)}>{prio.label}</span>
        <span className="text-[11px] uppercase text-muted-foreground">{TYPE_META[item.itemType]?.label ?? item.itemType}</span>
        {item.isDelegated && <Badge variant="outline">Delegado</Badge>}
        {item.isPinned && <Badge variant="outline">Fixado</Badge>}
      </div>
      <div className="mt-1 text-sm font-medium">{item.title}</div>
      {item.summary && <div className="text-xs text-muted-foreground">{item.summary}</div>}
      <div className="mt-2 flex flex-wrap gap-1">
        <Button size="sm" variant={item.isFollowed ? 'secondary' : 'outline'} onClick={() => onFollow(item)}><Bookmark className="h-4 w-4" /></Button>
        <Button size="sm" variant={item.isPinned ? 'secondary' : 'outline'} onClick={() => onPin(item)}><Pin className="h-4 w-4" /></Button>
        <Button size="sm" onClick={() => onAct(item)}>Agir</Button>
      </div>
    </div>
  );
}

function DelegationsDialog({ data, loading, creating, revoking, onClose, onCreate, onRevoke }: {
  data?: DelegationPayload;
  loading: boolean;
  creating: boolean;
  revoking: boolean;
  onClose: () => void;
  onCreate: (body: any) => void;
  onRevoke: (id: string) => void;
}) {
  const [delegateUserId, setDelegateUserId] = useState('');
  const [startsAt, setStartsAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [endsAt, setEndsAt] = useState('');
  const [reason, setReason] = useState('');
  const team = data?.users?.team ?? [];
  const others = data?.users?.others ?? [];
  const scope = data?.users?.scope ?? 'none';
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader><DialogTitle>Delegações e substituições</DialogTitle></DialogHeader>
        {loading ? (
          <div className="h-32 animate-pulse rounded-md bg-muted/40" />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-3">
              <div className="text-sm font-semibold">Delegar meus itens</div>
              <div>
                <Label>Substituto</Label>
                <NativeSelect value={delegateUserId} onChange={(e) => setDelegateUserId(e.target.value)}>
                  <option value="">Selecione...</option>
                  {team.length > 0 && (
                    <optgroup label={scope === 'company' ? 'Colaboradores' : 'Minha equipe'}>
                      {team.map((u) => <option key={u.id} value={u.id}>{u.name}{u.jobTitle ? ` — ${u.jobTitle}` : ''}</option>)}
                    </optgroup>
                  )}
                  {others.length > 0 && (
                    <optgroup label={team.length > 0 ? 'Outros colaboradores' : 'Colaboradores'}>
                      {others.map((u) => <option key={u.id} value={u.id}>{u.name}{u.jobTitle ? ` — ${u.jobTitle}` : ''}</option>)}
                    </optgroup>
                  )}
                </NativeSelect>
                {scope === 'none' && (
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Você ainda não lidera nenhuma área no organograma — a lista mostra todos os colaboradores. Para ver só a sua equipe, defina-se como responsável pela área e vincule os colaboradores a ela (Organograma).
                  </p>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div><Label>Início</Label><Input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} /></div>
                <div><Label>Fim</Label><Input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} /></div>
              </div>
              <div><Label>Motivo</Label><Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Férias, ausência, cobertura operacional..." /></div>
              <Button disabled={!delegateUserId || creating} onClick={() => onCreate({ delegateUserId, startsAt, endsAt: endsAt || null, reason })}>Criar delegação</Button>
            </div>
            <div className="space-y-3">
              <div>
                <div className="text-sm font-semibold">Minhas delegações</div>
                <div className="mt-2 space-y-2">
                  {(data?.given ?? []).length === 0 ? <p className="text-xs text-muted-foreground">Nenhuma delegação criada.</p> : data!.given.map((d) => (
                    <div key={d.id} className="rounded-md border p-2 text-sm">
                      <div className="font-medium">{d.delegate.name}</div>
                      <div className="text-xs text-muted-foreground">{formatDate(d.startsAt)} até {d.endsAt ? formatDate(d.endsAt) : 'sem fim'} - {d.status}</div>
                      {d.reason && <div className="mt-1 text-xs">{d.reason}</div>}
                      {d.status === 'ACTIVE' && <Button size="sm" variant="outline" className="mt-2" disabled={revoking} onClick={() => onRevoke(d.id)}>Encerrar</Button>}
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-sm font-semibold">Recebidas</div>
                <div className="mt-2 space-y-2">
                  {(data?.received ?? []).length === 0 ? <p className="text-xs text-muted-foreground">Nenhuma substituição recebida.</p> : data!.received.map((d) => (
                    <div key={d.id} className="rounded-md border p-2 text-sm">
                      <div className="font-medium">{d.delegator.name}</div>
                      <div className="text-xs text-muted-foreground">{formatDate(d.startsAt)} até {d.endsAt ? formatDate(d.endsAt) : 'sem fim'} - {d.status}</div>
                      {d.reason && <div className="mt-1 text-xs">{d.reason}</div>}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
        <DialogFooter><Button variant="ghost" onClick={onClose}>Fechar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PersonalizeDialog({ initial, cards, saving, onClose, onSave }: {
  initial: { view: 'list' | 'table' | 'kanban' | 'calendar' | 'timeline'; compact: boolean; hiddenCards: string[]; landingPage: string };
  cards: Array<{ key: string; label: string }>;
  saving: boolean;
  onClose: () => void;
  onSave: (p: { view: 'list' | 'table' | 'kanban' | 'calendar' | 'timeline'; compact: boolean; hiddenCards: string[]; landingPage: string }) => void;
}) {
  const [view, setView] = useState(initial.view);
  const [compact, setCompact] = useState(initial.compact);
  const [hidden, setHidden] = useState<string[]>(initial.hiddenCards);
  const [landing, setLanding] = useState(initial.landingPage || '/meu-dia');
  const toggleCard = (key: string) => setHidden((h) => (h.includes(key) ? h.filter((k) => k !== key) : [...h, key]));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Personalizar Meu Dia</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Visualização padrão</Label>
              <NativeSelect value={view} onChange={(e) => setView(e.target.value as any)}>
                <option value="list">Lista</option><option value="table">Tabela</option><option value="kanban">Kanban</option><option value="calendar">Calendário</option><option value="timeline">Linha do tempo</option>
              </NativeSelect>
            </div>
            <div>
              <Label>Página inicial</Label>
              <NativeSelect value={landing} onChange={(e) => setLanding(e.target.value)}>
                <option value="/meu-dia">Meu Dia</option>
                <option value="/visualization">Painel Executivo</option>
                <option value="/visualization">Painel Executivo</option>
                <option value="/strategy">Mapa Estratégico</option>
                <option value="/indicators">Indicadores</option>
              </NativeSelect>
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={compact} onChange={(e) => setCompact(e.target.checked)} />Modo compacto
          </label>
          <div>
            <Label>Cards de resumo visíveis</Label>
            <div className="mt-1 grid grid-cols-2 gap-1.5">
              {cards.map((c) => (
                <label key={c.key} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={!hidden.includes(c.key)} onChange={() => toggleCard(c.key)} />{c.label}
                </label>
              ))}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button disabled={saving} onClick={() => onSave({ view, compact, hiddenCards: hidden, landingPage: landing })}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SaveFilterDialog({ saving, existing, onDelete, onClose, onSave }: {
  saving: boolean; existing: any[]; onDelete: (id: string) => void; onClose: () => void; onSave: (name: string) => void;
}) {
  const [name, setName] = useState('');
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Filtros salvos</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="flex gap-2">
            <Input placeholder="Nome do filtro atual" value={name} onChange={(e) => setName(e.target.value)} />
            <Button disabled={!name.trim() || saving} onClick={() => onSave(name.trim())}><Plus className="mr-1 h-4 w-4" />Salvar</Button>
          </div>
          {existing.length > 0 && (
            <div className="space-y-1">
              {existing.map((f) => (
                <div key={f.id} className="flex items-center justify-between rounded-md border px-2 py-1.5 text-sm">
                  <span>{f.name}</span>
                  <button type="button" className="text-xs text-rose-600" onClick={() => onDelete(f.id)}>Remover</button>
                </div>
              ))}
            </div>
          )}
        </div>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Fechar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
