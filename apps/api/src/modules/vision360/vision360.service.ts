import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ActionOrigin, ActionPriority, ActionStatus, NotificationKind } from '@prisma/client';
import {
  CRITICALITY_360_LABELS,
  ENTITY_360,
  ENTITY_360_ORDER,
  PUBLIC_DEMO_PROFILE,
  RELATION_360_TYPES,
  entity360Href,
  isEntity360Active,
  normalizeEntity360Type,
  orgNodeTypeLabel,
  status360,
  type Criticality360,
  type Entity360HrefContext,
  type Entity360Type,
  type Tone360,
} from '@g360/shared';
import { Workbook } from 'exceljs';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessService } from '../access/access.service';
import type { AuthPayload } from '../auth/auth.types';
import type { DocumentAccessService } from '../documents/document-access.service';
import type { AddLinkInput, ImpactAnalysisInput } from './vision360.dto';

/** Itens por grupo de vínculo (o painel indica quando a lista foi cortada). */
const LIMIT = 30;
const MAX_IMPACT_DEPTH = 3;
const MAX_IMPACT_EXPANSIONS = 25;
const MAX_IMPACT_RESULTS = 150;
const FINAL_ACTION_STATUSES: ActionStatus[] = ['DONE', 'DONE_LATE', 'CANCELLED', 'EFFECTIVE', 'INEFFECTIVE'];
/** Tipos que dão contexto mas não propagam impacto (evita "a área inteira" como afetada). */
const CONTEXT_ONLY: Entity360Type[] = ['ORG_NODE', 'MONTHLY_MEETING'];

export interface Node360 {
  type: Entity360Type;
  typeLabel: string;
  id: string;
  name: string;
  code: string | null;
  status: string | null;
  statusLabel: string;
  tone: Tone360;
  responsibleId: string | null;
  responsibleName: string | null;
  areaId: string | null;
  areaName: string | null;
  /** Áreas que também enxergam o registro (indicador compartilhado). */
  extraAreaIds?: string[];
  href: string | null;
  updatedAt: Date | null;
}

export interface Edge360 extends Node360 {
  linkId: string;
  origin: 'AUTOMATIC' | 'MANUAL';
  relation: string;
  relationLabel: string;
  criticality: Criticality360;
  criticalityLabel: string;
  mandatory: boolean;
  restricted: boolean;
  notes: string | null;
}

export interface Group360 {
  type: Entity360Type;
  label: string;
  items: Edge360[];
  truncated: boolean;
}

interface BaseNode {
  id: string;
  name: string;
  code: string | null;
  status: string | null;
  responsibleId: string | null;
  responsibleName: string | null;
  areaId: string | null;
  areaName: string | null;
  updatedAt: Date | null;
  light?: string | null;
  dueDate?: Date | null;
  hrefCtx?: Entity360HrefContext;
  extraAreaIds?: string[];
  deleted?: boolean;
}

interface RawEdge {
  type: Entity360Type;
  row: Record<string, any> | null | undefined;
  relation: string;
  criticality: Criticality360;
  mandatory?: boolean;
  label?: string | null;
}

/** Rótulo da relação vista a partir do registro aberto. */
const AUTO_RELATIONS: Record<string, string> = {
  area_responsavel: 'Área responsável',
  contribui_para: 'Contribui para o objetivo',
  alimenta_kr: 'Alimenta resultado-chave',
  originou_desvio: 'Originou o desvio',
  tratativa: 'Tratativa do período',
  plano_vinculado: 'Plano de ação vinculado',
  discutido_em: 'Discutido em reunião',
  projeto_vinculado: 'Projeto vinculado',
  mede_processo: 'Mede o processo',
  documento_relacionado: 'Documento relacionado',
  compoe: 'Compõe o indicador',
  composto_por: 'Composto pelo indicador',
  pauta_mensal: 'Pauta da Reunião Mensal',
  medido_por: 'Medido pelo indicador',
  desdobrado_em: 'Desdobrado em',
  impacta: 'Impacta o objetivo',
  impactado_por: 'Impactado pelo objetivo',
  processo_relacionado: 'Processo relacionado',
  desdobra_objetivo: 'Desdobra o objetivo estratégico',
  contribui_para_okr: 'Contribui para o OKR',
  originado_por: 'Originado pelo indicador',
  trata_desvio: 'Trata o desvio',
  tratado_por: 'Tratado pelo plano',
  definido_em: 'Definido na reunião',
  melhoria_do_processo: 'Melhoria do processo',
  plano_do_projeto: 'Plano de ação do projeto',
  integracao_processo: 'Vínculo do processo',
  subordinada_a: 'Subordinada a',
  unidade_subordinada: 'Unidade subordinada',
  registro_da_area: 'Registro da área',
  area_da_reuniao: 'Área apresentada',
  indicador_da_reuniao: 'Indicador apresentado',
  plano_da_reuniao: 'Plano acompanhado',
};

const USER = { select: { id: true, name: true } } as const;
const AREA = { select: { id: true, name: true } } as const;

const SEL = {
  INDICATOR: {
    id: true, name: true, code: true, status: true, updatedAt: true, deletedAt: true,
    responsibleUserId: true, responsibleUser: USER, ownerNodeId: true, ownerNode: AREA,
    results: { orderBy: { periodDate: 'desc' }, take: 1, select: { light: true } },
    sharedAreas: { select: { orgNodeId: true } },
  },
  STRATEGIC_OBJECTIVE: {
    id: true, name: true, status: true, updatedAt: true, deletedAt: true, mapId: true,
    responsible: true, responsibleUserId: true, responsibleUser: USER, ownerNodeId: true, ownerNode: AREA,
  },
  OKR_OBJECTIVE: {
    id: true, name: true, status: true, updatedAt: true, deletedAt: true,
    ownerName: true, ownerUserId: true, ownerUser: USER, ownerNodeId: true, ownerNode: AREA,
  },
  DEVIATION: {
    id: true, number: true, title: true, status: true, dueDate: true, updatedAt: true, deletedAt: true,
    responsibleUserId: true, responsibleUser: USER, indicator: { select: { ownerNodeId: true, ownerNode: AREA } },
  },
  TREATMENT: {
    id: true, title: true, status: true, periodRef: true, updatedAt: true, indicatorId: true,
    indicator: { select: { ownerNodeId: true, ownerNode: AREA, responsibleUserId: true, responsibleUser: USER } },
  },
  ACTION_PLAN: {
    id: true, title: true, status: true, dueDate: true, updatedAt: true, deletedAt: true,
    responsibleUserId: true, responsibleUser: USER, ownerNodeId: true, ownerNode: AREA,
  },
  PROJECT: {
    id: true, name: true, code: true, status: true, endsAt: true, updatedAt: true, deletedAt: true,
    responsible: true, managerId: true, manager: USER, indicator: { select: { ownerNodeId: true, ownerNode: AREA } },
  },
  PROCESS: {
    id: true, name: true, code: true, number: true, status: true, updatedAt: true, deletedAt: true,
    ownerUserId: true, owner: USER, orgNodeId: true, orgNode: AREA,
  },
  DOCUMENT: {
    id: true, title: true, code: true, number: true, status: true, updatedAt: true, deletedAt: true,
    ownerUserId: true, owner: USER, orgNodeId: true, orgNode: AREA,
  },
  MEETING: {
    id: true, title: true, status: true, startsAt: true, updatedAt: true, deletedAt: true,
    responsibleUserId: true, responsibleUser: USER,
    indicator: { select: { ownerNodeId: true, ownerNode: AREA } },
    deviation: { select: { indicator: { select: { ownerNodeId: true, ownerNode: AREA } } } },
  },
  MONTHLY_MEETING: { id: true, title: true, periodRef: true, status: true, updatedAt: true, deletedAt: true, responsibleUserId: true },
  ORG_NODE: {
    id: true, name: true, code: true, type: true, active: true, updatedAt: true, deletedAt: true,
    parentId: true, responsibleUserId: true, responsibleUser: USER,
  },
  RISK: {
    id: true, title: true, status: true, updatedAt: true, deletedAt: true,
    responsibleUserId: true, responsibleUser: USER, orgNodeId: true, orgNode: AREA,
  },
  NON_CONFORMITY: {
    id: true, title: true, status: true, updatedAt: true, deletedAt: true,
    responsibleUserId: true, responsibleUser: USER, orgNodeId: true, orgNode: AREA,
  },
  AUDIT: {
    id: true, title: true, code: true, number: true, status: true, updatedAt: true, deletedAt: true,
    leadAuditorUserId: true, leadAuditor: USER, orgNodeId: true, orgNode: AREA,
  },
} as const;

type Raw = Record<string, any>;
const pick = (r: Raw): Pick<BaseNode, 'id' | 'updatedAt' | 'deleted'> => ({
  id: r.id,
  updatedAt: r.updatedAt ?? null,
  deleted: Boolean(r.deletedAt),
});

const MAP: Record<Entity360Type, (r: Raw) => BaseNode> = {
  INDICATOR: (r) => ({
    ...pick(r), name: r.name, code: r.code ?? null, status: r.status ?? null,
    responsibleId: r.responsibleUserId ?? null, responsibleName: r.responsibleUser?.name ?? null,
    areaId: r.ownerNodeId ?? null, areaName: r.ownerNode?.name ?? null, light: r.results?.[0]?.light ?? 'GRAY',
    extraAreaIds: (r.sharedAreas ?? []).map((link: Raw) => link.orgNodeId),
  }),
  STRATEGIC_OBJECTIVE: (r) => ({
    ...pick(r), name: r.name, code: null, status: r.status ?? null,
    responsibleId: r.responsibleUserId ?? null, responsibleName: r.responsibleUser?.name ?? r.responsible ?? null,
    areaId: r.ownerNodeId ?? null, areaName: r.ownerNode?.name ?? null, hrefCtx: { mapId: r.mapId ?? null },
  }),
  OKR_OBJECTIVE: (r) => ({
    ...pick(r), name: r.name, code: null, status: r.status ?? null,
    responsibleId: r.ownerUserId ?? null, responsibleName: r.ownerUser?.name ?? r.ownerName ?? null,
    areaId: r.ownerNodeId ?? null, areaName: r.ownerNode?.name ?? null,
  }),
  DEVIATION: (r) => ({
    ...pick(r), name: r.title, code: r.number != null ? `DESV-${r.number}` : null, status: r.status ?? null,
    responsibleId: r.responsibleUserId ?? null, responsibleName: r.responsibleUser?.name ?? null,
    areaId: r.indicator?.ownerNodeId ?? null, areaName: r.indicator?.ownerNode?.name ?? null, dueDate: r.dueDate ?? null,
  }),
  TREATMENT: (r) => ({
    ...pick(r), name: r.title, code: r.periodRef ?? null, status: r.status ?? null,
    responsibleId: r.indicator?.responsibleUserId ?? null, responsibleName: r.indicator?.responsibleUser?.name ?? null,
    areaId: r.indicator?.ownerNodeId ?? null, areaName: r.indicator?.ownerNode?.name ?? null,
    hrefCtx: { indicatorId: r.indicatorId ?? null },
  }),
  ACTION_PLAN: (r) => ({
    ...pick(r), name: r.title, code: null, status: r.status ?? null,
    responsibleId: r.responsibleUserId ?? null, responsibleName: r.responsibleUser?.name ?? null,
    areaId: r.ownerNodeId ?? null, areaName: r.ownerNode?.name ?? null, dueDate: r.dueDate ?? null,
  }),
  PROJECT: (r) => ({
    ...pick(r), name: r.name, code: r.code ?? null, status: r.status ?? null,
    responsibleId: r.managerId ?? null, responsibleName: r.manager?.name ?? r.responsible ?? null,
    areaId: r.indicator?.ownerNodeId ?? null, areaName: r.indicator?.ownerNode?.name ?? null, dueDate: r.endsAt ?? null,
  }),
  PROCESS: (r) => ({
    ...pick(r), name: r.name, code: r.code ?? (r.number != null ? `PROC-${r.number}` : null), status: r.status ?? null,
    responsibleId: r.ownerUserId ?? null, responsibleName: r.owner?.name ?? null,
    areaId: r.orgNodeId ?? null, areaName: r.orgNode?.name ?? null,
  }),
  DOCUMENT: (r) => ({
    ...pick(r), name: r.title, code: r.code ?? (r.number != null ? `DOC-${r.number}` : null), status: r.status ?? null,
    responsibleId: r.ownerUserId ?? null, responsibleName: r.owner?.name ?? null,
    areaId: r.orgNodeId ?? null, areaName: r.orgNode?.name ?? null,
  }),
  MEETING: (r) => {
    const area = r.indicator ?? r.deviation?.indicator ?? null;
    return {
      ...pick(r), name: r.title, code: null, status: r.status ?? null,
      responsibleId: r.responsibleUserId ?? null, responsibleName: r.responsibleUser?.name ?? null,
      areaId: area?.ownerNodeId ?? null, areaName: area?.ownerNode?.name ?? null,
    };
  },
  MONTHLY_MEETING: (r) => ({
    ...pick(r), name: r.title, code: r.periodRef ?? null, status: r.status ?? null,
    responsibleId: r.responsibleUserId ?? null, responsibleName: null, areaId: null, areaName: null,
  }),
  ORG_NODE: (r) => ({
    ...pick(r), name: r.name, code: r.code ?? orgNodeTypeLabel(r.type), status: r.active === false ? 'INACTIVE' : 'ACTIVE',
    responsibleId: r.responsibleUserId ?? null, responsibleName: r.responsibleUser?.name ?? null,
    areaId: r.id, areaName: r.name,
  }),
  RISK: (r) => ({
    ...pick(r), name: r.title, code: null, status: r.status ?? null,
    responsibleId: r.responsibleUserId ?? null, responsibleName: r.responsibleUser?.name ?? null,
    areaId: r.orgNodeId ?? null, areaName: r.orgNode?.name ?? null,
  }),
  NON_CONFORMITY: (r) => ({
    ...pick(r), name: r.title, code: null, status: r.status ?? null,
    responsibleId: r.responsibleUserId ?? null, responsibleName: r.responsibleUser?.name ?? null,
    areaId: r.orgNodeId ?? null, areaName: r.orgNode?.name ?? null,
  }),
  AUDIT: (r) => ({
    ...pick(r), name: r.title, code: r.code ?? (r.number != null ? `AUD-${r.number}` : null), status: r.status ?? null,
    responsibleId: r.leadAuditorUserId ?? null, responsibleName: r.leadAuditor?.name ?? null,
    areaId: r.orgNodeId ?? null, areaName: r.orgNode?.name ?? null,
  }),
};

/** Visão de quem consulta: permissões efetivas e áreas por módulo (com cache por requisição). */
interface Viewer {
  me: AuthPayload;
  superAdmin: boolean;
  has(key: string): boolean;
  canView(type: Entity360Type): boolean;
  areaFilter(module: string): Promise<string[] | null>;
  documentIds(ids: string[]): Promise<Set<string>>;
}

export interface PendingImpactView {
  id: string;
  impactAnalysisId: string;
  status: string;
  sourceType: string;
  sourceTypeLabel: string;
  sourceId: string;
  sourceHref: string | null;
  operation: string;
  operationLabel: string;
  changeSummary: string;
  justification: string | null;
  affectedType: string;
  affectedTypeLabel: string;
  affectedId: string;
  affectedName: string;
  affectedHref: string | null;
  relationshipPath: string | null;
  reason: string | null;
  recommendedAction: string | null;
  criticality: string;
  criticalityLabel: string;
  responsible: string;
  responsibleId: string | null;
  dueDate: Date | null;
  createdAt: Date;
  createdBy: string;
  resolvedAt: Date | null;
  resolvedBy: string | null;
  resolutionNote: string | null;
  canResolve: boolean;
}

const OPERATION_LABELS: Record<string, string> = { UPDATE: 'Alteração', DELETE: 'Exclusão', INACTIVE: 'Inativação' };

@Injectable()
export class Vision360Service {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    // GED ativo: a visibilidade de documento segue as regras do próprio GED (área + confidencialidade).
    @Optional() @Inject('parked.documents.access') private readonly documentAccess?: DocumentAccessService,
  ) {}

  // ---------------------------------------------------------------------------
  // Tipos, carga e montagem dos nós
  // ---------------------------------------------------------------------------

  /** Tipo canônico ativo, ou 400/404 com mensagem clara. */
  resolveType(raw: string | null | undefined): Entity360Type {
    const type = normalizeEntity360Type(raw);
    if (!type) throw new BadRequestException(`Tipo de registro "${raw ?? ''}" não é reconhecido pela Visão 360°.`);
    if (!isEntity360Active(type)) throw new NotFoundException(`${ENTITY_360[type].plural}: módulo aguardando reativação.`);
    return type;
  }

  private model(type: Entity360Type): any {
    const p = this.prisma as any;
    const models: Record<Entity360Type, any> = {
      INDICATOR: p.indicator,
      STRATEGIC_OBJECTIVE: p.strategicObjective,
      OKR_OBJECTIVE: p.oKRObjective,
      DEVIATION: p.deviation,
      TREATMENT: p.treatmentCase,
      ACTION_PLAN: p.actionPlan,
      PROJECT: p.project,
      PROCESS: p.process,
      DOCUMENT: p.document,
      MEETING: p.meeting,
      MONTHLY_MEETING: p.monthlyMeeting,
      ORG_NODE: p.orgNode,
      RISK: p.riskRegister,
      NON_CONFORMITY: p.nonConformity,
      AUDIT: p.audit,
    };
    return models[type];
  }

  /** Filtro de empresa de cada tipo (objetivos e OKRs herdam a empresa do mapa/ciclo). */
  private scopeWhere(type: Entity360Type, companyId: string, id: string | { in: string[] }) {
    switch (type) {
      case 'STRATEGIC_OBJECTIVE':
        return { id, deletedAt: null, map: { companyId, deletedAt: null } };
      case 'OKR_OBJECTIVE':
        return { id, deletedAt: null, cycle: { companyId } };
      case 'TREATMENT':
        return { id, companyId };
      default:
        return { id, companyId, deletedAt: null };
    }
  }

  /** Filtro só de empresa (busca). */
  private companyWhere(type: Entity360Type, companyId: string) {
    const { id: _id, ...rest } = this.scopeWhere(type, companyId, '') as Raw;
    return rest;
  }

  toNode(type: Entity360Type, row: Raw): Node360 {
    const base = MAP[type](row);
    const status = status360(type, base.status, { light: base.light, dueDate: base.dueDate ?? null });
    return {
      type,
      typeLabel: ENTITY_360[type].label,
      id: base.id,
      name: base.name ?? 'Sem título',
      code: base.code,
      status: type === 'INDICATOR' ? base.light ?? base.status : base.status,
      statusLabel: status.label,
      tone: status.tone,
      responsibleId: base.responsibleId,
      responsibleName: base.responsibleName,
      areaId: base.areaId,
      areaName: base.areaName,
      ...(base.extraAreaIds?.length ? { extraAreaIds: base.extraAreaIds } : {}),
      href: entity360Href(type, base.id, base.hrefCtx ?? {}),
      updatedAt: base.updatedAt,
    };
  }

  /** Carrega um registro da empresa (404 quando não existe ou é de outra empresa). */
  async loadNode(companyId: string, type: Entity360Type, id: string): Promise<Node360> {
    const row = await this.model(type).findFirst({ where: this.scopeWhere(type, companyId, id), select: SEL[type] });
    if (!row) throw new NotFoundException(`${ENTITY_360[type].label} não encontrado(a) nesta empresa.`);
    return this.toNode(type, row);
  }

  /** Carrega vários registros de tipos variados numa consulta por tipo. */
  private async loadNodes(companyId: string, refs: Array<{ type: Entity360Type; id: string }>): Promise<Map<string, Node360>> {
    const byType = new Map<Entity360Type, Set<string>>();
    for (const ref of refs) {
      if (!isEntity360Active(ref.type)) continue;
      const set = byType.get(ref.type) ?? new Set<string>();
      set.add(ref.id);
      byType.set(ref.type, set);
    }
    const out = new Map<string, Node360>();
    await Promise.all(
      [...byType].map(async ([type, ids]) => {
        const rows: Raw[] = await this.model(type).findMany({
          where: this.scopeWhere(type, companyId, { in: [...ids] }),
          select: SEL[type],
        });
        for (const row of rows) out.set(`${type}:${row.id}`, this.toNode(type, row));
      }),
    );
    return out;
  }

  // ---------------------------------------------------------------------------
  // Permissões de quem consulta
  // ---------------------------------------------------------------------------

  async getUserPermissionKeys(userId: string): Promise<string[]> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        permissions: { select: { permission: { select: { key: true } } } },
        accessProfile: { select: { permissions: { select: { permission: { select: { key: true } } } } } },
      },
    });
    const keys = new Set<string>();
    user?.permissions.forEach((item) => keys.add(item.permission.key));
    user?.accessProfile?.permissions.forEach((item) => keys.add(item.permission.key));
    return [...keys];
  }

  async viewer(me: AuthPayload): Promise<Viewer> {
    const superAdmin = me.role === 'SUPER_ADMIN';
    const keys = superAdmin ? new Set<string>() : new Set(await this.getUserPermissionKeys(me.sub));
    const has = (key: string) => superAdmin || keys.has(key) || keys.has(`${key.split(':')[0]}:manage`);
    const areaCache = new Map<string, Promise<string[] | null>>();
    let documentVisibility: Promise<Record<string, unknown> | null> | null = null;
    return {
      me,
      superAdmin,
      has,
      // Áreas da estrutura são contexto público dentro da empresa (como na Árvore).
      canView: (type) => type === 'ORG_NODE' || has(`${ENTITY_360[type].permission}:view`),
      areaFilter: (module) => {
        if (superAdmin) return Promise.resolve(null);
        if (!areaCache.has(module)) areaCache.set(module, this.access.listAreaFilter(me.sub, module, 'view'));
        return areaCache.get(module)!;
      },
      documentIds: async (ids) => {
        if (!ids.length) return new Set();
        if (!this.documentAccess || superAdmin) return new Set(ids);
        documentVisibility ??= this.documentAccess.visibilityWhere(me).then((where) => where as Record<string, unknown>);
        const visibility = await documentVisibility;
        const rows = await this.prisma.document.findMany({
          where: { id: { in: ids }, companyId: me.companyId, deletedAt: null, ...(visibility ? { AND: [visibility] } : {}) },
          select: { id: true },
        });
        return new Set(rows.map((row) => row.id));
      },
    };
  }

  /** true quando o registro está dentro das áreas que o usuário enxerga naquele módulo. */
  private async withinScope(viewer: Viewer, node: Node360, visibleDocs?: Set<string>): Promise<boolean> {
    if (!viewer.canView(node.type)) return false;
    if (node.type === 'DOCUMENT') {
      const visible = visibleDocs ?? (await viewer.documentIds([node.id]));
      return visible.has(node.id);
    }
    const module = ENTITY_360[node.type].areaModule;
    if (!module || !node.areaId) return true;
    const allowed = await viewer.areaFilter(module);
    return !allowed || allowed.includes(node.areaId) || Boolean(node.extraAreaIds?.some((areaId) => allowed.includes(areaId)));
  }

  // ---------------------------------------------------------------------------
  // Vínculos automáticos (FKs do domínio + vínculos tipados de Processos)
  // ---------------------------------------------------------------------------

  private async automaticEdges(companyId: string, type: Entity360Type, id: string): Promise<RawEdge[]> {
    const where = this.scopeWhere(type, companyId, id);
    const edges: RawEdge[] = [];
    const add = (target: Entity360Type, rows: Raw | Raw[] | null | undefined, relation: string, criticality: Criticality360, mandatory = false) => {
      for (const row of Array.isArray(rows) ? rows : [rows]) if (row) edges.push({ type: target, row, relation, criticality, mandatory });
    };
    const processesOf = (integrations: Raw[] | undefined) => (integrations ?? []).map((item) => item.process);
    const live = { where: { deletedAt: null } } as const;

    switch (type) {
      case 'INDICATOR': {
        const r: Raw | null = await this.model('INDICATOR').findFirst({
          where,
          select: {
            ownerNode: { select: SEL.ORG_NODE },
            strategicObjective: { select: SEL.STRATEGIC_OBJECTIVE },
            strategicObjectiveLinks: { ...live, select: { objective: { select: SEL.STRATEGIC_OBJECTIVE } } },
            keyResults: { select: { objective: { select: SEL.OKR_OBJECTIVE } } },
            deviations: { ...live, orderBy: { openedAt: 'desc' }, take: LIMIT, select: SEL.DEVIATION },
            treatmentCases: { orderBy: { createdAt: 'desc' }, take: LIMIT, select: SEL.TREATMENT },
            actions: { ...live, orderBy: { updatedAt: 'desc' }, take: LIMIT, select: SEL.ACTION_PLAN },
            meetings: { ...live, orderBy: { startsAt: 'desc' }, take: LIMIT, select: SEL.MEETING },
            projects: { ...live, take: LIMIT, select: SEL.PROJECT },
            processes: { ...live, take: LIMIT, select: SEL.PROCESS },
            processIntegrations: { select: { process: { select: SEL.PROCESS } } },
            documents: { ...live, take: LIMIT, select: SEL.DOCUMENT },
            childRelations: { select: { parent: { select: SEL.INDICATOR } } },
            parentRelations: { select: { child: { select: SEL.INDICATOR } } },
            monthlyMeetingIndicators: { orderBy: { createdAt: 'desc' }, take: 6, select: { meeting: { select: SEL.MONTHLY_MEETING } } },
          },
        });
        if (!r) break;
        add('ORG_NODE', r.ownerNode, 'area_responsavel', 'INFO');
        add('STRATEGIC_OBJECTIVE', [r.strategicObjective, ...(r.strategicObjectiveLinks ?? []).map((l: Raw) => l.objective)], 'contribui_para', 'HIGH');
        add('OKR_OBJECTIVE', (r.keyResults ?? []).map((k: Raw) => k.objective), 'alimenta_kr', 'HIGH');
        add('DEVIATION', r.deviations, 'originou_desvio', 'CRITICAL', true);
        add('TREATMENT', r.treatmentCases, 'tratativa', 'HIGH');
        add('ACTION_PLAN', r.actions, 'plano_vinculado', 'HIGH');
        add('MEETING', r.meetings, 'discutido_em', 'MEDIUM');
        add('PROJECT', r.projects, 'projeto_vinculado', 'MEDIUM');
        add('PROCESS', [...(r.processes ?? []), ...processesOf(r.processIntegrations)], 'mede_processo', 'HIGH');
        add('DOCUMENT', r.documents, 'documento_relacionado', 'MEDIUM');
        add('INDICATOR', (r.childRelations ?? []).map((rel: Raw) => rel.parent), 'compoe', 'HIGH');
        add('INDICATOR', (r.parentRelations ?? []).map((rel: Raw) => rel.child), 'composto_por', 'MEDIUM');
        add('MONTHLY_MEETING', (r.monthlyMeetingIndicators ?? []).map((m: Raw) => m.meeting), 'pauta_mensal', 'INFO');
        break;
      }
      case 'STRATEGIC_OBJECTIVE': {
        const r: Raw | null = await this.model('STRATEGIC_OBJECTIVE').findFirst({
          where,
          select: {
            ownerNode: { select: SEL.ORG_NODE },
            orgNodeLinks: { ...live, select: { orgNode: { select: SEL.ORG_NODE } } },
            indicators: { ...live, take: LIMIT, select: SEL.INDICATOR },
            indicatorLinks: { ...live, select: { indicator: { select: SEL.INDICATOR } } },
            okrs: { ...live, take: LIMIT, select: SEL.OKR_OBJECTIVE },
            actionPlans: { ...live, take: LIMIT, select: SEL.ACTION_PLAN },
            outRelations: { where: { deletedAt: null, active: true }, select: { to: { select: SEL.STRATEGIC_OBJECTIVE } } },
            inRelations: { where: { deletedAt: null, active: true }, select: { from: { select: SEL.STRATEGIC_OBJECTIVE } } },
            processIntegrations: { select: { process: { select: SEL.PROCESS } } },
          },
        });
        if (!r) break;
        add('ORG_NODE', [r.ownerNode, ...(r.orgNodeLinks ?? []).map((l: Raw) => l.orgNode)], 'area_responsavel', 'INFO');
        add('INDICATOR', [...(r.indicators ?? []), ...(r.indicatorLinks ?? []).map((l: Raw) => l.indicator)], 'medido_por', 'HIGH');
        add('OKR_OBJECTIVE', r.okrs, 'desdobrado_em', 'MEDIUM');
        add('ACTION_PLAN', r.actionPlans, 'plano_vinculado', 'MEDIUM');
        add('STRATEGIC_OBJECTIVE', (r.outRelations ?? []).map((rel: Raw) => rel.to), 'impacta', 'HIGH');
        add('STRATEGIC_OBJECTIVE', (r.inRelations ?? []).map((rel: Raw) => rel.from), 'impactado_por', 'MEDIUM');
        add('PROCESS', processesOf(r.processIntegrations), 'processo_relacionado', 'MEDIUM');
        break;
      }
      case 'OKR_OBJECTIVE': {
        const r: Raw | null = await this.model('OKR_OBJECTIVE').findFirst({
          where,
          select: {
            ownerNode: { select: SEL.ORG_NODE },
            strategicObj: { select: SEL.STRATEGIC_OBJECTIVE },
            parent: { select: SEL.OKR_OBJECTIVE },
            children: { ...live, select: SEL.OKR_OBJECTIVE },
            keyResults: { select: { indicator: { select: SEL.INDICATOR } } },
            actionPlans: { ...live, take: LIMIT, select: SEL.ACTION_PLAN },
          },
        });
        if (!r) break;
        add('ORG_NODE', r.ownerNode, 'area_responsavel', 'INFO');
        add('STRATEGIC_OBJECTIVE', r.strategicObj, 'desdobra_objetivo', 'HIGH');
        add('OKR_OBJECTIVE', r.parent, 'contribui_para_okr', 'HIGH');
        add('OKR_OBJECTIVE', r.children, 'desdobrado_em', 'MEDIUM');
        add('INDICATOR', (r.keyResults ?? []).map((k: Raw) => k.indicator), 'medido_por', 'HIGH');
        add('ACTION_PLAN', r.actionPlans, 'plano_vinculado', 'MEDIUM');
        break;
      }
      case 'DEVIATION': {
        const r: Raw | null = await this.model('DEVIATION').findFirst({
          where,
          select: {
            indicator: { select: SEL.INDICATOR },
            treatmentCases: { select: SEL.TREATMENT },
            actions: { ...live, select: SEL.ACTION_PLAN },
            meetings: { ...live, select: SEL.MEETING },
            analyses: { select: { meetings: { ...live, select: SEL.MEETING }, actions: { ...live, select: SEL.ACTION_PLAN } } },
            processIntegrations: { select: { process: { select: SEL.PROCESS } } },
          },
        });
        if (!r) break;
        add('INDICATOR', r.indicator, 'originado_por', 'HIGH');
        add('TREATMENT', r.treatmentCases, 'tratativa', 'HIGH');
        add('ACTION_PLAN', [...(r.actions ?? []), ...(r.analyses ?? []).flatMap((a: Raw) => a.actions ?? [])], 'tratado_por', 'CRITICAL', true);
        add('MEETING', [...(r.meetings ?? []), ...(r.analyses ?? []).flatMap((a: Raw) => a.meetings ?? [])], 'discutido_em', 'MEDIUM');
        add('PROCESS', processesOf(r.processIntegrations), 'processo_relacionado', 'MEDIUM');
        break;
      }
      case 'TREATMENT': {
        const r: Raw | null = await this.model('TREATMENT').findFirst({
          where,
          select: {
            indicator: { select: SEL.INDICATOR },
            deviation: { select: SEL.DEVIATION },
            meeting: { select: SEL.MEETING },
            meetings: { ...live, select: SEL.MEETING },
            actions: { ...live, select: SEL.ACTION_PLAN },
          },
        });
        if (!r) break;
        add('INDICATOR', r.indicator, 'originado_por', 'HIGH');
        add('DEVIATION', r.deviation, 'originou_desvio', 'HIGH');
        add('MEETING', [r.meeting, ...(r.meetings ?? [])], 'discutido_em', 'MEDIUM');
        add('ACTION_PLAN', r.actions, 'tratado_por', 'CRITICAL', true);
        break;
      }
      case 'ACTION_PLAN': {
        const r: Raw | null = await this.model('ACTION_PLAN').findFirst({
          where,
          select: {
            ownerNode: { select: SEL.ORG_NODE },
            indicator: { select: SEL.INDICATOR },
            deviation: { select: SEL.DEVIATION },
            treatment: { select: SEL.TREATMENT },
            meeting: { select: SEL.MEETING },
            strategicObjective: { select: SEL.STRATEGIC_OBJECTIVE },
            okrObjective: { select: SEL.OKR_OBJECTIVE },
            analysis: { select: { deviation: { select: SEL.DEVIATION } } },
            processIntegrations: { select: { process: { select: SEL.PROCESS } } },
            origin: true,
            originRefId: true,
          },
        });
        if (!r) break;
        add('ORG_NODE', r.ownerNode, 'area_responsavel', 'INFO');
        add('INDICATOR', r.indicator, 'originado_por', 'HIGH');
        add('DEVIATION', [r.deviation, r.analysis?.deviation], 'trata_desvio', 'CRITICAL', true);
        add('TREATMENT', r.treatment, 'tratativa', 'HIGH');
        add('MEETING', r.meeting, 'definido_em', 'MEDIUM');
        add('STRATEGIC_OBJECTIVE', r.strategicObjective, 'contribui_para', 'HIGH');
        add('OKR_OBJECTIVE', r.okrObjective, 'contribui_para_okr', 'HIGH');
        add('PROCESS', processesOf(r.processIntegrations), 'processo_relacionado', 'MEDIUM');
        if (r.origin === ActionOrigin.PROJECT && r.originRefId) {
          const project = await this.model('PROJECT').findFirst({ where: { id: r.originRefId, companyId, deletedAt: null }, select: SEL.PROJECT });
          add('PROJECT', project as Raw | null, 'plano_do_projeto', 'MEDIUM');
        }
        break;
      }
      case 'PROJECT': {
        const [r, actions]: [Raw | null, Raw[]] = await Promise.all([
          this.model('PROJECT').findFirst({
            where,
            select: { indicator: { select: SEL.INDICATOR }, processIntegrations: { select: { process: { select: SEL.PROCESS } } } },
          }),
          this.model('ACTION_PLAN').findMany({
            where: { companyId, deletedAt: null, origin: ActionOrigin.PROJECT, originRefId: id },
            take: LIMIT,
            select: SEL.ACTION_PLAN,
          }),
        ]);
        if (!r) break;
        add('INDICATOR', r.indicator, 'medido_por', 'HIGH');
        add('PROCESS', processesOf(r.processIntegrations), 'melhoria_do_processo', 'HIGH');
        add('ACTION_PLAN', actions, 'plano_do_projeto', 'MEDIUM');
        break;
      }
      case 'PROCESS': {
        const r: Raw | null = await this.model('PROCESS').findFirst({
          where,
          select: {
            orgNode: { select: SEL.ORG_NODE },
            indicator: { select: SEL.INDICATOR },
            integrations: {
              select: {
                label: true,
                indicator: { select: SEL.INDICATOR },
                project: { select: SEL.PROJECT },
                actionPlan: { select: SEL.ACTION_PLAN },
                deviation: { select: SEL.DEVIATION },
                document: { select: SEL.DOCUMENT },
                meeting: { select: SEL.MEETING },
                objective: { select: SEL.STRATEGIC_OBJECTIVE },
                relatedProcess: { select: SEL.PROCESS },
                orgNode: { select: SEL.ORG_NODE },
              },
            },
            relatedProcesses: { select: { process: { select: SEL.PROCESS } } },
          },
        });
        if (!r) break;
        add('ORG_NODE', r.orgNode, 'area_responsavel', 'INFO');
        add('INDICATOR', r.indicator, 'medido_por', 'HIGH');
        for (const item of (r.integrations ?? []) as Raw[]) {
          const targets: Array<[Entity360Type, Raw | null, Criticality360]> = [
            ['INDICATOR', item.indicator, 'HIGH'],
            ['PROJECT', item.project, 'HIGH'],
            ['ACTION_PLAN', item.actionPlan, 'HIGH'],
            ['DEVIATION', item.deviation, 'HIGH'],
            ['DOCUMENT', item.document, 'MEDIUM'],
            ['MEETING', item.meeting, 'MEDIUM'],
            ['STRATEGIC_OBJECTIVE', item.objective, 'HIGH'],
            ['PROCESS', item.relatedProcess, 'MEDIUM'],
            ['ORG_NODE', item.orgNode, 'INFO'],
          ];
          for (const [target, row, criticality] of targets) {
            if (row) edges.push({ type: target, row, relation: 'integracao_processo', criticality, label: item.label ?? null });
          }
        }
        add('PROCESS', (r.relatedProcesses ?? []).map((rel: Raw) => rel.process), 'processo_relacionado', 'MEDIUM');
        break;
      }
      case 'DOCUMENT': {
        const r: Raw | null = await this.model('DOCUMENT').findFirst({
          where,
          select: {
            orgNode: { select: SEL.ORG_NODE },
            indicator: { select: SEL.INDICATOR },
            processIntegrations: { select: { process: { select: SEL.PROCESS } } },
          },
        });
        if (!r) break;
        add('ORG_NODE', r.orgNode, 'area_responsavel', 'INFO');
        add('INDICATOR', r.indicator, 'medido_por', 'MEDIUM');
        add('PROCESS', processesOf(r.processIntegrations), 'processo_relacionado', 'HIGH');
        break;
      }
      case 'MEETING': {
        const r: Raw | null = await this.model('MEETING').findFirst({
          where,
          select: {
            indicator: { select: SEL.INDICATOR },
            deviation: { select: SEL.DEVIATION },
            treatment: { select: SEL.TREATMENT },
            analysis: { select: { deviation: { select: SEL.DEVIATION } } },
            actions: { ...live, select: SEL.ACTION_PLAN },
            processIntegrations: { select: { process: { select: SEL.PROCESS } } },
          },
        });
        if (!r) break;
        add('INDICATOR', r.indicator, 'originado_por', 'MEDIUM');
        add('DEVIATION', [r.deviation, r.analysis?.deviation], 'trata_desvio', 'HIGH');
        add('TREATMENT', r.treatment, 'tratativa', 'MEDIUM');
        add('ACTION_PLAN', r.actions, 'plano_vinculado', 'HIGH');
        add('PROCESS', processesOf(r.processIntegrations), 'processo_relacionado', 'MEDIUM');
        break;
      }
      case 'MONTHLY_MEETING': {
        const r: Raw | null = await this.model('MONTHLY_MEETING').findFirst({
          where,
          select: {
            areas: { orderBy: { position: 'asc' }, select: { orgNode: { select: SEL.ORG_NODE } } },
            indicators: { orderBy: { position: 'asc' }, take: LIMIT, select: { indicator: { select: SEL.INDICATOR } } },
            followUps: { where: { actionPlanId: { not: null } }, select: { actionPlanId: true } },
          },
        });
        if (!r) break;
        add('ORG_NODE', (r.areas ?? []).map((a: Raw) => a.orgNode), 'area_da_reuniao', 'INFO');
        add('INDICATOR', (r.indicators ?? []).map((i: Raw) => i.indicator), 'indicador_da_reuniao', 'MEDIUM');
        const actionIds = [...new Set((r.followUps ?? []).map((f: Raw) => f.actionPlanId as string))].slice(0, LIMIT);
        if (actionIds.length) {
          const actions = await this.model('ACTION_PLAN').findMany({
            where: { id: { in: actionIds }, companyId, deletedAt: null },
            select: SEL.ACTION_PLAN,
          });
          add('ACTION_PLAN', actions as Raw[], 'plano_da_reuniao', 'MEDIUM');
        }
        break;
      }
      case 'ORG_NODE': {
        const r: Raw | null = await this.model('ORG_NODE').findFirst({
          where,
          select: {
            parent: { select: SEL.ORG_NODE },
            children: { ...live, orderBy: { position: 'asc' }, take: LIMIT, select: SEL.ORG_NODE },
            indicatorsOwned: { where: { deletedAt: null, status: 'ACTIVE' }, take: LIMIT, select: SEL.INDICATOR },
            strategicObjectives: { ...live, take: LIMIT, select: SEL.STRATEGIC_OBJECTIVE },
            okrObjectives: { ...live, take: LIMIT, select: SEL.OKR_OBJECTIVE },
            processes: { ...live, take: LIMIT, select: SEL.PROCESS },
            documents: { ...live, take: LIMIT, select: SEL.DOCUMENT },
            actions: {
              where: { deletedAt: null, status: { notIn: FINAL_ACTION_STATUSES } },
              orderBy: { dueDate: 'asc' },
              take: LIMIT,
              select: SEL.ACTION_PLAN,
            },
          },
        });
        if (!r) break;
        add('ORG_NODE', r.parent, 'subordinada_a', 'INFO');
        add('ORG_NODE', r.children, 'unidade_subordinada', 'INFO');
        add('INDICATOR', r.indicatorsOwned, 'registro_da_area', 'MEDIUM');
        add('STRATEGIC_OBJECTIVE', r.strategicObjectives, 'registro_da_area', 'MEDIUM');
        add('OKR_OBJECTIVE', r.okrObjectives, 'registro_da_area', 'MEDIUM');
        add('PROCESS', r.processes, 'registro_da_area', 'MEDIUM');
        add('DOCUMENT', r.documents, 'registro_da_area', 'LOW');
        add('ACTION_PLAN', r.actions, 'registro_da_area', 'MEDIUM');
        break;
      }
      default:
        break;
    }

    // Relações do GED (documento ↔ registro) valem nos dois sentidos.
    if (isEntity360Active('DOCUMENT')) {
      const docRelations = await this.prisma.documentRelation.findMany({
        where:
          type === 'DOCUMENT'
            ? { companyId, OR: [{ documentId: id }, { relatedEntityType: 'DOCUMENT', relatedEntityId: id }] }
            : { companyId, relatedEntityType: { in: this.typeAliases(type) }, relatedEntityId: id },
        select: { documentId: true, relatedEntityType: true, relatedEntityId: true },
        take: LIMIT,
      });
      const refs = docRelations
        .map((rel) => {
          if (type !== 'DOCUMENT') return { type: 'DOCUMENT' as Entity360Type, id: rel.documentId };
          const other = rel.documentId === id ? rel : { relatedEntityType: 'DOCUMENT', relatedEntityId: rel.documentId };
          const otherType = normalizeEntity360Type(other.relatedEntityType);
          return otherType ? { type: otherType, id: other.relatedEntityId } : null;
        })
        .filter((ref): ref is { type: Entity360Type; id: string } => Boolean(ref) && !(ref!.type === type && ref!.id === id));
      if (refs.length) {
        const nodes = await this.loadNodes(companyId, refs);
        for (const ref of refs) {
          const node = nodes.get(`${ref.type}:${ref.id}`);
          if (node) edges.push({ type: ref.type, row: { __node: node }, relation: 'documento_relacionado', criticality: 'MEDIUM' });
        }
      }
    }
    return edges;
  }

  /** Nomes com que o tipo pode ter sido gravado em tabelas genéricas (legado). */
  private typeAliases(type: Entity360Type): string[] {
    const aliases: Partial<Record<Entity360Type, string[]>> = {
      ORG_NODE: ['ORG_NODE', 'SECTOR', 'AREA'],
      RISK: ['RISK', 'RISK_REGISTER'],
      ACTION_PLAN: ['ACTION_PLAN', 'ACTION'],
    };
    return aliases[type] ?? [type];
  }

  private edgeFromRaw(raw: RawEdge): Edge360 | null {
    const node: Node360 | null = raw.row?.__node ?? (raw.row && !raw.row.deletedAt ? this.toNode(raw.type, raw.row) : null);
    if (!node || !isEntity360Active(node.type)) return null;
    return {
      ...node,
      linkId: `auto:${raw.relation}:${node.type}:${node.id}`,
      origin: 'AUTOMATIC',
      relation: raw.relation,
      relationLabel: raw.label?.trim() || AUTO_RELATIONS[raw.relation] || raw.relation,
      criticality: raw.criticality,
      criticalityLabel: CRITICALITY_360_LABELS[raw.criticality],
      mandatory: Boolean(raw.mandatory),
      restricted: false,
      notes: null,
    };
  }

  private async manualEdges(companyId: string, type: Entity360Type, id: string): Promise<Edge360[]> {
    const aliases = this.typeAliases(type);
    const links = await this.prisma.relationshipLink.findMany({
      where: {
        companyId,
        deletedAt: null,
        OR: [
          { sourceEntityType: { in: aliases }, sourceEntityId: id },
          { targetEntityType: { in: aliases }, targetEntityId: id },
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const refs = links
      .map((link) => {
        const isSource = link.sourceEntityId === id && aliases.includes(link.sourceEntityType);
        const otherType = normalizeEntity360Type(isSource ? link.targetEntityType : link.sourceEntityType);
        return otherType ? { link, type: otherType, id: isSource ? link.targetEntityId : link.sourceEntityId } : null;
      })
      .filter((ref): ref is NonNullable<typeof ref> => Boolean(ref));
    const nodes = await this.loadNodes(companyId, refs);
    const edges: Edge360[] = [];
    for (const ref of refs) {
      const node = nodes.get(`${ref.type}:${ref.id}`);
      if (!node) continue; // vínculo órfão (registro excluído) ou de módulo suspenso
      const criticality = (['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'].includes(ref.link.criticality) ? ref.link.criticality : 'MEDIUM') as Criticality360;
      edges.push({
        ...node,
        linkId: ref.link.id,
        origin: 'MANUAL',
        relation: ref.link.relationshipType,
        relationLabel: RELATION_360_TYPES[ref.link.relationshipType] ?? ref.link.relationshipType.replace(/_/g, ' '),
        criticality,
        criticalityLabel: CRITICALITY_360_LABELS[criticality],
        mandatory: ref.link.isMandatory,
        restricted: false,
        notes: ref.link.notes ?? null,
      });
    }
    return edges;
  }

  /** Todos os vínculos do registro, sem filtro de quem consulta (deduplicados). */
  async rawEdges(companyId: string, type: Entity360Type, id: string): Promise<Edge360[]> {
    const [auto, manual] = await Promise.all([this.automaticEdges(companyId, type, id), this.manualEdges(companyId, type, id)]);
    const seen = new Set<string>();
    const out: Edge360[] = [];
    for (const raw of auto) {
      const edge = this.edgeFromRaw(raw);
      if (!edge || (edge.type === type && edge.id === id)) continue;
      const key = `${edge.type}:${edge.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(edge);
    }
    for (const edge of manual) if (!(edge.type === type && edge.id === id)) out.push(edge);
    return out;
  }

  private restrict(edge: Edge360, position: number): Edge360 {
    return {
      ...edge,
      id: '',
      linkId: `restricted-${position}`,
      name: 'Registro relacionado com acesso restrito',
      code: null,
      status: null,
      statusLabel: 'Acesso restrito',
      tone: 'gray',
      responsibleId: null,
      responsibleName: null,
      areaId: null,
      areaName: null,
      extraAreaIds: undefined,
      href: null,
      notes: null,
      updatedAt: null,
      restricted: true,
    };
  }

  // ---------------------------------------------------------------------------
  // Visão 360° do registro
  // ---------------------------------------------------------------------------

  async getLinks(me: AuthPayload, rawType: string, id: string) {
    const type = this.resolveType(rawType);
    const viewer = await this.viewer(me);
    const summary = await this.loadNode(me.companyId, type, id);
    if (!(await this.withinScope(viewer, summary))) {
      throw new ForbiddenException('Você não tem acesso a este registro.');
    }

    const edges = await this.rawEdges(me.companyId, type, id);
    const docIds = edges.filter((edge) => edge.type === 'DOCUMENT').map((edge) => edge.id);
    const visibleDocs = await viewer.documentIds(docIds);
    const filtered: Edge360[] = [];
    for (const edge of edges) {
      filtered.push((await this.withinScope(viewer, edge, visibleDocs)) ? edge : this.restrict(edge, filtered.length));
    }

    const groups: Group360[] = [];
    for (const groupType of ENTITY_360_ORDER) {
      const items = filtered.filter((edge) => edge.type === groupType);
      if (!items.length) continue;
      items.sort((a, b) => Number(a.restricted) - Number(b.restricted) || rankCriticality(a.criticality) - rankCriticality(b.criticality));
      groups.push({ type: groupType, label: ENTITY_360[groupType].plural, items, truncated: items.filter((i) => i.origin === 'AUTOMATIC').length >= LIMIT });
    }

    return {
      summary,
      breadcrumbs: await this.getBreadcrumbs(me.companyId, summary),
      groups,
      totals: {
        all: filtered.length,
        automatic: filtered.filter((edge) => edge.origin === 'AUTOMATIC').length,
        manual: filtered.filter((edge) => edge.origin === 'MANUAL').length,
        restricted: filtered.filter((edge) => edge.restricted).length,
        critical: filtered.filter((edge) => !edge.restricted && (edge.criticality === 'CRITICAL' || edge.criticality === 'HIGH')).length,
      },
      permissions: {
        canManageLinks: me.accessProfileCode !== PUBLIC_DEMO_PROFILE && viewer.has('vision360:manage'),
        canSimulate: viewer.has('vision360:impact'),
      },
    };
  }

  /** Caminho Empresa → … → área do registro → registro. */
  async getBreadcrumbs(companyId: string, summary: Node360) {
    const crumbs: Array<{ type: string; id: string; label: string; href: string | null }> = [];
    const nodes = await this.prisma.orgNode.findMany({
      where: { companyId, deletedAt: null },
      select: { id: true, name: true, parentId: true },
    });
    const byId = new Map(nodes.map((node) => [node.id, node]));
    let cursor = summary.type === 'ORG_NODE' ? summary.id : summary.areaId;
    const guard = new Set<string>();
    while (cursor && byId.has(cursor) && !guard.has(cursor)) {
      guard.add(cursor);
      const node = byId.get(cursor)!;
      crumbs.unshift({ type: 'ORG_NODE', id: node.id, label: node.name, href: entity360Href('ORG_NODE', node.id) });
      cursor = node.parentId;
    }
    const company = await this.prisma.company.findUnique({ where: { id: companyId }, select: { name: true, tradeName: true } });
    if (company) crumbs.unshift({ type: 'COMPANY', id: companyId, label: company.tradeName || company.name, href: null });
    if (summary.type !== 'ORG_NODE') crumbs.push({ type: summary.type, id: summary.id, label: summary.name, href: summary.href });
    return crumbs;
  }

  // ---------------------------------------------------------------------------
  // Vínculos manuais
  // ---------------------------------------------------------------------------

  async addLink(me: AuthPayload, dto: AddLinkInput) {
    if (me.accessProfileCode === PUBLIC_DEMO_PROFILE) throw new ForbiddenException('A demonstração é somente leitura.');
    const sourceType = this.resolveType(dto.sourceEntityType);
    const targetType = this.resolveType(dto.targetEntityType);
    if (sourceType === targetType && dto.sourceEntityId === dto.targetEntityId) {
      throw new BadRequestException('Um registro não pode ser vinculado a ele mesmo.');
    }
    if (!RELATION_360_TYPES[dto.relationshipType]) {
      throw new BadRequestException('Tipo de vínculo inválido.');
    }
    const viewer = await this.viewer(me);
    // Os dois lados precisam existir nesta empresa e estar ao alcance de quem vincula.
    const [source, target] = await Promise.all([
      this.loadNode(me.companyId, sourceType, dto.sourceEntityId),
      this.loadNode(me.companyId, targetType, dto.targetEntityId),
    ]);
    for (const node of [source, target]) {
      if (!(await this.withinScope(viewer, node))) {
        throw new ForbiddenException(`Você não tem acesso ao registro "${node.typeLabel}" escolhido.`);
      }
    }

    const existing = await this.prisma.relationshipLink.findFirst({
      where: {
        companyId: me.companyId,
        deletedAt: null,
        OR: [
          { sourceEntityType: { in: this.typeAliases(sourceType) }, sourceEntityId: source.id, targetEntityType: { in: this.typeAliases(targetType) }, targetEntityId: target.id },
          { sourceEntityType: { in: this.typeAliases(targetType) }, sourceEntityId: target.id, targetEntityType: { in: this.typeAliases(sourceType) }, targetEntityId: source.id },
        ],
      },
      select: { id: true },
    });
    if (existing) throw new ConflictException('Já existe um vínculo entre estes registros.');

    return this.prisma.$transaction(async (tx) => {
      const link = await tx.relationshipLink.create({
        data: {
          companyId: me.companyId,
          sourceEntityType: sourceType,
          sourceEntityId: source.id,
          targetEntityType: targetType,
          targetEntityId: target.id,
          relationshipType: dto.relationshipType,
          criticality: dto.criticality,
          isMandatory: dto.isMandatory,
          originType: 'MANUAL',
          notes: dto.notes?.trim() || null,
          createdById: me.sub,
        },
      });
      await tx.relationshipAuditLog.create({
        data: {
          companyId: me.companyId,
          entityType: sourceType,
          entityId: source.id,
          eventType: 'LINK_CREATED',
          newValues: JSON.stringify(link),
          performedById: me.sub,
          notes: `Vínculo manual "${RELATION_360_TYPES[dto.relationshipType]}" com ${target.typeLabel.toLowerCase()} "${target.name}".`,
        },
      });
      return link;
    });
  }

  async removeLink(me: AuthPayload, linkId: string) {
    if (me.accessProfileCode === PUBLIC_DEMO_PROFILE) throw new ForbiddenException('A demonstração é somente leitura.');
    const link = await this.prisma.relationshipLink.findFirst({ where: { id: linkId, companyId: me.companyId, deletedAt: null } });
    if (!link) throw new NotFoundException('Vínculo não encontrado ou já removido.');
    const viewer = await this.viewer(me);
    const endpoints = [
      await this.loadNode(me.companyId, this.resolveType(link.sourceEntityType), link.sourceEntityId),
      await this.loadNode(me.companyId, this.resolveType(link.targetEntityType), link.targetEntityId),
    ];
    for (const node of endpoints) {
      if (!(await this.withinScope(viewer, node))) throw new ForbiddenException('Você não tem acesso aos dois registros deste vínculo.');
    }
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.relationshipLink.update({ where: { id: linkId }, data: { deletedAt: new Date() } });
      await tx.relationshipAuditLog.create({
        data: {
          companyId: me.companyId,
          entityType: link.sourceEntityType,
          entityId: link.sourceEntityId,
          eventType: 'LINK_REMOVED',
          previousValues: JSON.stringify(link),
          performedById: me.sub,
          notes: `Removeu o vínculo manual com ${link.targetEntityType} (${link.targetEntityId}).`,
        },
      });
      return updated;
    });
  }

  // ---------------------------------------------------------------------------
  // Análise de impacto
  // ---------------------------------------------------------------------------

  /**
   * Busca em largura pelos vínculos que o usuário pode consultar.
   * Áreas e reuniões mensais dão contexto e não propagam impacto.
   */
  async simulateImpact(me: AuthPayload, rawType: string, id: string, requestedDepth = MAX_IMPACT_DEPTH) {
    const { companyId } = me;
    const viewer = await this.viewer(me);
    const rootType = this.resolveType(rawType);
    const root = await this.loadNode(companyId, rootType, id);
    if (!(await this.withinScope(viewer, root))) throw new ForbiddenException('Você não tem acesso a este registro.');
    const maxDepth = Math.min(MAX_IMPACT_DEPTH, Math.max(1, Math.trunc(Number(requestedDepth) || MAX_IMPACT_DEPTH)));
    const visited = new Set<string>([`${rootType}:${id}`]);
    const queue: Array<{ type: Entity360Type; id: string; depth: number; path: string[] }> = [
      { type: rootType, id, depth: 0, path: [root.typeLabel] },
    ];
    const impacts: Array<Record<string, unknown>> = [];
    let expansions = 0;

    while (queue.length && impacts.length < MAX_IMPACT_RESULTS && expansions < MAX_IMPACT_EXPANSIONS) {
      const current = queue.shift()!;
      if (current.depth >= maxDepth) continue;
      expansions += 1;
      const edges = await this.rawEdges(companyId, current.type, current.id);
      const visibleDocs = await viewer.documentIds(edges.filter((edge) => edge.type === 'DOCUMENT').map((edge) => edge.id));
      for (const edge of edges) {
        if (CONTEXT_ONLY.includes(edge.type)) continue;
        const key = `${edge.type}:${edge.id}`;
        if (visited.has(key)) continue;
        visited.add(key);
        if (!(await this.withinScope(viewer, edge, visibleDocs))) continue;
        const depth = current.depth + 1;
        const path = [...current.path, edge.typeLabel];
        impacts.push({
          affectedEntityType: edge.type,
          affectedEntityId: edge.id,
          affectedTypeLabel: edge.typeLabel,
          affectedName: edge.name,
          affectedCode: edge.code,
          affectedStatus: edge.status,
          affectedStatusLabel: edge.statusLabel,
          affectedTone: edge.tone,
          affectedResponsible: edge.responsibleName,
          affectedResponsibleId: edge.responsibleId,
          affectedAreaName: edge.areaName,
          affectedHref: edge.href,
          relationshipPath: path.join(' ➔ '),
          impactLevel: depth === 1 ? edge.criticality : softenCriticality(edge.criticality, depth),
          isMandatory: edge.mandatory,
          impactReason: `${edge.relationLabel} (${depth === 1 ? 'vínculo direto' : `nível ${depth}`})`,
          depth,
        });
        if (impacts.length >= MAX_IMPACT_RESULTS) break;
        queue.push({ type: edge.type, id: edge.id, depth, path });
      }
    }
    return impacts;
  }

  async saveImpactAnalysis(me: AuthPayload, dto: ImpactAnalysisInput) {
    if (me.accessProfileCode === PUBLIC_DEMO_PROFILE) throw new ForbiddenException('A demonstração é somente leitura.');
    const viewer = await this.viewer(me);
    const sourceType = this.resolveType(dto.sourceEntityType);
    const source = await this.loadNode(me.companyId, sourceType, dto.sourceEntityId);
    if (!(await this.withinScope(viewer, source))) throw new ForbiddenException('Você não tem acesso a este registro.');

    const items = dto.affectedItems.map((item) => ({ ...item, type: this.resolveType(item.affectedEntityType) }));
    const responsibleIds = [...new Set(items.map((item) => item.responsibleUserId?.trim()).filter((value): value is string => Boolean(value)))];
    if (responsibleIds.length) {
      const users = await this.prisma.user.findMany({
        where: { id: { in: responsibleIds }, companyId: me.companyId, active: true, deletedAt: null },
        select: { id: true },
      });
      if (users.length !== responsibleIds.length) {
        throw new BadRequestException('Há responsável inválido para esta empresa na análise de impacto.');
      }
    }
    const affected = await this.loadNodes(me.companyId, items.map((item) => ({ type: item.type, id: item.affectedEntityId })));
    const missing = items.find((item) => !affected.has(`${item.type}:${item.affectedEntityId}`));
    if (missing) throw new BadRequestException('Um dos registros afetados não existe nesta empresa.');
    const visibleDocs = await viewer.documentIds(items.filter((item) => item.type === 'DOCUMENT').map((item) => item.affectedEntityId));
    for (const node of affected.values()) {
      if (!(await this.withinScope(viewer, node, visibleDocs))) {
        throw new ForbiddenException('Você não tem acesso a um dos registros afetados.');
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const analysis = await tx.impactAnalysis.create({
        data: {
          companyId: me.companyId,
          sourceEntityType: sourceType,
          sourceEntityId: source.id,
          operationType: dto.operationType,
          changeSummary: dto.changeSummary,
          previousValues: dto.previousValues ?? null,
          newValues: dto.newValues ?? null,
          impactLevel: dto.impactLevel,
          affectedRecordsCount: items.length,
          justification: dto.justification?.trim() || null,
          createdById: me.sub,
          status: 'COMPLETED',
        },
      });

      for (const item of items) {
        const node = affected.get(`${item.type}:${item.affectedEntityId}`)!;
        const responsibleUserId = item.responsibleUserId?.trim() || null;
        const dueDate = parseDate(item.dueDate);
        const dbItem = await tx.impactAnalysisItem.create({
          data: {
            companyId: me.companyId,
            impactAnalysisId: analysis.id,
            affectedEntityType: item.type,
            affectedEntityId: node.id,
            relationshipPath: item.relationshipPath ?? null,
            impactReason: item.impactReason ?? null,
            impactLevel: item.impactLevel,
            recommendedAction: item.recommendedAction?.trim() || null,
            requiresReview: item.requiresReview,
            requiresTask: item.requiresTask,
            responsibleUserId,
            dueDate,
            status: 'PENDING',
          },
        });

        if (item.requiresTask && responsibleUserId) {
          const high = item.impactLevel === 'CRITICAL' || item.impactLevel === 'HIGH';
          await tx.actionPlan.create({
            data: {
              companyId: me.companyId,
              title: `Revisão de impacto: ${node.typeLabel.toLowerCase()} "${node.name}"`.slice(0, 250),
              description: [
                `Gerado pela análise de impacto de ${OPERATION_LABELS[dto.operationType]?.toLowerCase() ?? 'alteração'} em ${source.typeLabel.toLowerCase()} "${source.name}".`,
                item.impactReason ? `Motivo: ${item.impactReason}.` : null,
                item.recommendedAction ? `Ação recomendada: ${item.recommendedAction}.` : 'Ação recomendada: revisar e adequar o registro afetado.',
                dto.justification ? `Justificativa da mudança: ${dto.justification}` : null,
              ].filter(Boolean).join('\n'),
              status: ActionStatus.NOT_STARTED,
              priority: high ? ActionPriority.HIGH : ActionPriority.MEDIUM,
              criticality: high ? ActionPriority.HIGH : ActionPriority.MEDIUM,
              responsibleUserId,
              ownerNodeId: node.areaId && node.type !== 'ORG_NODE' ? node.areaId : node.type === 'ORG_NODE' ? node.id : null,
              indicatorId: node.type === 'INDICATOR' ? node.id : null,
              deviationId: node.type === 'DEVIATION' ? node.id : null,
              strategicObjectiveId: node.type === 'STRATEGIC_OBJECTIVE' ? node.id : null,
              okrObjectiveId: node.type === 'OKR_OBJECTIVE' ? node.id : null,
              dueDate,
              origin: ActionOrigin.RELATIONSHIP_MAP,
              originRefId: dbItem.id,
              createdById: me.sub,
            },
          });
        }

        if (responsibleUserId && responsibleUserId !== me.sub) {
          await tx.notification.create({
            data: {
              companyId: me.companyId,
              userId: responsibleUserId,
              // MENTION: aparece no sino; a pendência em si entra no Meu Dia pelo coletor de impactos.
              kind: NotificationKind.MENTION,
              title: `Revisar impacto em ${node.typeLabel.toLowerCase()}: ${node.name}`.slice(0, 250),
              body: `${OPERATION_LABELS[dto.operationType] ?? 'Alteração'} em ${source.typeLabel.toLowerCase()} "${source.name}" afeta um registro seu (impacto ${CRITICALITY_360_LABELS[item.impactLevel as Criticality360]?.toLowerCase() ?? 'médio'}).`,
              link: `/central-impactos?item=${dbItem.id}`,
            },
          });
        }
      }
      return analysis;
    });
  }

  async getPendingImpacts(me: AuthPayload, options: { scope?: string; status?: string } = {}): Promise<PendingImpactView[]> {
    const viewer = await this.viewer(me);
    const canSeeAll = viewer.has('vision360:impact');
    const scope = options.scope === 'all' && canSeeAll ? 'all' : 'mine';
    const status = String(options.status ?? 'PENDING').toUpperCase();
    const rows = await this.prisma.impactAnalysisItem.findMany({
      where: {
        companyId: me.companyId,
        ...(scope === 'mine' ? { responsibleUserId: me.sub } : {}),
        ...(status === 'ALL' ? {} : status === 'RESOLVED' ? { status: { in: ['RESOLVED', 'DONE'] } } : { status: 'PENDING' }),
      },
      include: {
        impactAnalysis: { include: { createdBy: { select: { name: true } } } },
        responsibleUser: { select: { name: true } },
        resolvedBy: { select: { name: true } },
      },
      orderBy: [{ status: 'asc' }, { dueDate: 'asc' }, { createdAt: 'desc' }],
      take: 300,
    });

    const refs = rows.flatMap((row: Raw) => {
      const out: Array<{ type: Entity360Type; id: string }> = [];
      const affectedType = normalizeEntity360Type(row.affectedEntityType);
      const sourceType = normalizeEntity360Type(row.impactAnalysis?.sourceEntityType);
      if (affectedType) out.push({ type: affectedType, id: row.affectedEntityId });
      if (sourceType) out.push({ type: sourceType, id: row.impactAnalysis.sourceEntityId });
      return out;
    });
    const nodes = await this.loadNodes(me.companyId, refs);

    return rows.map((row: Raw) => {
      const affectedType = normalizeEntity360Type(row.affectedEntityType);
      const sourceType = normalizeEntity360Type(row.impactAnalysis?.sourceEntityType);
      const affected = affectedType ? nodes.get(`${affectedType}:${row.affectedEntityId}`) : undefined;
      const source = sourceType ? nodes.get(`${sourceType}:${row.impactAnalysis?.sourceEntityId}`) : undefined;
      const criticality = String(row.impactLevel ?? 'MEDIUM');
      return {
        id: row.id,
        impactAnalysisId: row.impactAnalysisId,
        status: row.status === 'DONE' ? 'RESOLVED' : row.status,
        sourceType: sourceType ?? row.impactAnalysis?.sourceEntityType,
        sourceTypeLabel: sourceType ? ENTITY_360[sourceType].label : 'Registro',
        sourceId: row.impactAnalysis?.sourceEntityId,
        sourceHref: source?.href ?? null,
        operation: row.impactAnalysis?.operationType,
        operationLabel: OPERATION_LABELS[row.impactAnalysis?.operationType] ?? 'Alteração',
        changeSummary: row.impactAnalysis?.changeSummary ?? '',
        justification: row.impactAnalysis?.justification ?? null,
        affectedType: affectedType ?? row.affectedEntityType,
        affectedTypeLabel: affectedType ? ENTITY_360[affectedType].label : 'Registro',
        affectedId: row.affectedEntityId,
        affectedName: affected?.name ?? 'Registro removido ou indisponível',
        affectedHref: affected?.href ?? null,
        relationshipPath: row.relationshipPath ?? null,
        reason: row.impactReason ?? null,
        recommendedAction: row.recommendedAction ?? null,
        criticality,
        criticalityLabel: CRITICALITY_360_LABELS[criticality as Criticality360] ?? criticality,
        responsible: row.responsibleUser?.name ?? 'Sem responsável',
        responsibleId: row.responsibleUserId ?? null,
        dueDate: row.dueDate ?? null,
        createdAt: row.createdAt,
        createdBy: row.impactAnalysis?.createdBy?.name ?? 'Sistema',
        resolvedAt: row.resolvedAt ?? null,
        resolvedBy: row.resolvedBy?.name ?? null,
        resolutionNote: row.resolutionNote ?? null,
        canResolve: row.status === 'PENDING' && (row.responsibleUserId === me.sub || canSeeAll) && me.accessProfileCode !== PUBLIC_DEMO_PROFILE,
      };
    });
  }

  async resolvePendingImpact(me: AuthPayload, itemId: string, note?: string | null) {
    if (me.accessProfileCode === PUBLIC_DEMO_PROFILE) throw new ForbiddenException('A demonstração é somente leitura.');
    const item = await this.prisma.impactAnalysisItem.findFirst({ where: { id: itemId, companyId: me.companyId } });
    if (!item) throw new NotFoundException('Pendência de impacto não encontrada.');
    if (item.status !== 'PENDING') throw new ConflictException('Esta pendência já foi resolvida.');
    const viewer = await this.viewer(me);
    if (item.responsibleUserId !== me.sub && !viewer.has('vision360:impact')) {
      throw new ForbiddenException('Só o responsável ou quem gerencia impactos pode resolver esta pendência.');
    }
    return this.prisma.$transaction(async (tx) => {
      const [updated] = await tx.impactAnalysisItem.updateManyAndReturn({
        where: { id: itemId, companyId: me.companyId, status: 'PENDING', responsibleUserId: item.responsibleUserId },
        data: { status: 'RESOLVED', resolvedAt: new Date(), resolvedById: me.sub, resolutionNote: note?.trim() || null },
      });
      if (!updated) throw new ConflictException('A pendência mudou. Atualize a lista e tente novamente.');
      await tx.relationshipAuditLog.create({
        data: {
          companyId: me.companyId,
          entityType: item.affectedEntityType,
          entityId: item.affectedEntityId,
          eventType: 'IMPACT_RESOLVED',
          performedById: me.sub,
          notes: note?.trim() ? `Pendência resolvida: ${note.trim()}` : 'Pendência de impacto resolvida.',
        },
      });
      return updated;
    });
  }

  // ---------------------------------------------------------------------------
  // Exportação e busca
  // ---------------------------------------------------------------------------

  async exportXlsx(me: AuthPayload, rawType: string, id: string): Promise<Buffer> {
    const links = await this.getLinks(me, rawType, id);
    const impacts = await this.simulateImpact(me, rawType, id);
    const wb = new Workbook();
    wb.creator = 'Gestão 360';

    const sheet = wb.addWorksheet('Visão 360°');
    sheet.mergeCells('A1:G1');
    sheet.getCell('A1').value = 'Gestão 360 — Visão 360° do registro';
    sheet.getCell('A1').font = { name: 'Arial', size: 15, bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
    sheet.addRow([]);
    sheet.addRow(['Registro', links.summary.name, '', 'Tipo', links.summary.typeLabel]);
    sheet.addRow(['Código', links.summary.code ?? '—', '', 'Situação', links.summary.statusLabel]);
    sheet.addRow(['Responsável', links.summary.responsibleName ?? '—', '', 'Área', links.summary.areaName ?? '—']);
    sheet.addRow(['Caminho', links.breadcrumbs.map((crumb) => crumb.label).join(' › ')]);
    sheet.addRow([]);
    const header = sheet.addRow(['Grupo', 'Registro', 'Código', 'Relação', 'Origem', 'Criticidade', 'Situação', 'Responsável']);
    header.font = { bold: true };
    for (const group of links.groups) {
      for (const edge of group.items) {
        sheet.addRow([group.label, edge.name, edge.code ?? '—', edge.relationLabel, edge.origin === 'MANUAL' ? 'Manual' : 'Automático', edge.criticalityLabel, edge.statusLabel, edge.responsibleName ?? '—']);
      }
    }
    sheet.columns.forEach((column) => (column.width = 26));

    const impactSheet = wb.addWorksheet('Impacto em cascata');
    const impactHeader = impactSheet.addRow(['Tipo', 'Registro', 'Código', 'Caminho', 'Criticidade', 'Obrigatório', 'Responsável']);
    impactHeader.font = { bold: true };
    for (const impact of impacts) {
      impactSheet.addRow([
        impact.affectedTypeLabel,
        impact.affectedName,
        impact.affectedCode ?? '—',
        impact.relationshipPath,
        CRITICALITY_360_LABELS[impact.impactLevel as Criticality360] ?? impact.impactLevel,
        impact.isMandatory ? 'Sim' : 'Não',
        impact.affectedResponsible ?? '—',
      ]);
    }
    impactSheet.columns.forEach((column) => (column.width = 28));
    const buffer = await wb.xlsx.writeBuffer();
    return Buffer.from(buffer as ArrayBuffer);
  }

  async searchEntities(me: AuthPayload, rawType: string, q: string) {
    const type = this.resolveType(rawType);
    const viewer = await this.viewer(me);
    if (!viewer.canView(type)) return [];
    const term = q.trim().slice(0, 80);
    const contains = { contains: term, mode: 'insensitive' as const };
    const text: Record<Entity360Type, Raw[]> = {
      INDICATOR: [{ name: contains }, { code: contains }],
      STRATEGIC_OBJECTIVE: [{ name: contains }],
      OKR_OBJECTIVE: [{ name: contains }],
      DEVIATION: [{ title: contains }],
      TREATMENT: [{ title: contains }],
      ACTION_PLAN: [{ title: contains }],
      PROJECT: [{ name: contains }, { code: contains }],
      PROCESS: [{ name: contains }, { code: contains }],
      DOCUMENT: [{ title: contains }, { code: contains }],
      MEETING: [{ title: contains }],
      MONTHLY_MEETING: [{ title: contains }, { periodRef: contains }],
      ORG_NODE: [{ name: contains }, { code: contains }],
      RISK: [{ title: contains }],
      NON_CONFORMITY: [{ title: contains }],
      AUDIT: [{ title: contains }, { code: contains }],
    };
    const rows: Raw[] = await this.model(type).findMany({
      where: { ...this.companyWhere(type, me.companyId), ...(term ? { OR: text[type] } : {}) },
      select: SEL[type],
      take: 40,
      orderBy: { updatedAt: 'desc' },
    });
    const nodes = rows.map((row) => this.toNode(type, row));
    const docs = type === 'DOCUMENT' ? await viewer.documentIds(nodes.map((node) => node.id)) : undefined;
    const visible: Node360[] = [];
    for (const node of nodes) if (await this.withinScope(viewer, node, docs)) visible.push(node);
    return visible.slice(0, 20).map((node) => ({
      id: node.id,
      name: node.name,
      code: node.code,
      status: node.status,
      statusLabel: node.statusLabel,
      tone: node.tone,
      areaName: node.areaName,
    }));
  }
}

function rankCriticality(value: Criticality360): number {
  return ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'].indexOf(value);
}

/** Impacto indireto pesa menos que o direto: cai um nível a cada salto além do primeiro. */
function softenCriticality(value: Criticality360, depth: number): Criticality360 {
  const scale: Criticality360[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'];
  return scale[Math.min(scale.length - 1, scale.indexOf(value) + depth - 1)];
}

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}
