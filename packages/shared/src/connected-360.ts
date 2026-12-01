import { isProductModuleActive } from './product-scope';

/**
 * Vocabulário comum da "Conexão 360": todo registro que participa da Visão 360°,
 * do Meu Dia, da busca e da Central de Impactos é identificado por um destes
 * tipos. API e web usam os mesmos rótulos, tons e endereços.
 */
export const ENTITY_360_TYPES = [
  'INDICATOR',
  'STRATEGIC_OBJECTIVE',
  'OKR_OBJECTIVE',
  'DEVIATION',
  'TREATMENT',
  'ACTION_PLAN',
  'PROJECT',
  'PROCESS',
  'DOCUMENT',
  'MEETING',
  'MONTHLY_MEETING',
  'ORG_NODE',
  'RISK',
  'NON_CONFORMITY',
  'AUDIT',
] as const;

export type Entity360Type = (typeof ENTITY_360_TYPES)[number];
export type Tone360 = 'green' | 'yellow' | 'red' | 'blue' | 'gray';
export type Criticality360 = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'INFO';

export interface Entity360Definition {
  label: string;
  plural: string;
  /** Prefixo de permissão (`<prefixo>:view`, `<prefixo>:manage`). */
  permission: string;
  /** Chave do AccessService quando o módulo de origem restringe por área; null quando não restringe. */
  areaModule: string | null;
  /** Código do módulo no escopo do produto; null = núcleo sempre ativo. */
  productModule: string | null;
}

export const ENTITY_360: Record<Entity360Type, Entity360Definition> = {
  INDICATOR: { label: 'Indicador', plural: 'Indicadores', permission: 'indicators', areaModule: 'indicators', productModule: null },
  STRATEGIC_OBJECTIVE: { label: 'Objetivo estratégico', plural: 'Objetivos estratégicos', permission: 'strategy', areaModule: null, productModule: null },
  OKR_OBJECTIVE: { label: 'Objetivo de OKR', plural: 'OKRs', permission: 'okrs', areaModule: null, productModule: null },
  DEVIATION: { label: 'Desvio', plural: 'Desvios', permission: 'deviations', areaModule: 'deviations', productModule: null },
  TREATMENT: { label: 'Tratativa', plural: 'Tratativas', permission: 'deviations', areaModule: 'deviations', productModule: null },
  ACTION_PLAN: { label: 'Plano de ação', plural: 'Planos de ação', permission: 'actions', areaModule: 'actions', productModule: null },
  PROJECT: { label: 'Projeto', plural: 'Projetos', permission: 'projects', areaModule: null, productModule: null },
  PROCESS: { label: 'Processo', plural: 'Processos', permission: 'processes', areaModule: 'processes', productModule: 'processes' },
  DOCUMENT: { label: 'Documento', plural: 'Documentos', permission: 'doc', areaModule: 'documents', productModule: 'documents' },
  MEETING: { label: 'Reunião', plural: 'Reuniões', permission: 'meetings', areaModule: 'meetings', productModule: null },
  MONTHLY_MEETING: { label: 'Reunião Mensal', plural: 'Reuniões mensais', permission: 'monthly', areaModule: null, productModule: null },
  ORG_NODE: { label: 'Área', plural: 'Estrutura organizacional', permission: 'org', areaModule: null, productModule: null },
  RISK: { label: 'Risco', plural: 'Riscos', permission: 'risks', areaModule: null, productModule: 'risks' },
  NON_CONFORMITY: { label: 'Não conformidade', plural: 'Não conformidades', permission: 'nc', areaModule: null, productModule: 'nonconformities' },
  AUDIT: { label: 'Auditoria', plural: 'Auditorias', permission: 'audits', areaModule: null, productModule: 'audits' },
};

/** Ordem de exibição dos grupos (fluxo de gestão: estratégia → medição → melhoria → rito). */
export const ENTITY_360_ORDER: Entity360Type[] = [
  'ORG_NODE',
  'STRATEGIC_OBJECTIVE',
  'OKR_OBJECTIVE',
  'INDICATOR',
  'DEVIATION',
  'TREATMENT',
  'ACTION_PLAN',
  'PROJECT',
  'PROCESS',
  'DOCUMENT',
  'MEETING',
  'MONTHLY_MEETING',
  'RISK',
  'NON_CONFORMITY',
  'AUDIT',
];

const ALIASES: Record<string, Entity360Type> = {
  RISK_REGISTER: 'RISK',
  NC: 'NON_CONFORMITY',
  NONCONFORMITY: 'NON_CONFORMITY',
  SECTOR: 'ORG_NODE',
  AREA: 'ORG_NODE',
  ORG: 'ORG_NODE',
  ACTION: 'ACTION_PLAN',
  OBJECTIVE: 'STRATEGIC_OBJECTIVE',
  STRATEGY_OBJECTIVE: 'STRATEGIC_OBJECTIVE',
  OKR: 'OKR_OBJECTIVE',
  TREATMENT_CASE: 'TREATMENT',
};

/** Converte o tipo recebido (maiúsculo, minúsculo ou apelido legado) no tipo canônico. */
export function normalizeEntity360Type(raw: string | null | undefined): Entity360Type | null {
  const value = String(raw ?? '').trim().toUpperCase();
  if (!value) return null;
  if ((ENTITY_360_TYPES as readonly string[]).includes(value)) return value as Entity360Type;
  return ALIASES[value] ?? null;
}

/** Tipo existe e o módulo dele está ativo no produto. */
export function isEntity360Active(type: Entity360Type): boolean {
  const module = ENTITY_360[type].productModule;
  return module === null || isProductModuleActive(module);
}

export function entity360Label(type: string | null | undefined): string {
  const normalized = normalizeEntity360Type(type);
  return normalized ? ENTITY_360[normalized].label : String(type ?? 'Registro');
}

export interface Entity360HrefContext {
  mapId?: string | null;
  indicatorId?: string | null;
  processId?: string | null;
}

/** Endereço da tela que abre o registro (null quando não há tela ativa). */
export function entity360Href(type: Entity360Type, id: string, ctx: Entity360HrefContext = {}): string | null {
  if (!isEntity360Active(type)) return null;
  const enc = encodeURIComponent(id);
  switch (type) {
    case 'INDICATOR':
      return `/indicators/${enc}`;
    case 'STRATEGIC_OBJECTIVE':
      return ctx.mapId ? `/strategy/${encodeURIComponent(ctx.mapId)}?objective=${enc}` : '/strategy';
    case 'OKR_OBJECTIVE':
      return `/okrs?objective=${enc}`;
    case 'DEVIATION':
      return `/deviations/${enc}`;
    case 'TREATMENT':
      return ctx.indicatorId ? `/indicators/${encodeURIComponent(ctx.indicatorId)}` : '/deviations';
    case 'ACTION_PLAN':
      return `/actions/${enc}`;
    case 'PROJECT':
      return `/projects/${enc}`;
    case 'PROCESS':
      return `/processes/${enc}`;
    case 'DOCUMENT':
      return `/documents/${enc}`;
    case 'MEETING':
      return `/meetings/${enc}`;
    case 'MONTHLY_MEETING':
      return `/monthly-results/${enc}`;
    case 'ORG_NODE':
      return `/org?node=${enc}`;
    case 'RISK':
      return '/risks';
    case 'NON_CONFORMITY':
      return '/nonconformities';
    case 'AUDIT':
      return '/audits';
    default:
      return null;
  }
}

/** Rótulos dos tipos da árvore organizacional (semântica atual: SECTOR = Área, AREA = Setor). */
export const ORG_NODE_TYPE_LABELS: Record<string, string> = {
  COMPANY: 'Empresa',
  BRANCH: 'Filial',
  UNIT: 'Pilar',
  DIRECTORATE: 'Diretriz',
  MANAGEMENT: 'Gerência',
  COORDINATION: 'Coordenação',
  SECTOR: 'Área',
  SUBSECTOR: 'Subárea',
  AREA: 'Setor',
  SUBAREA: 'Subsetor',
  DEPARTMENT: 'Departamento',
  COST_CENTER: 'Centro de custo',
  MACROPROCESS: 'Macroprocesso',
  PROCESS: 'Processo',
};

export function orgNodeTypeLabel(type: string | null | undefined): string {
  return ORG_NODE_TYPE_LABELS[String(type ?? '')] ?? 'Unidade';
}

type StatusMap = Record<string, [string, Tone360]>;

const LIGHT: StatusMap = {
  GREEN: ['No alvo', 'green'],
  YELLOW: ['Atenção', 'yellow'],
  RED: ['Fora da meta', 'red'],
  GRAY: ['Sem lançamento', 'gray'],
};

const STATUS: Partial<Record<Entity360Type, StatusMap>> = {
  INDICATOR: { ACTIVE: ['Ativo', 'blue'], INACTIVE: ['Inativo', 'gray'], IN_REVIEW: ['Em revisão', 'yellow'] },
  STRATEGIC_OBJECTIVE: {
    PLANNED: ['Planejado', 'gray'],
    ON_TRACK: ['No rumo', 'green'],
    AT_RISK: ['Em risco', 'yellow'],
    OFF_TRACK: ['Fora do rumo', 'red'],
    DONE: ['Concluído', 'green'],
    CANCELLED: ['Cancelado', 'gray'],
  },
  DEVIATION: {
    OPEN: ['Aberto', 'red'],
    IN_ANALYSIS: ['Em análise', 'yellow'],
    WAITING_ACTION: ['Aguardando plano', 'yellow'],
    IN_PROGRESS: ['Em tratamento', 'blue'],
    CLOSED: ['Encerrado', 'green'],
    CLOSED_LATE: ['Encerrado com atraso', 'green'],
    CANCELLED: ['Cancelado', 'gray'],
  },
  TREATMENT: {
    OUT_OF_GOAL: ['Fora da meta', 'red'],
    AWAITING_CAUSE_ANALYSIS: ['Aguardando análise de causa', 'red'],
    CAUSE_ANALYSIS_CREATED: ['Causa em análise', 'yellow'],
    MEETING_SCHEDULED: ['Reunião agendada', 'yellow'],
    MEETING_COMPLETED: ['Reunião realizada', 'yellow'],
    ACTION_PLAN_CREATED: ['Plano criado', 'blue'],
    ACTIONS_IN_PROGRESS: ['Ações em andamento', 'blue'],
    ACTIONS_OVERDUE: ['Ações atrasadas', 'red'],
    AWAITING_EVIDENCE: ['Aguardando evidência', 'yellow'],
    AWAITING_REEVALUATION: ['Aguardando reavaliação', 'yellow'],
    RESOLVED: ['Resolvida', 'green'],
    UNRESOLVED: ['Não resolvida', 'red'],
    REOPENED: ['Reaberta', 'yellow'],
    CONCLUDED: ['Concluída', 'green'],
    IGNORED_TEMPORARILY: ['Ignorada temporariamente', 'gray'],
  },
  ACTION_PLAN: {
    DRAFT: ['Rascunho', 'gray'],
    NOT_STARTED: ['Não iniciado', 'gray'],
    UNDER_ANALYSIS: ['Em análise', 'blue'],
    IN_PROGRESS: ['Em andamento', 'blue'],
    WAITING_THIRD: ['Aguardando terceiros', 'yellow'],
    WAITING_EVIDENCE: ['Aguardando evidência', 'yellow'],
    WAITING_VALIDATION: ['Aguardando validação', 'yellow'],
    PAUSED: ['Pausado', 'yellow'],
    DONE: ['Concluído', 'green'],
    DONE_LATE: ['Concluído com atraso', 'green'],
    CANCELLED: ['Cancelado', 'gray'],
    REOPENED: ['Reaberto', 'yellow'],
    INEFFECTIVE: ['Ineficaz', 'red'],
    EFFECTIVE: ['Eficaz', 'green'],
  },
  PROJECT: {
    PLANNED: ['Planejado', 'gray'],
    IN_PROGRESS: ['Em andamento', 'blue'],
    ON_HOLD: ['Pausado', 'yellow'],
    DONE: ['Concluído', 'green'],
    CANCELLED: ['Cancelado', 'gray'],
  },
  PROCESS: {
    DRAFT: ['Rascunho', 'gray'],
    ACTIVE: ['Ativo', 'green'],
    UNDER_REVIEW: ['Em revisão', 'yellow'],
    ARCHIVED: ['Arquivado', 'gray'],
  },
  DOCUMENT: {
    DRAFT: ['Rascunho', 'gray'],
    IN_DEVELOPMENT: ['Em elaboração', 'gray'],
    WAITING_REVIEW: ['Aguardando revisão', 'yellow'],
    REVIEW: ['Em revisão', 'yellow'],
    IN_REVIEW: ['Em revisão', 'yellow'],
    ADJUSTMENTS_REQUESTED: ['Ajustes solicitados', 'yellow'],
    REVIEWED: ['Revisado', 'blue'],
    WAITING_APPROVAL: ['Aguardando aprovação', 'yellow'],
    IN_APPROVAL: ['Em aprovação', 'yellow'],
    REJECTED: ['Reprovado', 'red'],
    APPROVED: ['Aprovado', 'blue'],
    SCHEDULED_PUBLICATION: ['Publicação agendada', 'blue'],
    PUBLISHED: ['Publicado', 'green'],
    NEAR_EXPIRATION: ['Próximo do vencimento', 'yellow'],
    EXPIRED: ['Vencido', 'red'],
    PERIODIC_REVIEW: ['Em revisão periódica', 'yellow'],
    REPLACED: ['Substituído', 'gray'],
    OBSOLETE: ['Obsoleto', 'gray'],
    ARCHIVED: ['Arquivado', 'gray'],
    CANCELLED: ['Cancelado', 'gray'],
  },
  MEETING: {
    SCHEDULED: ['Agendada', 'blue'],
    COMPLETED: ['Realizada', 'green'],
    CANCELLED: ['Cancelada', 'gray'],
  },
  MONTHLY_MEETING: {
    PREPARING: ['Em preparação', 'gray'],
    READY: ['Pronta', 'blue'],
    IN_PROGRESS: ['Em andamento', 'blue'],
    CLOSED: ['Encerrada', 'green'],
    REOPENED: ['Reaberta', 'yellow'],
    CANCELLED: ['Cancelada', 'gray'],
  },
  ORG_NODE: { ACTIVE: ['Ativa', 'green'], INACTIVE: ['Inativa', 'gray'] },
};
STATUS.OKR_OBJECTIVE = STATUS.STRATEGIC_OBJECTIVE;

const FINAL_STATUSES: Partial<Record<Entity360Type, string[]>> = {
  ACTION_PLAN: ['DONE', 'DONE_LATE', 'CANCELLED', 'EFFECTIVE', 'INEFFECTIVE'],
  PROJECT: ['DONE', 'CANCELLED'],
  DEVIATION: ['CLOSED', 'CLOSED_LATE', 'CANCELLED'],
};

export interface Status360Options {
  /** Farol do último resultado (indicadores). */
  light?: string | null;
  /** Prazo do registro: vencido e não finalizado vira "atrasado". */
  dueDate?: Date | string | null;
  now?: Date;
}

export interface Status360 {
  label: string;
  tone: Tone360;
  overdue: boolean;
}

/** Rótulo e tom de cor do status de qualquer registro da Conexão 360. */
export function status360(type: Entity360Type, status: string | null | undefined, opts: Status360Options = {}): Status360 {
  if (type === 'INDICATOR' && opts.light && status !== 'INACTIVE') {
    const [label, tone] = LIGHT[opts.light] ?? LIGHT.GRAY;
    return { label, tone, overdue: false };
  }
  const key = String(status ?? '');
  const [label, tone] = STATUS[type]?.[key] ?? [key ? humanizeStatus(key) : 'Sem status', 'gray' as Tone360];
  const due = opts.dueDate ? new Date(opts.dueDate) : null;
  const finals = FINAL_STATUSES[type];
  const overdue = Boolean(
    finals && due && !Number.isNaN(due.getTime()) && due.getTime() < (opts.now ?? new Date()).getTime() && !finals.includes(key),
  );
  return overdue ? { label: `${label} · atrasado`, tone: 'red', overdue } : { label, tone, overdue };
}

function humanizeStatus(key: string): string {
  const text = key.toLowerCase().replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Tipos de vínculo manual aceitos (chave gravada → rótulo exibido). */
export const RELATION_360_TYPES: Record<string, string> = {
  pertence_a: 'Pertence a',
  depende_de: 'Depende de',
  impacta: 'Impacta',
  originou: 'Originou',
  trata: 'Trata / endereça',
  monitora: 'Monitora',
  atende: 'Atende / cumpre',
  controlado_por: 'É controlado por',
  suporta: 'Suporta / habilita',
  referencia: 'Referência',
  utiliza_documento: 'Utiliza documento',
  discussao_reuniao: 'Discutido em reunião',
};

export const CRITICALITY_360_LABELS: Record<Criticality360, string> = {
  CRITICAL: 'Crítico',
  HIGH: 'Alto',
  MEDIUM: 'Médio',
  LOW: 'Baixo',
  INFO: 'Informativo',
};
