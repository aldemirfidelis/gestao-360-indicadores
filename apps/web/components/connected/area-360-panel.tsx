'use client';

import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  CalendarDays,
  CheckSquare,
  Compass,
  FileText,
  FolderKanban,
  Goal,
  PencilLine,
  Workflow,
} from 'lucide-react';
import { api } from '@/lib/api';
import { MetricCard } from '@/components/platform/metric-card';
import { SectionCard } from '@/components/platform/section-card';

interface Area360 {
  area: { id: string; name: string };
  periodRef: string;
  strategy: { total: number; onTrack: number; atRisk: number; offTrack: number };
  okrs: { total: number; onTrack: number; atRisk: number; offTrack: number };
  feeding: { total: number; fed: number; pending: number };
  actions: { open: number; overdue: number; effectivenessPending: number };
  deviations: { open: number; critical: number; withoutPlan: number };
  treatments: { open: number; awaitingAnalysis: number };
  projects: { active: number; late: number };
  processes: { total: number; inReview: number } | null;
  documents: { inForce: number; inWorkflow: number; expiring: number } | null;
  meetings: { next7Days: number };
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const monthLabel = (ref: string) => {
  const [year, month] = ref.split('-').map(Number);
  return month ? `${MONTHS[month - 1]}/${year}` : ref;
};

type Tone = 'red' | 'yellow' | 'green' | 'blue' | 'neutral';
const tone = (bad: number, warn = 0): Tone => (bad > 0 ? 'red' : warn > 0 ? 'yellow' : 'green');

/**
 * Visão 360 da área no Painel Executivo: estratégia, OKRs, alimentação dos
 * indicadores, execução, melhoria contínua, projetos, processos, documentos e
 * ritos, cada número levando ao módulo de origem.
 */
export function Area360Panel({ ownerNodeId }: { ownerNodeId: string | null | undefined }) {
  const query = useQuery<Area360>({
    queryKey: ['dashboard', 'area-360', ownerNodeId],
    queryFn: () => api<Area360>(`/dashboard/area-360?ownerNodeId=${encodeURIComponent(ownerNodeId ?? '')}`),
    enabled: Boolean(ownerNodeId),
  });
  if (!ownerNodeId) return null;
  const data = query.data;
  const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

  return (
    <SectionCard
      title="Visão 360 da área"
      description={data ? `${data.area.name} e subáreas: da estratégia à execução, num só lugar.` : 'Estratégia, execução, melhoria e ritos da área selecionada.'}
    >
      {query.isLoading && <p className="text-sm text-muted-foreground">Consolidando os módulos…</p>}
      {query.isError && <p className="text-sm text-status-red">Não foi possível montar a visão da área.</p>}
      {data && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-5">
          <MetricCard
            compact
            title="Estratégia"
            value={data.strategy.total}
            description={data.strategy.total ? `${data.strategy.onTrack} no rumo · ${data.strategy.atRisk} em risco · ${data.strategy.offTrack} fora` : 'Sem objetivos ligados à área'}
            icon={<Compass className="h-4 w-4" />}
            tone={data.strategy.total ? tone(data.strategy.offTrack, data.strategy.atRisk) : 'neutral'}
            href="/strategy"
          />
          <MetricCard
            compact
            title="OKRs do ciclo"
            value={data.okrs.total}
            description={data.okrs.total ? `${data.okrs.onTrack} no rumo · ${data.okrs.atRisk + data.okrs.offTrack} pedem atenção` : 'Sem OKRs em ciclo vigente'}
            icon={<Goal className="h-4 w-4" />}
            tone={data.okrs.total ? tone(data.okrs.offTrack, data.okrs.atRisk) : 'neutral'}
            href="/okrs"
          />
          <MetricCard
            compact
            title={`Resultados de ${monthLabel(data.periodRef)}`}
            value={`${data.feeding.fed}/${data.feeding.total}`}
            description={data.feeding.pending ? plural(data.feeding.pending, 'indicador sem lançamento', 'indicadores sem lançamento') : 'Todos os mensais lançados'}
            icon={<PencilLine className="h-4 w-4" />}
            tone={data.feeding.total ? tone(0, data.feeding.pending) : 'neutral'}
            href="/indicators"
          />
          <MetricCard
            compact
            title="Planos de ação"
            value={data.actions.open}
            description={`${plural(data.actions.overdue, 'atrasado', 'atrasados')} · ${data.actions.effectivenessPending} aguardando eficácia`}
            icon={<CheckSquare className="h-4 w-4" />}
            tone={tone(data.actions.overdue, data.actions.effectivenessPending)}
            href={`/actions?ownerNodeId=${encodeURIComponent(data.area.id)}`}
          />
          <MetricCard
            compact
            title="Desvios abertos"
            value={data.deviations.open}
            description={`${data.deviations.critical} críticos · ${data.deviations.withoutPlan} sem plano · ${data.treatments.awaitingAnalysis} aguardando análise`}
            icon={<AlertTriangle className="h-4 w-4" />}
            tone={tone(data.deviations.critical + data.deviations.withoutPlan, data.deviations.open)}
            href="/deviations"
          />
          <MetricCard
            compact
            title="Projetos"
            value={data.projects.active}
            description={data.projects.late ? plural(data.projects.late, 'com término vencido', 'com término vencido') : 'Nenhum com término vencido'}
            icon={<FolderKanban className="h-4 w-4" />}
            tone={data.projects.active ? tone(data.projects.late) : 'neutral'}
            href="/projects/cronograma"
          />
          {data.processes && (
            <MetricCard
              compact
              title="Processos"
              value={data.processes.total}
              description={data.processes.inReview ? plural(data.processes.inReview, 'em revisão', 'em revisão') : 'Nenhum em revisão'}
              icon={<Workflow className="h-4 w-4" />}
              tone={data.processes.total ? tone(0, data.processes.inReview) : 'neutral'}
              href="/processes"
            />
          )}
          {data.documents && (
            <MetricCard
              compact
              title="Documentos vigentes"
              value={data.documents.inForce}
              description={`${data.documents.inWorkflow} em fluxo · ${data.documents.expiring} vencendo ou vencidos`}
              icon={<FileText className="h-4 w-4" />}
              tone={data.documents.inForce + data.documents.inWorkflow ? tone(0, data.documents.expiring) : 'neutral'}
              href="/documents"
            />
          )}
          <MetricCard
            compact
            title="Reuniões em 7 dias"
            value={data.meetings.next7Days}
            description="Agenda ligada aos indicadores da área"
            icon={<CalendarDays className="h-4 w-4" />}
            tone="blue"
            href="/meetings"
          />
        </div>
      )}
    </SectionCard>
  );
}
