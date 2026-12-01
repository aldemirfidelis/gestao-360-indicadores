import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Vision360Service } from './vision360.service';

const COMPANY = 'company-1';
const admin = { sub: 'admin-1', companyId: COMPANY, role: 'SUPER_ADMIN', email: 'a@x', name: 'Admin' } as any;
const analyst = { sub: 'user-1', companyId: COMPANY, role: 'ANALYST', email: 'u@x', name: 'Analista' } as any;
const demo = { ...analyst, accessProfileCode: 'DEMO_PUBLIC' } as any;

const indicatorRow = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: `Indicador ${id}`,
  code: `IND-${id}`,
  status: 'ACTIVE',
  updatedAt: new Date('2026-11-01'),
  deletedAt: null,
  responsibleUserId: 'resp-1',
  responsibleUser: { id: 'resp-1', name: 'Responsável' },
  ownerNodeId: 'area-1',
  ownerNode: { id: 'area-1', name: 'Área 1' },
  results: [{ light: 'RED' }],
  sharedAreas: [],
  ...extra,
});

const actionRow = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: `Plano ${id}`,
  status: 'IN_PROGRESS',
  dueDate: null,
  updatedAt: new Date('2026-11-02'),
  deletedAt: null,
  responsibleUserId: 'resp-2',
  responsibleUser: { id: 'resp-2', name: 'Executor' },
  ownerNodeId: 'area-2',
  ownerNode: { id: 'area-2', name: 'Área 2' },
  ...extra,
});

function makePrisma(overrides: Record<string, any> = {}) {
  const prisma: any = {
    indicator: { findFirst: vi.fn().mockResolvedValue(null), findMany: vi.fn().mockResolvedValue([]) },
    actionPlan: { findFirst: vi.fn(), findMany: vi.fn().mockResolvedValue([]), create: vi.fn().mockResolvedValue({ id: 'plan-new' }) },
    deviation: { findFirst: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
    relationshipLink: {
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: 'link-1', ...data })),
      update: vi.fn().mockResolvedValue({ id: 'link-1' }),
    },
    relationshipAuditLog: { create: vi.fn().mockResolvedValue({}) },
    documentRelation: { findMany: vi.fn().mockResolvedValue([]) },
    user: {
      findUnique: vi.fn().mockResolvedValue({ permissions: [], accessProfile: { permissions: [] } }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    orgNode: { findMany: vi.fn().mockResolvedValue([{ id: 'area-1', name: 'Área 1', parentId: null }]) },
    company: { findUnique: vi.fn().mockResolvedValue({ name: 'Empresa', tradeName: 'Empresa X' }) },
    impactAnalysis: { create: vi.fn().mockResolvedValue({ id: 'analysis-1' }) },
    impactAnalysisItem: {
      create: vi.fn().mockResolvedValue({ id: 'item-1' }),
      findFirst: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      updateManyAndReturn: vi.fn().mockImplementation(({ data }: any) => Promise.resolve([{ id: 'item-1', ...data }])),
    },
    notification: { create: vi.fn().mockResolvedValue({}) },
    ...overrides,
  };
  prisma.$transaction = vi.fn().mockImplementation((fn: any) => fn(prisma));
  return prisma;
}

function grant(prisma: any, keys: string[]) {
  prisma.user.findUnique.mockResolvedValue({
    permissions: keys.map((key) => ({ permission: { key } })),
    accessProfile: { permissions: [] },
  });
}

const access = (areas: string[] | null = null) => ({ listAreaFilter: vi.fn().mockResolvedValue(areas) }) as any;

describe('Vision360Service — Conexão 360', () => {
  beforeEach(() => vi.clearAllMocks());

  describe('tipos', () => {
    it('aceita apelidos legados e recusa tipos desconhecidos ou de módulos suspensos', () => {
      const service = new Vision360Service(makePrisma(), access());
      expect(service.resolveType('sector')).toBe('ORG_NODE');
      expect(service.resolveType('action')).toBe('ACTION_PLAN');
      expect(() => service.resolveType('REQUISITO')).toThrow(BadRequestException);
      expect(() => service.resolveType('RISK')).toThrow(NotFoundException);
    });
  });

  describe('vínculos manuais', () => {
    it('cria vínculo entre registros da empresa, com tipos canônicos e trilha na mesma transação', async () => {
      const prisma = makePrisma();
      prisma.indicator.findFirst.mockResolvedValue(indicatorRow('ind-1'));
      prisma.actionPlan.findFirst.mockResolvedValue(actionRow('plan-1'));
      const service = new Vision360Service(prisma, access());

      const link = await service.addLink(admin, {
        sourceEntityType: 'indicator',
        sourceEntityId: 'ind-1',
        targetEntityType: 'ACTION',
        targetEntityId: 'plan-1',
        relationshipType: 'monitora',
        criticality: 'HIGH',
        isMandatory: false,
        notes: ' Acompanha a meta ',
      });

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.relationshipLink.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          companyId: COMPANY,
          sourceEntityType: 'INDICATOR',
          targetEntityType: 'ACTION_PLAN',
          relationshipType: 'monitora',
          notes: 'Acompanha a meta',
          createdById: 'admin-1',
        }),
      });
      expect(prisma.relationshipAuditLog.create).toHaveBeenCalled();
      expect(link.id).toBe('link-1');
    });

    it('não vincula registro de outra empresa (o destino não é encontrado no escopo da empresa)', async () => {
      const prisma = makePrisma();
      prisma.indicator.findFirst.mockResolvedValue(indicatorRow('ind-1'));
      prisma.actionPlan.findFirst.mockResolvedValue(null);
      const service = new Vision360Service(prisma, access());
      await expect(
        service.addLink(admin, {
          sourceEntityType: 'INDICATOR', sourceEntityId: 'ind-1', targetEntityType: 'ACTION_PLAN', targetEntityId: 'plan-de-outra-empresa',
          relationshipType: 'monitora', criticality: 'MEDIUM', isMandatory: false,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.actionPlan.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ companyId: COMPANY }) }));
      expect(prisma.relationshipLink.create).not.toHaveBeenCalled();
    });

    it('recusa duplicidade com 409, auto vínculo, tipo de relação inválido e demonstração', async () => {
      const prisma = makePrisma();
      prisma.indicator.findFirst.mockResolvedValue(indicatorRow('ind-1'));
      prisma.actionPlan.findFirst.mockResolvedValue(actionRow('plan-1'));
      prisma.relationshipLink.findFirst.mockResolvedValue({ id: 'existing' });
      const service = new Vision360Service(prisma, access());
      const base = { sourceEntityType: 'INDICATOR', sourceEntityId: 'ind-1', targetEntityType: 'ACTION_PLAN', targetEntityId: 'plan-1', relationshipType: 'monitora', criticality: 'MEDIUM' as const, isMandatory: false };

      await expect(service.addLink(admin, base)).rejects.toBeInstanceOf(ConflictException);
      await expect(service.addLink(admin, { ...base, targetEntityType: 'INDICATOR', targetEntityId: 'ind-1' })).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.addLink(admin, { ...base, relationshipType: 'qualquer_coisa' })).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.addLink(demo, base)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('protege ambos os registros ao remover um vínculo manual', async () => {
      const prisma = makePrisma();
      prisma.indicator.findFirst.mockResolvedValue(indicatorRow('ind-1'));
      prisma.actionPlan.findFirst.mockResolvedValue(actionRow('plan-1'));
      prisma.relationshipLink.findFirst.mockResolvedValue({
        id: 'link-1', sourceEntityType: 'INDICATOR', sourceEntityId: 'ind-1',
        targetEntityType: 'ACTION_PLAN', targetEntityId: 'plan-1',
      });
      grant(prisma, ['indicators:view', 'vision360:manage']);
      const service = new Vision360Service(prisma, access());

      await expect(service.removeLink(analyst, 'link-1')).rejects.toBeInstanceOf(ForbiddenException);
      await service.removeLink(admin, 'link-1');
      expect(prisma.relationshipLink.update).toHaveBeenCalledTimes(1);
    });
  });

  describe('Visão 360° do registro', () => {
    it('agrupa vínculos automáticos por módulo e esconde detalhes sem permissão do módulo de destino', async () => {
      const prisma = makePrisma();
      // 1ª chamada: resumo do registro aberto; 2ª: vínculos automáticos.
      prisma.indicator.findFirst
        .mockResolvedValueOnce(indicatorRow('ind-1'))
        .mockResolvedValueOnce({
          ownerNode: { id: 'area-1', name: 'Área 1', code: null, type: 'SECTOR', active: true, deletedAt: null },
          strategicObjective: null,
          strategicObjectiveLinks: [],
          keyResults: [],
          deviations: [],
          treatmentCases: [],
          actions: [actionRow('plan-1')],
          meetings: [],
          projects: [],
          processes: [],
          processIntegrations: [],
          documents: [],
          childRelations: [],
          parentRelations: [],
          monthlyMeetingIndicators: [],
        });
      grant(prisma, ['indicators:view', 'vision360:view']);
      const service = new Vision360Service(prisma, access(null));

      const view = await service.getLinks(analyst, 'INDICATOR', 'ind-1');

      expect(view.summary.statusLabel).toBe('Fora da meta');
      expect(view.summary.tone).toBe('red');
      expect(view.groups.map((group) => group.type)).toEqual(['ORG_NODE', 'ACTION_PLAN']);
      const plan = view.groups[1].items[0];
      expect(plan.restricted).toBe(true);
      expect(plan.id).toBe('');
      expect(plan.linkId).toMatch(/^restricted-/);
      expect(plan.name).toBe('Registro relacionado com acesso restrito');
      expect(plan.href).toBeNull();
      expect(view.totals).toMatchObject({ all: 2, restricted: 1 });
      expect(view.permissions.canManageLinks).toBe(false);
    });

    it('bloqueia a consulta do registro aberto fora das áreas do usuário', async () => {
      const prisma = makePrisma();
      prisma.indicator.findFirst.mockResolvedValue(indicatorRow('ind-1', { ownerNodeId: 'area-9' }));
      grant(prisma, ['indicators:view', 'vision360:view']);
      const service = new Vision360Service(prisma, access(['area-1']));
      await expect(service.getLinks(analyst, 'INDICATOR', 'ind-1')).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('libera indicador compartilhado com uma área do usuário', async () => {
      const prisma = makePrisma();
      prisma.indicator.findFirst
        .mockResolvedValueOnce(indicatorRow('ind-1', { ownerNodeId: 'area-9', sharedAreas: [{ orgNodeId: 'area-1' }] }))
        .mockResolvedValueOnce(null);
      grant(prisma, ['indicators:view', 'vision360:view']);
      const service = new Vision360Service(prisma, access(['area-1']));
      const view = await service.getLinks(analyst, 'INDICATOR', 'ind-1');
      expect(view.summary.id).toBe('ind-1');
    });
  });

  describe('análise de impacto', () => {
    it('limita a profundidade, não propaga por áreas e suaviza o impacto indireto', async () => {
      const prisma = makePrisma();
      prisma.indicator.findFirst
        .mockResolvedValueOnce(indicatorRow('ind-1'))
        .mockResolvedValueOnce({
          ownerNode: { id: 'area-1', name: 'Área 1', type: 'SECTOR', active: true, deletedAt: null },
          deviations: [{ id: 'dev-1', number: 7, title: 'Desvio 7', status: 'OPEN', deletedAt: null, indicator: { ownerNodeId: 'area-1', ownerNode: { name: 'Área 1' } } }],
          actions: [],
        });
      prisma.deviation.findFirst.mockResolvedValue({
        indicator: indicatorRow('ind-1'),
        actions: [actionRow('plan-1')],
        treatmentCases: [],
        meetings: [],
        analyses: [],
        processIntegrations: [],
      });
      const service = new Vision360Service(prisma, access());

      const impacts = await service.simulateImpact(admin, 'INDICATOR', 'ind-1', 99);

      expect(impacts.some((impact) => impact.affectedEntityType === 'ORG_NODE')).toBe(false);
      const deviation = impacts.find((impact) => impact.affectedEntityId === 'dev-1')!;
      const plan = impacts.find((impact) => impact.affectedEntityId === 'plan-1')!;
      expect(deviation).toMatchObject({ depth: 1, impactLevel: 'CRITICAL', isMandatory: true, affectedTypeLabel: 'Desvio' });
      expect(plan).toMatchObject({ depth: 2, impactLevel: 'HIGH', relationshipPath: 'Indicador ➔ Desvio ➔ Plano de ação' });
    });

    it('aplica o escopo do usuário à raiz e aos registros afetados pela simulação', async () => {
      const prisma = makePrisma();
      grant(prisma, ['indicators:view', 'vision360:impact']);
      prisma.indicator.findFirst
        .mockResolvedValueOnce(indicatorRow('ind-1', { ownerNodeId: 'area-9' }))
        .mockResolvedValueOnce(indicatorRow('ind-1'))
        .mockResolvedValueOnce({ actions: [actionRow('plan-1')] });
      const service = new Vision360Service(prisma, access(['area-1']));

      await expect(service.simulateImpact(analyst, 'INDICATOR', 'ind-1')).rejects.toBeInstanceOf(ForbiddenException);
      await expect(service.simulateImpact(analyst, 'INDICATOR', 'ind-1')).resolves.toEqual([]);
      expect(prisma.actionPlan.findFirst).not.toHaveBeenCalled();
    });

    it('recusa responsável de outra empresa e registra plano ligado ao registro afetado', async () => {
      const prisma = makePrisma();
      prisma.indicator.findFirst.mockResolvedValue(indicatorRow('ind-1'));
      prisma.indicator.findMany.mockResolvedValue([indicatorRow('ind-2')]);
      const service = new Vision360Service(prisma, access());
      const dto = {
        sourceEntityType: 'INDICATOR', sourceEntityId: 'ind-1', operationType: 'UPDATE' as const, changeSummary: 'Meta revista',
        impactLevel: 'HIGH' as const, justification: 'Novo orçamento',
        affectedItems: [{ affectedEntityType: 'INDICATOR', affectedEntityId: 'ind-2', impactLevel: 'HIGH' as const, requiresReview: true, requiresTask: true, responsibleUserId: 'user-x', impactReason: 'Compõe o indicador' }],
      };

      grant(prisma, ['indicators:view', 'vision360:impact']);
      prisma.indicator.findMany.mockResolvedValueOnce([indicatorRow('ind-2', { ownerNodeId: 'area-9' })]);
      prisma.user.findMany.mockResolvedValueOnce([{ id: 'user-x' }]);
      await expect(new Vision360Service(prisma, access(['area-1'])).saveImpactAnalysis(analyst, dto)).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.$transaction).not.toHaveBeenCalled();

      prisma.user.findMany.mockResolvedValueOnce([]);
      await expect(service.saveImpactAnalysis(admin, dto)).rejects.toBeInstanceOf(BadRequestException);

      prisma.user.findMany.mockResolvedValueOnce([{ id: 'user-x' }]);
      await service.saveImpactAnalysis(admin, dto);
      expect(prisma.actionPlan.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          origin: 'RELATIONSHIP_MAP',
          originRefId: 'item-1',
          indicatorId: 'ind-2',
          ownerNodeId: 'area-1',
          responsibleUserId: 'user-x',
          title: 'Revisão de impacto: indicador "Indicador ind-2"',
        }),
      });
      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ userId: 'user-x', link: '/central-impactos?item=item-1' }),
      });
    });
  });

  describe('pendências de impacto', () => {
    it('o responsável resolve a própria pendência com data, autor e observação', async () => {
      const prisma = makePrisma();
      prisma.impactAnalysisItem.findFirst.mockResolvedValue({ id: 'item-1', status: 'PENDING', responsibleUserId: 'user-1', affectedEntityType: 'INDICATOR', affectedEntityId: 'ind-2' });
      const service = new Vision360Service(prisma, access());
      await service.resolvePendingImpact(analyst, 'item-1', ' Meta ajustada ');
      expect(prisma.impactAnalysisItem.updateManyAndReturn).toHaveBeenCalledWith({
        where: { id: 'item-1', companyId: COMPANY, status: 'PENDING', responsibleUserId: 'user-1' },
        data: expect.objectContaining({ status: 'RESOLVED', resolvedById: 'user-1', resolutionNote: 'Meta ajustada', resolvedAt: expect.any(Date) }),
      });
    });

    it('impede terceiros sem permissão e pendência já resolvida', async () => {
      const prisma = makePrisma();
      const service = new Vision360Service(prisma, access());
      prisma.impactAnalysisItem.findFirst.mockResolvedValueOnce({ id: 'item-1', status: 'PENDING', responsibleUserId: 'outra-pessoa' });
      await expect(service.resolvePendingImpact(analyst, 'item-1')).rejects.toBeInstanceOf(ForbiddenException);
      prisma.impactAnalysisItem.findFirst.mockResolvedValueOnce({ id: 'item-1', status: 'RESOLVED', responsibleUserId: 'user-1' });
      await expect(service.resolvePendingImpact(analyst, 'item-1')).rejects.toBeInstanceOf(ConflictException);
    });

    it('preserva a resolução registrada por outra requisição simultânea', async () => {
      const prisma = makePrisma();
      prisma.impactAnalysisItem.findFirst.mockResolvedValue({ id: 'item-1', status: 'PENDING', responsibleUserId: 'user-1' });
      prisma.impactAnalysisItem.updateManyAndReturn.mockResolvedValue([]);
      const service = new Vision360Service(prisma, access());

      await expect(service.resolvePendingImpact(analyst, 'item-1')).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.relationshipAuditLog.create).not.toHaveBeenCalled();
    });

    it('sem permissão de gestão, "todas" vira "minhas"', async () => {
      const prisma = makePrisma();
      const service = new Vision360Service(prisma, access());
      await service.getPendingImpacts(analyst, { scope: 'all' });
      expect(prisma.impactAnalysisItem.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ companyId: COMPANY, responsibleUserId: 'user-1', status: 'PENDING' }),
      }));
    });
  });
});
