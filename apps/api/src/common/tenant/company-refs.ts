import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service';

/**
 * Referências que um registro pode apontar. Cada uma é conferida contra a
 * empresa da sessão: um id de outra empresa nunca vira vínculo (e, portanto,
 * nunca expõe dados alheios numa leitura posterior com `include`).
 */
export type CompanyRefKind =
  | 'indicator'
  | 'deviation'
  | 'meeting'
  | 'treatment'
  | 'strategicObjective'
  | 'okrObjective'
  | 'orgNode'
  | 'user'
  | 'indicatorResult'
  | 'analysis'
  | 'branch'
  | 'project'
  | 'process';

const LABELS: Record<CompanyRefKind, string> = {
  indicator: 'Indicador',
  deviation: 'Desvio',
  meeting: 'Reunião',
  treatment: 'Tratativa',
  strategicObjective: 'Objetivo estratégico',
  okrObjective: 'Objetivo de OKR',
  orgNode: 'Área',
  user: 'Responsável',
  indicatorResult: 'Resultado do indicador',
  analysis: 'Análise de causa',
  branch: 'Filial',
  project: 'Projeto',
  process: 'Processo',
};

function lookup(prisma: PrismaService, kind: CompanyRefKind, companyId: string, id: string): Promise<unknown> {
  const p = prisma as any;
  const select = { id: true };
  switch (kind) {
    case 'indicator':
      return p.indicator.findFirst({ where: { id, companyId, deletedAt: null }, select });
    case 'deviation':
      return p.deviation.findFirst({ where: { id, companyId, deletedAt: null }, select });
    case 'meeting':
      return p.meeting.findFirst({ where: { id, companyId, deletedAt: null }, select });
    case 'treatment':
      return p.treatmentCase.findFirst({ where: { id, companyId }, select });
    case 'strategicObjective':
      return p.strategicObjective.findFirst({ where: { id, deletedAt: null, map: { companyId } }, select });
    case 'okrObjective':
      return p.oKRObjective.findFirst({ where: { id, deletedAt: null, cycle: { companyId } }, select });
    case 'orgNode':
      return p.orgNode.findFirst({ where: { id, companyId, deletedAt: null }, select });
    case 'user':
      return p.user.findFirst({ where: { id, companyId, deletedAt: null }, select });
    case 'indicatorResult':
      return p.indicatorResult.findFirst({ where: { id, indicator: { companyId } }, select });
    case 'analysis':
      return p.deviationAnalysis.findFirst({ where: { id, deviation: { companyId } }, select });
    case 'branch':
      return p.branch.findFirst({ where: { id, companyId }, select });
    case 'project':
      return p.project.findFirst({ where: { id, companyId, deletedAt: null }, select });
    case 'process':
      return p.process.findFirst({ where: { id, companyId, deletedAt: null }, select });
    default:
      return Promise.resolve(null);
  }
}

/** Valida em paralelo cada referência informada (vazias e nulas são ignoradas). */
export async function assertCompanyRefs(
  prisma: PrismaService,
  companyId: string,
  refs: Partial<Record<CompanyRefKind, string | null | undefined>>,
): Promise<void> {
  const entries = Object.entries(refs).filter(
    (entry): entry is [CompanyRefKind, string] => typeof entry[1] === 'string' && entry[1].trim().length > 0,
  );
  await Promise.all(
    entries.map(async ([kind, id]) => {
      if (!(await lookup(prisma, kind, companyId, id.trim()))) {
        throw new BadRequestException(`${LABELS[kind]} informado(a) não existe nesta empresa.`);
      }
    }),
  );
}
