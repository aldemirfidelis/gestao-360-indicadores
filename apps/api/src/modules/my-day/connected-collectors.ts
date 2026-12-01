import { entity360Href } from '@g360/shared';
import type { WorkItemAction } from '@g360/shared';
import type { PrismaService } from '../../prisma/prisma.service';
import type { AuthPayload } from '../auth/auth.types';

/**
 * Coletores da "Conexão 360" para o Meu Dia (e, por consequência, para o quadro
 * de Tarefas, que é alimentado pelo mesmo índice). Cada coletor devolve só o que
 * ainda está pendente na origem; resolvido lá, o item some daqui.
 */
export interface ConnectedDraft {
  sourceModule: string;
  sourceEntityType: string;
  sourceEntityId: string;
  itemType: string;
  title: string;
  summary?: string | null;
  status: string;
  criticality?: string | null;
  dueAt?: Date | null;
  assignedUserId: string;
  orgNodeId?: string | null;
  requiresDecision?: boolean;
  requiresEvidence?: boolean;
  recommendedAction?: string | null;
  availableActions: WorkItemAction[];
  context?: Record<string, unknown> | null;
  sourceCreatedAt?: Date | null;
  sourceUpdatedAt?: Date | null;
}

const VISION: WorkItemAction = { key: 'vision360', label: 'Abrir Visão 360°', inline: true };
const OPEN_DEVIATION = ['OPEN', 'IN_ANALYSIS', 'WAITING_ACTION', 'IN_PROGRESS'];
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** Data civil de São Paulo (UTC−3, sem horário de verão desde 2019). */
export function saoPauloParts(now: Date) {
  const local = new Date(now.getTime() - 3 * 3600_000);
  return { year: local.getUTCFullYear(), month: local.getUTCMonth() + 1, day: local.getUTCDate() };
}

/** Mês de referência a lançar: o mês anterior ao corrente (o rito fecha o mês que passou). */
export function previousMonthRef(now: Date): string {
  const { year, month } = saoPauloParts(now);
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  return `${prevYear}-${String(prevMonth).padStart(2, '0')}`;
}

export function monthLabel(periodRef: string): string {
  const [year, month] = periodRef.split('-').map(Number);
  return month ? `${MONTHS[month - 1]}/${year}` : periodRef;
}

/** Semana ISO no mesmo formato do módulo de OKRs (AAAA-Www). */
export function isoWeekRef(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** Indicadores mensais que o usuário alimenta (ou é responsável, sem alimentador) ainda sem resultado do mês anterior. */
export async function collectIndicatorFeeds(prisma: PrismaService, me: AuthPayload, now = new Date()): Promise<ConnectedDraft[]> {
  const periodRef = previousMonthRef(now);
  const closed = await prisma.closedMonth.findFirst({
    where: { companyId: me.companyId, periodRef, deletedAt: null, reopenedAt: null },
    select: { id: true },
  });
  if (closed) return [];
  const { year, month } = saoPauloParts(now);
  const monthStart = new Date(Date.UTC(year, month - 1, 1, 3));
  const rows = await prisma.indicator.findMany({
    where: {
      companyId: me.companyId,
      deletedAt: null,
      status: 'ACTIVE',
      periodicity: 'MONTHLY',
      feedKind: 'MANUAL',
      createdAt: { lt: monthStart },
      OR: [{ feederUserId: me.sub }, { feederUserId: null, responsibleUserId: me.sub }],
      results: { none: { periodRef, status: { in: ['FILLED', 'APPROVED'] } } },
    },
    select: { id: true, name: true, code: true, ownerNodeId: true, createdAt: true, updatedAt: true },
    orderBy: { name: 'asc' },
    take: 100,
  });
  return rows.map((indicator) => ({
    sourceModule: 'indicators',
    sourceEntityType: 'INDICATOR',
    sourceEntityId: indicator.id,
    itemType: 'INDICATOR_FEED',
    title: `Lançar resultado de ${monthLabel(periodRef)}: ${indicator.code ? `${indicator.code} · ` : ''}${indicator.name}`,
    summary: `O resultado de ${monthLabel(periodRef)} ainda não foi lançado.`,
    status: 'OPEN',
    criticality: 'HIGH',
    dueAt: null,
    assignedUserId: me.sub,
    orgNodeId: indicator.ownerNodeId,
    recommendedAction: 'Lançar o resultado do mês para fechar o ciclo de gestão',
    availableActions: [
      { key: 'open', label: 'Lançar resultado', href: `/indicators/${indicator.id}?launch=${periodRef}` },
      VISION,
    ],
    context: { periodRef },
    sourceCreatedAt: indicator.createdAt,
    sourceUpdatedAt: indicator.updatedAt,
  }));
}

/** Desvios abertos sob a responsabilidade do usuário. */
export async function collectDeviations(prisma: PrismaService, me: AuthPayload): Promise<ConnectedDraft[]> {
  const rows = await prisma.deviation.findMany({
    where: { companyId: me.companyId, deletedAt: null, responsibleUserId: me.sub, status: { in: OPEN_DEVIATION as any } },
    select: {
      id: true, number: true, title: true, status: true, severity: true, dueDate: true, createdAt: true, updatedAt: true,
      indicator: { select: { name: true, ownerNodeId: true } },
      _count: { select: { actions: true } },
    },
    take: 100,
  });
  return rows.map((deviation) => {
    const withoutPlan = deviation._count.actions === 0;
    return {
      sourceModule: 'deviations',
      sourceEntityType: 'DEVIATION',
      sourceEntityId: deviation.id,
      itemType: 'DEVIATION',
      title: `Desvio #${deviation.number}: ${deviation.title}`,
      summary: `${deviation.indicator?.name ?? 'Indicador'} · ${withoutPlan ? 'sem plano de ação' : 'em tratamento'}`,
      status: deviation.status === 'IN_PROGRESS' ? 'IN_PROGRESS' : 'OPEN',
      criticality: deviation.severity === 'CRITICAL' ? 'CRITICAL' : withoutPlan ? 'HIGH' : 'MEDIUM',
      dueAt: deviation.dueDate,
      assignedUserId: me.sub,
      orgNodeId: deviation.indicator?.ownerNodeId ?? null,
      requiresDecision: withoutPlan,
      recommendedAction: withoutPlan ? 'Analisar a causa e criar o plano de ação' : 'Acompanhar o plano até a eficácia',
      availableActions: [{ key: 'open', label: 'Abrir desvio', href: `/deviations/${deviation.id}` }, VISION],
      context: { severity: deviation.severity, withoutPlan },
      sourceCreatedAt: deviation.createdAt,
      sourceUpdatedAt: deviation.updatedAt,
    };
  });
}

/** Planos concluídos aguardando a verificação de eficácia pelo responsável. */
export async function collectEffectivenessChecks(prisma: PrismaService, me: AuthPayload): Promise<ConnectedDraft[]> {
  const rows = await prisma.actionPlan.findMany({
    where: {
      companyId: me.companyId,
      deletedAt: null,
      responsibleUserId: me.sub,
      status: { in: ['DONE', 'DONE_LATE'] },
      effectivenessStatus: { in: ['PENDING', 'IN_REVIEW'] },
    },
    select: { id: true, title: true, completedAt: true, ownerNodeId: true, effectivenessStatus: true, createdAt: true, updatedAt: true },
    take: 100,
  });
  return rows.map((action) => ({
    sourceModule: 'actions',
    sourceEntityType: 'ACTION_PLAN',
    sourceEntityId: action.id,
    itemType: 'EFFECTIVENESS_CHECK',
    title: `Verificar eficácia: ${action.title}`,
    summary: action.effectivenessStatus === 'IN_REVIEW' ? 'Eficácia em avaliação' : 'Plano concluído, eficácia ainda não verificada',
    status: action.effectivenessStatus === 'IN_REVIEW' ? 'IN_PROGRESS' : 'OPEN',
    criticality: 'MEDIUM',
    dueAt: null,
    assignedUserId: me.sub,
    orgNodeId: action.ownerNodeId,
    requiresDecision: true,
    requiresEvidence: true,
    recommendedAction: 'Comparar o resultado do indicador com o esperado e registrar a eficácia',
    availableActions: [{ key: 'open', label: 'Verificar eficácia', href: `/actions/${action.id}?tab=eficacia` }, VISION],
    context: { completedAt: action.completedAt },
    sourceCreatedAt: action.createdAt,
    sourceUpdatedAt: action.updatedAt,
  }));
}

/** Objetivos de OKR do usuário, em ciclo vigente, sem check-in na semana. */
export async function collectOkrCheckins(prisma: PrismaService, me: AuthPayload, now = new Date()): Promise<ConnectedDraft[]> {
  const week = isoWeekRef(now);
  const rows = await prisma.oKRObjective.findMany({
    where: {
      deletedAt: null,
      ownerUserId: me.sub,
      status: { notIn: ['DONE', 'CANCELLED'] },
      cycle: { companyId: me.companyId, active: true, startsAt: { lte: now }, endsAt: { gte: now } },
      checkins: { none: { weekRef: week } },
    },
    select: { id: true, name: true, ownerNodeId: true, createdAt: true, updatedAt: true, cycle: { select: { name: true } } },
    take: 50,
  });
  return rows.map((objective) => ({
    sourceModule: 'okrs',
    sourceEntityType: 'OKR_OBJECTIVE',
    sourceEntityId: objective.id,
    itemType: 'OKR_CHECKIN',
    title: `Check-in semanal: ${objective.name}`,
    summary: `${objective.cycle.name} · semana ${week.slice(-2)} sem check-in`,
    status: 'OPEN',
    criticality: 'MEDIUM',
    dueAt: null,
    assignedUserId: me.sub,
    orgNodeId: objective.ownerNodeId,
    recommendedAction: 'Registrar progresso e confiança da semana',
    availableActions: [{ key: 'open', label: 'Fazer check-in', href: entity360Href('OKR_OBJECTIVE', objective.id) ?? '/okrs' }, VISION],
    context: { weekRef: week },
    sourceCreatedAt: objective.createdAt,
    sourceUpdatedAt: objective.updatedAt,
  }));
}

/** Acompanhamentos definidos na Reunião Mensal sob responsabilidade do usuário. */
export async function collectMonthlyFollowUps(prisma: PrismaService, me: AuthPayload): Promise<ConnectedDraft[]> {
  const rows = await prisma.monthlyMeetingFollowUp.findMany({
    where: {
      ownerUserId: me.sub,
      status: { in: ['OPEN', 'IN_PROGRESS'] },
      meeting: { companyId: me.companyId, deletedAt: null },
    },
    select: {
      id: true, title: true, status: true, dueDate: true, createdAt: true, updatedAt: true, actionPlanId: true,
      meeting: { select: { id: true, title: true, periodRef: true } },
    },
    take: 100,
  });
  return rows.map((followUp) => ({
    sourceModule: 'monthly-results',
    sourceEntityType: 'MONTHLY_FOLLOW_UP',
    sourceEntityId: followUp.id,
    itemType: 'MONTHLY_FOLLOW_UP',
    title: followUp.title,
    summary: `Acompanhamento da ${followUp.meeting.title} (${monthLabel(followUp.meeting.periodRef)})`,
    status: followUp.status === 'IN_PROGRESS' ? 'IN_PROGRESS' : 'OPEN',
    criticality: 'MEDIUM',
    dueAt: followUp.dueDate,
    assignedUserId: me.sub,
    recommendedAction: 'Executar o combinado na reunião e atualizar o andamento',
    availableActions: [
      { key: 'open', label: 'Abrir reunião mensal', href: `/monthly-results/${followUp.meeting.id}` },
      ...(followUp.actionPlanId ? [{ key: 'plan', label: 'Abrir plano', href: `/actions/${followUp.actionPlanId}` }] : []),
    ],
    context: { meetingId: followUp.meeting.id, periodRef: followUp.meeting.periodRef },
    sourceCreatedAt: followUp.createdAt,
    sourceUpdatedAt: followUp.updatedAt,
  }));
}

/** Marcos de projetos gerenciados pelo usuário: atrasados ou vencendo em 7 dias. */
export async function collectProjectMilestones(prisma: PrismaService, me: AuthPayload, now = new Date()): Promise<ConnectedDraft[]> {
  const horizon = new Date(now.getTime() + 7 * 86400_000);
  const rows = await prisma.projectMilestone.findMany({
    where: {
      done: false,
      dueDate: { lte: horizon },
      project: { companyId: me.companyId, deletedAt: null, managerId: me.sub, status: { in: ['PLANNED', 'IN_PROGRESS', 'ON_HOLD'] } },
    },
    select: { id: true, name: true, dueDate: true, project: { select: { id: true, name: true, code: true } } },
    orderBy: { dueDate: 'asc' },
    take: 100,
  });
  return rows.map((milestone) => {
    const late = milestone.dueDate.getTime() < now.getTime();
    return {
      sourceModule: 'projects',
      sourceEntityType: 'PROJECT_MILESTONE',
      sourceEntityId: milestone.id,
      itemType: 'PROJECT_MILESTONE',
      title: `Marco: ${milestone.name}`,
      summary: `${milestone.project.code ? `${milestone.project.code} · ` : ''}${milestone.project.name}${late ? ' · atrasado' : ''}`,
      status: 'OPEN',
      criticality: late ? 'HIGH' : 'MEDIUM',
      dueAt: milestone.dueDate,
      assignedUserId: me.sub,
      recommendedAction: late ? 'Concluir o marco ou replanejar o cronograma' : 'Preparar a entrega do marco',
      availableActions: [{ key: 'open', label: 'Abrir projeto', href: `/projects/${milestone.project.id}?tab=cronograma` }],
      context: { projectId: milestone.project.id, late },
    };
  });
}

/** Pendências de impacto atribuídas ao usuário (Central de Impactos). */
export async function collectImpactReviews(prisma: PrismaService, me: AuthPayload): Promise<ConnectedDraft[]> {
  const rows = await prisma.impactAnalysisItem.findMany({
    where: { companyId: me.companyId, responsibleUserId: me.sub, status: 'PENDING' },
    select: {
      id: true, affectedEntityType: true, impactReason: true, recommendedAction: true, impactLevel: true, dueDate: true, createdAt: true,
      impactAnalysis: { select: { changeSummary: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  if (!rows.length) return [];
  return rows.map((item) => ({
    sourceModule: 'vision360',
    sourceEntityType: 'IMPACT_ITEM',
    sourceEntityId: item.id,
    itemType: 'IMPACT_REVIEW',
    title: `Revisar impacto: ${item.impactAnalysis.changeSummary}`.slice(0, 240),
    summary: item.impactReason ?? 'Mudança em registro relacionado exige revisão',
    status: 'OPEN',
    criticality: ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].includes(item.impactLevel) ? item.impactLevel : 'MEDIUM',
    dueAt: item.dueDate,
    assignedUserId: me.sub,
    requiresDecision: true,
    recommendedAction: item.recommendedAction ?? 'Revisar o registro afetado e marcar a pendência como resolvida',
    availableActions: [{ key: 'open', label: 'Abrir na Central de Impactos', href: `/central-impactos?item=${item.id}` }],
    sourceCreatedAt: item.createdAt,
  }));
}

