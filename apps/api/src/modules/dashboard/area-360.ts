import { isProductModuleActive } from '@g360/shared';
import type { PrismaService } from '../../prisma/prisma.service';
import { previousMonthRef } from '../my-day/connected-collectors';

const FINAL_ACTION = ['DONE', 'DONE_LATE', 'CANCELLED', 'EFFECTIVE', 'INEFFECTIVE'];
const OPEN_DEVIATION = ['OPEN', 'IN_ANALYSIS', 'WAITING_ACTION', 'IN_PROGRESS'];
const OPEN_TREATMENT = [
  'OUT_OF_GOAL',
  'AWAITING_CAUSE_ANALYSIS',
  'CAUSE_ANALYSIS_CREATED',
  'MEETING_SCHEDULED',
  'MEETING_COMPLETED',
  'ACTION_PLAN_CREATED',
  'ACTIONS_IN_PROGRESS',
  'ACTIONS_OVERDUE',
  'AWAITING_EVIDENCE',
  'AWAITING_REEVALUATION',
  'REOPENED',
];
const DOC_IN_FORCE = ['PUBLISHED', 'NEAR_EXPIRATION', 'PERIODIC_REVIEW'];
const DOC_IN_WORKFLOW = ['WAITING_REVIEW', 'REVIEW', 'IN_REVIEW', 'ADJUSTMENTS_REQUESTED', 'REVIEWED', 'WAITING_APPROVAL', 'IN_APPROVAL', 'APPROVED'];

/**
 * Visão 360 de uma área (e suas subáreas) para o Painel Executivo: estratégia,
 * OKRs, execução, melhoria contínua, processos, documentos e ritos, lidos dos
 * próprios módulos. Só contagens; o detalhe fica na tela de cada módulo.
 */
export async function buildArea360(prisma: PrismaService, companyId: string, areaIds: string[], now = new Date()) {
  const inAreas = { in: areaIds };
  const viaIndicator = { indicator: { ownerNodeId: inAreas, deletedAt: null } };
  const soon = new Date(now.getTime() + 7 * 86400_000);
  const periodRef = previousMonthRef(now);
  const processesActive = isProductModuleActive('processes');
  const documentsActive = isProductModuleActive('documents');
  const p = prisma as any;

  const [
    objectivesByStatus,
    okrsByStatus,
    actionsOpen,
    actionsOverdue,
    effectivenessPending,
    deviationsOpen,
    deviationsCritical,
    deviationsWithoutPlan,
    treatmentsOpen,
    treatmentsAwaiting,
    projectsActive,
    projectsLate,
    processesTotal,
    processesInReview,
    documentsInForce,
    documentsInWorkflow,
    documentsExpiring,
    meetingsNext,
    monthlyIndicators,
    monthlyFed,
  ] = await Promise.all([
    p.strategicObjective.groupBy({
      by: ['status'],
      where: {
        deletedAt: null,
        active: true,
        map: { companyId, deletedAt: null },
        OR: [{ ownerNodeId: inAreas }, { orgNodeLinks: { some: { orgNodeId: inAreas, deletedAt: null } } }],
      },
      _count: { _all: true },
    }),
    p.oKRObjective.groupBy({
      by: ['status'],
      where: { deletedAt: null, ownerNodeId: inAreas, cycle: { companyId, active: true, startsAt: { lte: now }, endsAt: { gte: now } } },
      _count: { _all: true },
    }),
    p.actionPlan.count({ where: { companyId, deletedAt: null, ownerNodeId: inAreas, status: { notIn: FINAL_ACTION } } }),
    p.actionPlan.count({ where: { companyId, deletedAt: null, ownerNodeId: inAreas, status: { notIn: FINAL_ACTION }, dueDate: { lt: now } } }),
    p.actionPlan.count({
      where: { companyId, deletedAt: null, ownerNodeId: inAreas, status: { in: ['DONE', 'DONE_LATE'] }, effectivenessStatus: { in: ['PENDING', 'IN_REVIEW'] } },
    }),
    p.deviation.count({ where: { companyId, deletedAt: null, status: { in: OPEN_DEVIATION }, ...viaIndicator } }),
    p.deviation.count({ where: { companyId, deletedAt: null, status: { in: OPEN_DEVIATION }, severity: 'CRITICAL', ...viaIndicator } }),
    p.deviation.count({ where: { companyId, deletedAt: null, status: { in: OPEN_DEVIATION }, actions: { none: { deletedAt: null } }, ...viaIndicator } }),
    p.treatmentCase.count({ where: { companyId, status: { in: OPEN_TREATMENT }, ...viaIndicator } }),
    p.treatmentCase.count({ where: { companyId, status: { in: ['OUT_OF_GOAL', 'AWAITING_CAUSE_ANALYSIS'] }, ...viaIndicator } }),
    p.project.count({ where: { companyId, deletedAt: null, status: { in: ['PLANNED', 'IN_PROGRESS', 'ON_HOLD'] }, ...viaIndicator } }),
    p.project.count({ where: { companyId, deletedAt: null, status: { in: ['PLANNED', 'IN_PROGRESS', 'ON_HOLD'] }, endsAt: { lt: now }, ...viaIndicator } }),
    processesActive ? p.process.count({ where: { companyId, deletedAt: null, orgNodeId: inAreas, status: { not: 'ARCHIVED' } } }) : 0,
    processesActive
      ? p.process.count({
          where: { companyId, deletedAt: null, orgNodeId: inAreas, OR: [{ status: 'UNDER_REVIEW' }, { artifacts: { some: { state: 'IN_REVIEW' } } }] },
        })
      : 0,
    documentsActive ? p.document.count({ where: { companyId, deletedAt: null, orgNodeId: inAreas, status: { in: DOC_IN_FORCE } } }) : 0,
    documentsActive ? p.document.count({ where: { companyId, deletedAt: null, orgNodeId: inAreas, status: { in: DOC_IN_WORKFLOW } } }) : 0,
    documentsActive ? p.document.count({ where: { companyId, deletedAt: null, orgNodeId: inAreas, status: { in: ['NEAR_EXPIRATION', 'EXPIRED'] } } }) : 0,
    p.meeting.count({
      where: {
        companyId,
        deletedAt: null,
        status: 'SCHEDULED',
        startsAt: { gte: now, lte: soon },
        OR: [{ indicator: { ownerNodeId: inAreas } }, { deviation: { indicator: { ownerNodeId: inAreas } } }],
      },
    }),
    p.indicator.count({ where: { companyId, deletedAt: null, status: 'ACTIVE', periodicity: 'MONTHLY', ownerNodeId: inAreas } }),
    p.indicatorResult.count({
      where: {
        periodRef,
        status: { in: ['FILLED', 'APPROVED'] },
        indicator: { companyId, deletedAt: null, status: 'ACTIVE', periodicity: 'MONTHLY', ownerNodeId: inAreas },
      },
    }),
  ]);

  const byStatus = (rows: Array<{ status: string; _count: { _all: number } }>) =>
    Object.fromEntries(rows.map((row) => [row.status, row._count._all])) as Record<string, number>;
  const objectives = byStatus(objectivesByStatus);
  const okrs = byStatus(okrsByStatus);
  const sum = (values: Record<string, number>) => Object.values(values).reduce((total, value) => total + value, 0);

  return {
    periodRef,
    strategy: {
      total: sum(objectives),
      onTrack: (objectives.ON_TRACK ?? 0) + (objectives.DONE ?? 0),
      atRisk: objectives.AT_RISK ?? 0,
      offTrack: objectives.OFF_TRACK ?? 0,
    },
    okrs: { total: sum(okrs), onTrack: (okrs.ON_TRACK ?? 0) + (okrs.DONE ?? 0), atRisk: okrs.AT_RISK ?? 0, offTrack: okrs.OFF_TRACK ?? 0 },
    feeding: { total: monthlyIndicators, fed: Math.min(monthlyFed, monthlyIndicators), pending: Math.max(0, monthlyIndicators - monthlyFed) },
    actions: { open: actionsOpen, overdue: actionsOverdue, effectivenessPending },
    deviations: { open: deviationsOpen, critical: deviationsCritical, withoutPlan: deviationsWithoutPlan },
    treatments: { open: treatmentsOpen, awaitingAnalysis: treatmentsAwaiting },
    projects: { active: projectsActive, late: projectsLate },
    processes: processesActive ? { total: processesTotal, inReview: processesInReview } : null,
    documents: documentsActive ? { inForce: documentsInForce, inWorkflow: documentsInWorkflow, expiring: documentsExpiring } : null,
    meetings: { next7Days: meetingsNext },
  };
}
