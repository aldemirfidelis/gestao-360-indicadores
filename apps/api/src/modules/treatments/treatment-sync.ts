import { ActionStatus, TreatmentStatus, type Prisma } from '@prisma/client';

type Db = Prisma.TransactionClient | { treatmentCase: Prisma.TransactionClient['treatmentCase']; actionPlan: Prisma.TransactionClient['actionPlan'] };

export const FINAL_ACTION_STATUSES: ActionStatus[] = [
  ActionStatus.DONE,
  ActionStatus.DONE_LATE,
  ActionStatus.CANCELLED,
  ActionStatus.EFFECTIVE,
  ActionStatus.INEFFECTIVE,
];

/** Situações em que a tratativa já foi decidida e não deve ser sobrescrita por eventos de planos. */
const SETTLED: TreatmentStatus[] = [
  TreatmentStatus.RESOLVED,
  TreatmentStatus.CONCLUDED,
  TreatmentStatus.UNRESOLVED,
  TreatmentStatus.IGNORED_TEMPORARILY,
];

/** Situações iniciais que avançam quando a causa é analisada. */
const BEFORE_ANALYSIS: TreatmentStatus[] = [TreatmentStatus.OUT_OF_GOAL, TreatmentStatus.AWAITING_CAUSE_ANALYSIS];

/** Tratativa do indicador no período do desvio (a chave única da tratativa é indicador + período). */
export async function findTreatmentFor(db: Db, companyId: string, indicatorId: string, periodRef: string) {
  return db.treatmentCase.findFirst({
    where: { companyId, indicatorId, periodRef },
    select: { id: true, status: true, deviationId: true },
  });
}

/**
 * Liga o desvio recém-aberto à tratativa do mesmo indicador/período (se ainda
 * não houver desvio ligado). Retorna o id da tratativa, quando existe.
 */
export async function linkDeviationToTreatment(
  db: Db,
  input: { companyId: string; indicatorId: string; periodRef: string; deviationId: string },
): Promise<string | null> {
  const treatment = await findTreatmentFor(db, input.companyId, input.indicatorId, input.periodRef);
  if (!treatment) return null;
  if (!treatment.deviationId) {
    await db.treatmentCase.update({ where: { id: treatment.id }, data: { deviationId: input.deviationId } });
  }
  return treatment.id;
}

/** A análise de causa do desvio avança a tratativa que ainda aguardava análise. */
export async function markTreatmentAnalyzed(db: Db, treatmentId: string, analysisId?: string | null) {
  const treatment = await db.treatmentCase.findUnique({ where: { id: treatmentId }, select: { status: true, analysisId: true } });
  if (!treatment || !BEFORE_ANALYSIS.includes(treatment.status)) return;
  await db.treatmentCase.update({
    where: { id: treatmentId },
    data: { status: TreatmentStatus.CAUSE_ANALYSIS_CREATED, ...(analysisId && !treatment.analysisId ? { analysisId } : {}) },
  });
}

/** Situação da tratativa a partir dos seus planos (mesma regra do módulo de planos). */
export function treatmentStatusFromActions(actions: Array<{ status: ActionStatus; dueDate: Date | null }>, now = new Date()): TreatmentStatus | null {
  if (!actions.length) return null;
  if (actions.every((action) => FINAL_ACTION_STATUSES.includes(action.status))) return TreatmentStatus.AWAITING_REEVALUATION;
  if (actions.some((action) => action.dueDate && action.dueDate < now && !FINAL_ACTION_STATUSES.includes(action.status))) {
    return TreatmentStatus.ACTIONS_OVERDUE;
  }
  return TreatmentStatus.ACTIONS_IN_PROGRESS;
}

/** Recalcula a tratativa pelos planos ligados a ela, sem desfazer decisões já tomadas. */
export async function syncTreatmentFromActions(db: Db, treatmentId: string): Promise<void> {
  const [treatment, actions] = await Promise.all([
    db.treatmentCase.findUnique({ where: { id: treatmentId }, select: { status: true } }),
    db.actionPlan.findMany({ where: { treatmentId, deletedAt: null }, select: { status: true, dueDate: true } }),
  ]);
  if (!treatment || SETTLED.includes(treatment.status)) return;
  const status = treatmentStatusFromActions(actions);
  if (status && status !== treatment.status) {
    await db.treatmentCase.update({ where: { id: treatmentId }, data: { status } });
  }
}
