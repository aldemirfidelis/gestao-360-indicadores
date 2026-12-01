import { describe, it, expect, vi } from 'vitest';
import { UserRoleEnum } from '@prisma/client';
import { WorkItemAggregationService } from './work-item-aggregation.service';
import { WorkItemPriorityService } from './work-item-priority.service';
import type { AuthPayload } from '../auth/auth.types';

const me: AuthPayload = { sub: 'u1', email: 'u@x.com', name: 'U', role: UserRoleEnum.ANALYST, companyId: 'c1' };

function makePrisma(over: { actions?: unknown[]; actionTasks?: unknown[] } = {}) {
  const empty = () => ({ findMany: vi.fn().mockResolvedValue([]) });
  return {
    // Planos ativos (coletor de ações); a consulta de eficácia pendente não retorna nada aqui.
    actionPlan: { findMany: vi.fn().mockImplementation(async ({ where }: any) => (where?.effectivenessStatus ? [] : over.actions ?? [])) },
    actionTask: { findMany: vi.fn().mockResolvedValue(over.actionTasks ?? []) },
    projectTask: empty(),
    workflowTask: empty(),
    workflowApproval: empty(),
    meeting: empty(),
    document: empty(),
    documentEditRequest: empty(),
    documentWorkflowStep: empty(),
    documentWorkflow: empty(),
    documentReadConfirmation: empty(),
    documentChangeRequest: empty(),
    audit: empty(),
    auditFinding: empty(),
    formSubmission: empty(),
    riskRegister: empty(),
    nonConformity: empty(),
    indicatorResult: empty(),
    notification: empty(),
    // Coletores da Conexão 360.
    indicator: empty(),
    deviation: empty(),
    oKRObjective: empty(),
    monthlyMeetingFollowUp: empty(),
    projectMilestone: empty(),
    impactAnalysisItem: empty(),
    closedMonth: { findFirst: vi.fn().mockResolvedValue(null) },
    userDelegation: { findMany: vi.fn().mockResolvedValue([]) },
    workItemIndex: {
      upsert: vi.fn().mockResolvedValue({}),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    // rebuildForUser agrupa upserts + deleteMany numa unica transacao.
    $transaction: vi.fn().mockImplementation((ops: unknown[]) => Promise.all(ops)),
  } as any;
}

describe('WorkItemAggregationService', () => {
  it('GED: só a etapa sequencial ativa aparece; leitura e pedido de alteração têm seus links', async () => {
    const prisma = makePrisma();
    const document = { id: 'd1', code: 'POP-001', title: 'Procedimento', status: 'WAITING_REVIEW', version: 1, orgNodeId: null, createdAt: new Date(), updatedAt: new Date() };
    const step = { id: 's2', documentId: 'd1', versionId: 'v1', role: 'REVIEW', stepOrder: 2, document, dueAt: null };
    prisma.documentWorkflowStep.findMany.mockImplementation(async ({ where }: any) => where.userId ? [step] : [{ ...step, id: 's1', stepOrder: 1 }, step]);
    prisma.documentWorkflow.findMany.mockResolvedValue([{ documentId: 'd1', mode: 'SEQUENTIAL' }]);
    prisma.documentReadConfirmation.findMany.mockResolvedValue([{ id: 'read1', document: { ...document, status: 'PUBLISHED' }, dueAt: null }]);
    prisma.documentChangeRequest.findMany.mockResolvedValue([{ id: 'request1', document, reason: 'Atualizar o procedimento' }]);
    const svc = new WorkItemAggregationService(prisma, new WorkItemPriorityService());
    const waiting = await (svc as any).collectDocuments(me);
    expect(waiting.map((item: any) => item.sourceEntityType)).toEqual(['DOCUMENT_READ', 'DOCUMENT_CHANGE_REQUEST']);
    expect(waiting[0].availableActions[0].href).toBe('/documents/d1/leitor');
    expect(waiting[1].availableActions[0].href).toBe('/documents/d1?tab=solicitacoes');
    prisma.documentWorkflow.findMany.mockResolvedValue([{ documentId: 'd1', mode: 'PARALLEL' }]);
    const parallel = await (svc as any).collectDocuments(me);
    expect(parallel[0].title).toBe('Revisar: POP-001 · Procedimento');
    expect(parallel[0].availableActions[0].href).toBe('/documents/d1?tab=fluxo');
    expect(parallel[0].requiresDecision).toBe(true);
  });

  it('agrega uma ação atrasada como OVERDUE_ACTION, faz upsert e poda os obsoletos', async () => {
    const past = new Date(Date.now() - 5 * 86_400_000);
    const prisma = makePrisma({
      actions: [{
        id: 'a1', title: 'Plano X', status: 'IN_PROGRESS', criticality: 'HIGH', priority: 'HIGH',
        dueDate: past, ownerNodeId: 'n1', progress: 20, evidenceRequired: false, origin: 'MANUAL',
        createdAt: new Date(), updatedAt: new Date(),
      }],
    });
    const svc = new WorkItemAggregationService(prisma, new WorkItemPriorityService());

    const count = await svc.rebuildForUser(me);

    expect(count).toBe(1);
    expect(prisma.workItemIndex.upsert).toHaveBeenCalledTimes(1);
    const arg = prisma.workItemIndex.upsert.mock.calls[0][0];
    expect(arg.where.dedupeKey).toBe('ACTION_PLAN:a1:OVERDUE_ACTION:u1');
    expect(arg.create.itemType).toBe('OVERDUE_ACTION');
    expect(arg.create.overdueDays).toBeGreaterThan(0);
    expect(arg.create.assignedUserId).toBe('u1');
    expect(prisma.workItemIndex.deleteMany).toHaveBeenCalledTimes(1);
  });

  it('sem itens: poda tudo do usuário', async () => {
    const prisma = makePrisma();
    const svc = new WorkItemAggregationService(prisma, new WorkItemPriorityService());
    const count = await svc.rebuildForUser(me);
    expect(count).toBe(0);
    expect(prisma.workItemIndex.upsert).not.toHaveBeenCalled();
    expect(prisma.workItemIndex.deleteMany).toHaveBeenCalledTimes(1);
  });

  it('materializa cada tarefa de plano como item individual vinculado à origem', async () => {
    const prisma = makePrisma({
      actionTasks: [{
        id: 'task-a1',
        actionId: 'a1',
        title: 'Validar evidências',
        dueDate: new Date(Date.now() + 86_400_000),
        startDate: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        action: {
          title: 'Plano X',
          ownerNodeId: 'n1',
          priority: 'HIGH',
          criticality: 'HIGH',
          evidenceRequired: true,
        },
      }],
    });
    const svc = new WorkItemAggregationService(prisma, new WorkItemPriorityService());

    const count = await svc.rebuildForUser(me);

    expect(count).toBe(1);
    const arg = prisma.workItemIndex.upsert.mock.calls[0][0];
    expect(arg.where.dedupeKey).toBe('ACTION_TASK:task-a1:TASK:u1');
    expect(arg.create.requiresEvidence).toBe(true);
    expect(arg.create.availableActions[0].href).toBe('/actions/a1');
  });

  it('materializa itens delegados para o substituto sem alterar a origem', async () => {
    const future = new Date(Date.now() + 5 * 86_400_000);
    const prisma = makePrisma();
    prisma.userDelegation.findMany.mockResolvedValue([{
      id: 'del1',
      delegatorUserId: 'u2',
      reason: 'Férias',
      delegator: { id: 'u2', name: 'Delegante', email: 'd@x.com', role: UserRoleEnum.COLLABORATOR },
    }]);
    prisma.actionPlan.findMany.mockImplementation(({ where }: any) => {
      if (where.responsibleUserId === 'u2' && !where.effectivenessStatus) return Promise.resolve([{
        id: 'a2', title: 'Plano delegado', status: 'IN_PROGRESS', criticality: 'HIGH', priority: 'HIGH',
        dueDate: future, ownerNodeId: 'n1', progress: 10, evidenceRequired: false, origin: 'MANUAL',
        createdAt: new Date(), updatedAt: new Date(),
      }]);
      return Promise.resolve([]);
    });
    const svc = new WorkItemAggregationService(prisma, new WorkItemPriorityService());

    const count = await svc.rebuildForUser(me);

    expect(count).toBe(1);
    const arg = prisma.workItemIndex.upsert.mock.calls[0][0];
    expect(arg.where.dedupeKey).toBe('ACTION_PLAN:a2:TASK:u1');
    expect(arg.create.assignedUserId).toBe('u1');
    expect(arg.create.isDelegated).toBe(true);
    expect(arg.create.delegatedFromUserId).toBe('u2');
    expect(arg.create.contextData.delegatedFromName).toBe('Delegante');
  });

  // ---------- Coletores de Recrutamento e C&S ----------

  function withGrants(prisma: any, keys: string[]) {
    prisma.user = {
      findUnique: vi.fn().mockResolvedValue({
        permissions: keys.map((key) => ({ permission: { key } })),
        accessProfile: null,
      }),
    };
    return prisma;
  }

  it('recrutamento: aprovador recebe requisições SUBMITTED, exceto as próprias e as com aprovador nomeado alheio', async () => {
    const prisma = withGrants(makePrisma(), ['recruit:requisition:approve']);
    const base = { priority: 'NORMAL', orgNodeId: 'n1', openingsRequested: 1, createdAt: new Date(), updatedAt: new Date() };
    prisma.recruitRequisition = {
      findMany: vi.fn().mockImplementation(({ where }: any) => {
        if (where.status === 'SUBMITTED') {
          return Promise.resolve([
            { id: 'r1', code: 'RQ-1', requesterId: 'u2', approvals: [{ order: 1, role: 'RH', decision: null, approverId: null }], ...base },
            { id: 'r2', code: 'RQ-2', requesterId: 'u1', approvals: [{ order: 1, role: 'RH', decision: null, approverId: null }], ...base },
            { id: 'r3', code: 'RQ-3', requesterId: 'u3', approvals: [{ order: 1, role: 'RH', decision: null, approverId: 'u9' }], ...base },
          ]);
        }
        return Promise.resolve([]);
      }),
    };
    const svc = new WorkItemAggregationService(prisma, new WorkItemPriorityService());

    const drafts = await (svc as any).collectRecruitment(me);
    const count = drafts.length;

    expect(count).toBe(1);
    const arg = { create: drafts[0], where: { dedupeKey: `${drafts[0].sourceEntityType}:${drafts[0].sourceEntityId}:${drafts[0].itemType}:${me.sub}` } };
    expect(arg.where.dedupeKey).toBe('RECRUIT_REQUISITION:r1:RECRUIT_REQUISITION_APPROVAL:u1');
    expect(arg.create.requiresDecision).toBe(true);
    expect(arg.create.availableActions[0].href).toBe('/recrutamento');
  });

  it('recrutamento: proposta fora da faixa pendente vira item de decisão com link da vaga', async () => {
    const prisma = withGrants(makePrisma(), ['recruit:offer:approve']);
    prisma.recruitRequisition = { findMany: vi.fn().mockResolvedValue([]) };
    prisma.recruitOffer = {
      findMany: vi.fn().mockResolvedValue([{
        id: 'o1', revision: 2, salaryAmountCents: 700000, expiresAt: null, createdAt: new Date(), updatedAt: new Date(),
        application: { id: 'app1', candidate: { name: 'Maria' }, posting: { id: 'p1', title: 'Analista' } },
      }]),
    };
    const svc = new WorkItemAggregationService(prisma, new WorkItemPriorityService());

    const drafts = await (svc as any).collectRecruitment(me);
    const count = drafts.length;

    expect(count).toBe(1);
    const arg = { create: drafts[0], where: { dedupeKey: `${drafts[0].sourceEntityType}:${drafts[0].sourceEntityId}:${drafts[0].itemType}:${me.sub}` } };
    expect(arg.where.dedupeKey).toBe('RECRUIT_OFFER:o1:RECRUIT_OFFER_APPROVAL:u1');
    expect(arg.create.title).toContain('Maria');
    expect(arg.create.availableActions[0].href).toBe('/recrutamento/vagas/p1');
  });

  it('C&S: movimentação REQUESTED vira item para o aprovador, mas não para o próprio solicitante', async () => {
    const prisma = withGrants(makePrisma(), ['compensation:movements:approve']);
    prisma.compensationMovementRequest = {
      findMany: vi.fn().mockResolvedValue([
        { id: 'm1', protocol: 'MOV-1', type: 'MERITO', reason: 'Mérito anual', monthlyImpact: 350.5, requesterId: 'u2', effectiveAt: new Date(), createdAt: new Date(), updatedAt: new Date() },
        { id: 'm2', protocol: 'MOV-2', type: 'PROMOCAO', reason: 'Promoção', monthlyImpact: null, requesterId: 'u1', effectiveAt: new Date(), createdAt: new Date(), updatedAt: new Date() },
      ]),
    };
    const svc = new WorkItemAggregationService(prisma, new WorkItemPriorityService());

    const drafts = await (svc as any).collectCompensation(me);
    const count = drafts.length;

    expect(count).toBe(1);
    const arg = { create: drafts[0], where: { dedupeKey: `${drafts[0].sourceEntityType}:${drafts[0].sourceEntityId}:${drafts[0].itemType}:${me.sub}` } };
    expect(arg.where.dedupeKey).toBe('COMPENSATION_MOVEMENT:m1:COMPENSATION_MOVEMENT_APPROVAL:u1');
    expect(arg.create.availableActions[0].href).toBe('/cargos-salarios/aprovacoes');
    expect(arg.create.requesterUserId).toBe('u2');
  });

  it('módulos suspensos não disparam consultas de fila mesmo com permissões', async () => {
    const prisma = withGrants(makePrisma(), ['recruit:offer:approve', 'compensation:movements:approve']);
    prisma.recruitOffer = { findMany: vi.fn() };
    prisma.compensationMovementRequest = { findMany: vi.fn() };
    prisma.recruitRequisition = { findMany: vi.fn().mockResolvedValue([]) };
    const svc = new WorkItemAggregationService(prisma, new WorkItemPriorityService());

    const count = await svc.rebuildForUser(me);

    expect(count).toBe(0);
    expect(prisma.recruitOffer.findMany).not.toHaveBeenCalled();
    expect(prisma.compensationMovementRequest.findMany).not.toHaveBeenCalled();
  });

  it('revisões de processo respeitam a disponibilidade do módulo da empresa', async () => {
    const prisma = { processArtifact: { findMany: vi.fn().mockResolvedValue([]) } };
    const portal = { getEffectiveConfig: vi.fn().mockResolvedValue({ modules: [{ code: 'processes', unavailable: true, allowedRoles: [] }] }) };
    const svc = new WorkItemAggregationService(prisma as any, new WorkItemPriorityService(), { listAreaFilter: async () => null } as any, { me: async () => ({ permissions: ['processes:view'] }) } as any, portal as any);
    expect(await (svc as any).collectProcessReviews(me)).toEqual([]);
    expect(prisma.processArtifact.findMany).not.toHaveBeenCalled();
    portal.getEffectiveConfig.mockResolvedValue({ modules: [{ code: 'processes', unavailable: false, allowedRoles: [] }] });
    await (svc as any).collectProcessReviews(me);
    expect(prisma.processArtifact.findMany).toHaveBeenCalledOnce();
  });

  it('fonte com falha: preserva os itens antigos (não poda o índice neste ciclo)', async () => {
    const prisma = makePrisma();
    prisma.deviation.findMany.mockRejectedValue(new Error('conexão perdida'));
    const svc = new WorkItemAggregationService(prisma, new WorkItemPriorityService());
    await svc.rebuildForUser(me);
    expect(prisma.workItemIndex.deleteMany).not.toHaveBeenCalled();
  });

  it('Conexão 360: indicador a alimentar vira item "Lançar resultado" do mês anterior', async () => {
    const prisma = makePrisma();
    prisma.indicator.findMany.mockResolvedValue([
      { id: 'i1', name: 'Produtividade', code: 'PRD', ownerNodeId: 'a1', createdAt: new Date('2026-01-01'), updatedAt: new Date('2026-01-01') },
    ]);
    const { collectIndicatorFeeds } = await import('./connected-collectors');
    const items = await collectIndicatorFeeds(prisma, me, new Date('2026-11-30T15:00:00Z'));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ itemType: 'INDICATOR_FEED', title: 'Lançar resultado de out/2026: PRD · Produtividade' });
    expect(items[0].availableActions[0].href).toBe('/indicators/i1?launch=2026-10');
    const where = prisma.indicator.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ companyId: 'c1', periodicity: 'MONTHLY', feedKind: 'MANUAL' });
    expect(where.results).toEqual({ none: { periodRef: '2026-10', status: { in: ['FILLED', 'APPROVED'] } } });
  });

  it('Conexão 360: mês fechado não gera pendência de lançamento', async () => {
    const prisma = makePrisma();
    prisma.closedMonth.findFirst.mockResolvedValue({ id: 'closed' });
    const { collectIndicatorFeeds } = await import('./connected-collectors');
    expect(await collectIndicatorFeeds(prisma, me, new Date('2026-11-30T15:00:00Z'))).toEqual([]);
    expect(prisma.indicator.findMany).not.toHaveBeenCalled();
  });
});
