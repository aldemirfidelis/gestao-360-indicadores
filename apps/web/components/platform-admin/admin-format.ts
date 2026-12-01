import { ApiError } from '../../lib/api-error';

/**
 * Rótulos e formatos do Portal Admin Global. Nada de código cru na tela:
 * situações, ações de auditoria e contadores aparecem em português.
 */

export type Tone = 'green' | 'yellow' | 'red' | 'blue' | 'purple' | 'gray';

const COMPANY_STATUS: Record<string, string> = {
  ACTIVE: 'Ativa',
  SUSPENDED: 'Suspensa',
  INACTIVE: 'Inativa',
};

const LIFECYCLE: Record<string, string> = {
  ACTIVE: 'Em operação',
  IMPLEMENTATION: 'Em implantação',
  TRIAL: 'Em teste',
  SUSPENDED: 'Suspensa',
  INACTIVE: 'Inativa',
};

const LIFECYCLE_TONE: Record<string, Tone> = {
  ACTIVE: 'green',
  IMPLEMENTATION: 'blue',
  TRIAL: 'purple',
  SUSPENDED: 'red',
  INACTIVE: 'gray',
};

export const COMPANY_STATUS_OPTIONS = Object.entries(COMPANY_STATUS).map(([value, label]) => ({ value, label }));
export const LIFECYCLE_OPTIONS = Object.entries(LIFECYCLE).map(([value, label]) => ({ value, label }));

export function companyStatusLabel(value?: string | null) {
  return value ? COMPANY_STATUS[value] ?? humanizeCode(value) : '—';
}

export function lifecycleLabel(value?: string | null) {
  return value ? LIFECYCLE[value] ?? humanizeCode(value) : '—';
}

export function lifecycleTone(value?: string | null): Tone {
  return value ? LIFECYCLE_TONE[value] ?? 'gray' : 'gray';
}

const USER_ROLE: Record<string, string> = {
  SUPER_ADMIN: 'Superadministrador',
  COMPANY_ADMIN: 'Administrador',
  DIRECTOR: 'Diretor',
  MANAGER: 'Gestor',
  ANALYST: 'Analista',
  COLLABORATOR: 'Colaborador',
  VIEWER: 'Leitor',
};

export function userRoleLabel(value?: string | null) {
  return value ? USER_ROLE[value] ?? humanizeCode(value) : '—';
}

const USER_STATUS: Record<string, string> = { ACTIVE: 'Ativo', INACTIVE: 'Inativo', BLOCKED: 'Bloqueado', PENDING: 'Pendente' };

export function userStatusLabel(value?: string | null) {
  return value ? USER_STATUS[value] ?? humanizeCode(value) : '—';
}

export function userStatusTone(value?: string | null): Tone {
  if (value === 'ACTIVE') return 'green';
  if (value === 'BLOCKED') return 'red';
  if (value === 'PENDING') return 'yellow';
  return 'gray';
}

const RESULT: Record<string, string> = { SUCCESS: 'Sucesso', ERROR: 'Erro', DENIED: 'Negado', FAILED: 'Falhou' };

export function resultLabel(value?: string | null) {
  return value ? RESULT[value.toUpperCase()] ?? humanizeCode(value) : 'Sucesso';
}

export function resultTone(value?: string | null): Tone {
  const normalized = (value ?? 'SUCCESS').toUpperCase();
  if (normalized === 'SUCCESS') return 'green';
  if (normalized === 'DENIED') return 'yellow';
  return 'red';
}

const AUDIT_ACTIONS: Record<string, string> = {
  // Portal Admin Global
  SYNC_FOUNDATION: 'Sincronizou o catálogo',
  COMPANY_CREATE: 'Cadastrou empresa',
  COMPANY_UPDATE: 'Editou empresa',
  COMPANY_SUSPEND: 'Suspendeu empresa',
  COMPANY_REACTIVATE: 'Reativou empresa',
  COMPANY_STATUS_CHANGE: 'Alterou situação da empresa',
  MODULE_BLOCK: 'Bloqueou módulo ou tela',
  MODULE_CHANGE: 'Alterou módulo ou tela',
  PLAN_APPLY: 'Realinhou empresa ao plano',
  PLAN_CREATE: 'Criou plano',
  PLAN_UPDATE: 'Editou plano',
  USER_STATUS_CHANGE: 'Alterou situação de usuário',
  USER_SESSIONS_REVOKE: 'Encerrou sessões de usuário',
  USER_SESSION_REVOKE: 'Encerrou sessão de usuário',
  SUPPORT_MODE_START: 'Iniciou modo suporte',
  SUPPORT_MODE_END: 'Encerrou modo suporte',
  FEATURE_FLAG_CREATE: 'Criou funcionalidade experimental',
  FEATURE_FLAG_UPDATE: 'Alterou funcionalidade experimental',
  MAINTENANCE_CREATE: 'Programou manutenção',
  UPDATE_SEO_PRESENCE: 'Atualizou SEO e presença digital',
  PORTAL_EMAIL_SETTINGS_UPDATE: 'Alterou servidor de e-mail',
  PORTAL_EMAIL_TEST: 'Testou envio de e-mail',
  PORTAL_MAILBOX_CREATE: 'Cadastrou remetente',
  PORTAL_MAILBOX_UPDATE: 'Editou remetente',
  PORTAL_MAILBOX_SET_DEFAULT: 'Definiu remetente padrão',
  PORTAL_MAILBOX_DELETE: 'Removeu remetente',
  CONTACT_MARK_READ: 'Marcou contato como lido',
  CONTACT_MARK_UNREAD: 'Marcou contato como não lido',
  CONTACT_DELETE: 'Excluiu contato do site',
  TICKET_UPDATE: 'Atualizou chamado',
  ACCOUNT_PASSWORD_CHANGE: 'Trocou a própria senha',
  ACCOUNT_SESSION_REVOKE: 'Encerrou uma sessão própria',
  ACCOUNT_SESSIONS_REVOKE_OTHERS: 'Encerrou as outras sessões próprias',
  INTERNAL_USER_CREATE: 'Convidou membro da equipe',
  INTERNAL_USER_UPDATE: 'Editou membro da equipe',
  INTERNAL_USER_BLOCK: 'Bloqueou membro da equipe',
  INTERNAL_USER_PASSWORD_RESET: 'Redefiniu senha de membro da equipe',
  INTERNAL_USER_SESSIONS_REVOKE: 'Encerrou sessões de membro da equipe',
  INTERNAL_SESSION_REVOKE: 'Encerrou sessão interna',
  // Auditoria das empresas
  LOGIN: 'Entrada',
  LOGOUT: 'Saída',
  CREATE: 'Criação',
  UPDATE: 'Edição',
  DELETE: 'Exclusão',
  PERMISSION_CHANGE: 'Permissões',
  EXPORT: 'Exportação',
  IMPORT: 'Importação',
  VIEW: 'Consulta',
  APPROVE: 'Aprovação',
  REJECT: 'Reprovação',
  // Acessos ao Portal Admin
  DENIED: 'Acesso negado',
  PASSWORD_CHANGE: 'Troca de senha',
};

export const COMPANY_AUDIT_ACTIONS = ['LOGIN', 'LOGOUT', 'CREATE', 'UPDATE', 'DELETE', 'PERMISSION_CHANGE'];

export function auditActionLabel(value?: string | null) {
  if (!value) return '—';
  return AUDIT_ACTIONS[value] ?? humanizeCode(value);
}

/** Ações de auditoria da plataforma oferecidas no filtro (as mais comuns primeiro). */
export const PLATFORM_AUDIT_FILTERS = [
  'COMPANY_CREATE',
  'COMPANY_UPDATE',
  'COMPANY_SUSPEND',
  'COMPANY_REACTIVATE',
  'MODULE_CHANGE',
  'MODULE_BLOCK',
  'PLAN_APPLY',
  'PLAN_UPDATE',
  'USER_STATUS_CHANGE',
  'USER_SESSIONS_REVOKE',
  'SUPPORT_MODE_START',
  'INTERNAL_USER_CREATE',
  'INTERNAL_USER_UPDATE',
  'INTERNAL_USER_PASSWORD_RESET',
  'ACCOUNT_PASSWORD_CHANGE',
  'TICKET_UPDATE',
  'CONTACT_DELETE',
  'UPDATE_SEO_PRESENCE',
  'PORTAL_EMAIL_SETTINGS_UPDATE',
  'SYNC_FOUNDATION',
].map((value) => ({ value, label: auditActionLabel(value) }));

const USAGE: Record<string, string> = {
  users: 'Usuários',
  branches: 'Filiais',
  orgNodes: 'Áreas e setores',
  indicators: 'Indicadores',
  actions: 'Planos de ação',
  documents: 'Documentos',
  audits: 'Auditorias',
  forms: 'Formulários',
};

export function usageLabel(key: string) {
  return USAGE[key] ?? humanizeCode(key);
}

export const TICKET_STATUSES = ['Aberto', 'Em análise', 'Em atendimento', 'Aguardando retorno do solicitante', 'Resolvido', 'Encerrado', 'Cancelado'];
export const TICKET_PRIORITIES = ['Baixa', 'Média', 'Alta', 'Crítica'];
export const CLOSED_TICKET_STATUSES = new Set(['Resolvido', 'Encerrado', 'Cancelado']);

export function ticketStatusLabel(value: string) {
  return value === 'Aguardando retorno do solicitante' ? 'Aguardando retorno' : value;
}

export function ticketStatusTone(value: string): Tone {
  if (value === 'Aberto') return 'yellow';
  if (value === 'Em atendimento' || value === 'Em análise') return 'blue';
  if (value === 'Aguardando retorno do solicitante') return 'purple';
  if (value === 'Resolvido' || value === 'Encerrado') return 'green';
  return 'gray';
}

export function priorityTone(value: string): Tone {
  if (value === 'Crítica' || value === 'Alta') return 'red';
  if (value === 'Média') return 'yellow';
  return 'gray';
}

export function humanizeCode(value: string) {
  const text = value.replace(/[_.-]+/g, ' ').trim().toLowerCase();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : value;
}

// ---- Datas e números ----

const DATE_TIME = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
const DATE = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'America/Sao_Paulo' });
const DAY_MONTH = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', timeZone: 'America/Sao_Paulo' });
const TIME = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
const NUMBER = new Intl.NumberFormat('pt-BR');
const MONEY = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

function toDate(value: unknown): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDateTime(value: unknown) {
  const date = toDate(value);
  return date ? DATE_TIME.format(date) : '—';
}

export function formatDate(value: unknown) {
  const date = toDate(value);
  return date ? DATE.format(date) : '—';
}

const DATE_ONLY = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'UTC' });

/** Datas sem hora (fim de contrato) são gravadas à meia-noite UTC: não convertem de fuso. */
export function formatDateOnly(value: unknown) {
  const date = toDate(value);
  return date ? DATE_ONLY.format(date) : '—';
}

/** Nome do plano; sem o cadastro à mão, o código vira texto legível. */
export function planLabel(code?: string | null, names?: Map<string, string>) {
  if (!code) return 'Sem plano';
  return names?.get(code) ?? humanizeCode(code);
}

/** "12 de nov." a partir de AAAA-MM-DD (dia de Brasília). */
export function formatDayMonth(day: string) {
  const date = toDate(`${day}T12:00:00-03:00`);
  return date ? DAY_MONTH.format(date).replace('.', '') : day;
}

/** "agora", "há 5 min", "há 3 h", "ontem às 14:10", "há 4 dias" ou a data. */
export function formatRelative(value: unknown, now: Date = new Date()) {
  const date = toDate(value);
  if (!date) return '—';
  const diff = now.getTime() - date.getTime();
  const minutes = Math.round(diff / 60_000);
  if (diff < 0) {
    const ahead = Math.round(-diff / 86_400_000);
    return ahead <= 0 ? 'hoje' : ahead === 1 ? 'amanhã' : `em ${ahead} dias`;
  }
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24 && DATE.format(date) === DATE.format(now)) return `há ${hours} h`;
  const yesterday = new Date(now.getTime() - 86_400_000);
  if (DATE.format(date) === DATE.format(yesterday)) return `ontem às ${TIME.format(date)}`;
  const days = Math.round(diff / 86_400_000);
  if (days < 30) return `há ${Math.max(days, 1)} dias`;
  return DATE.format(date);
}

export function formatNumber(value: unknown) {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? NUMBER.format(number) : '—';
}

export function formatMoney(cents?: number | null) {
  return MONEY.format((cents ?? 0) / 100);
}

/** "1.299,90", "1299.9", "R$ 99" → centavos; vazio → 0; inválido → null. */
export function centsFromInput(text: string): number | null {
  const cleaned = text.replace(/[R$\s]/g, '');
  if (!cleaned) return 0;
  const normalized = cleaned.includes(',') ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned;
  if (!/^\d+(\.\d{0,2})?$/.test(normalized)) return null;
  return Math.round(Number(normalized) * 100);
}

export function moneyInputFromCents(cents?: number | null) {
  return ((cents ?? 0) / 100).toFixed(2).replace('.', ',');
}

export function formatBytes(bytes?: number | null) {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: value >= 100 || unit === 0 ? 0 : 1 }).format(value)} ${units[unit]}`;
}

export function formatStorageMb(mb?: number | null) {
  if (mb === null || mb === undefined) return 'Ilimitado';
  return mb >= 1024 ? `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(mb / 1024)} GB` : `${mb} MB`;
}

export function formatUptime(seconds?: number | null) {
  if (seconds === null || seconds === undefined) return '—';
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  if (days > 0) return `${days} d ${hours} h`;
  if (hours > 0) return `${hours} h ${minutes} min`;
  return `${Math.max(minutes, 1)} min`;
}

/** "Chrome no Windows", "Safari no iPhone"... a partir do user-agent. */
export function deviceLabel(userAgent?: string | null) {
  if (!userAgent) return 'Dispositivo não informado';
  const ua = userAgent;
  const browser = /Edg\//.test(ua) ? 'Edge'
    : /OPR\//.test(ua) ? 'Opera'
      : /Firefox\//.test(ua) ? 'Firefox'
        : /Chrome\//.test(ua) ? 'Chrome'
          : /Safari\//.test(ua) ? 'Safari'
            : /curl|axios|node|python|okhttp|Postman/i.test(ua) ? 'Cliente de API'
              : 'Navegador';
  const system = /iPhone/.test(ua) ? 'iPhone'
    : /iPad/.test(ua) ? 'iPad'
      : /Android/.test(ua) ? 'Android'
        : /Windows/.test(ua) ? 'Windows'
          : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
            : /Linux/.test(ua) ? 'Linux'
              : null;
  return system ? `${browser} no ${system}` : browser;
}

export function initials(name?: string | null) {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return `${parts[0][0]}${parts.length > 1 ? parts[parts.length - 1][0] : ''}`.toUpperCase();
}

/** 00.000.000/0000-00 enquanto se digita (só dígitos são considerados). */
export function maskCnpj(value: string) {
  const digits = value.replace(/\D/g, '').slice(0, 14);
  return digits
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
}

export function isValidCnpj(value: string) {
  const digits = value.replace(/\D/g, '');
  if (digits.length !== 14 || /^(\d)\1+$/.test(digits)) return false;
  const check = (length: number) => {
    const weights = length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((total, weight, index) => total + Number(digits[index]) * weight, 0);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return check(12) === Number(digits[12]) && check(13) === Number(digits[13]);
}

export const BR_STATES = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];

/** Mensagem legível de um erro da API (usa a primeira regra de validação quando houver). */
export function apiErrorMessage(error: unknown, fallback = 'Não foi possível concluir a operação.') {
  if (error instanceof ApiError) {
    const body = error.body as { issues?: Array<{ message?: string; path?: unknown[] }>; message?: unknown } | null;
    const issue = body?.issues?.find((item) => item?.message);
    if (issue?.message) return issue.message;
    if (Array.isArray(body?.message)) return String(body?.message[0] ?? fallback);
    return error.message || fallback;
  }
  if (error instanceof TypeError) return 'Sem conexão com o servidor. Tente novamente.';
  return error instanceof Error && error.message ? error.message : fallback;
}

export function companyDisplayName(company?: { name: string; tradeName?: string | null } | null) {
  return company ? company.tradeName || company.name : '';
}

/** Teto "redondo" do eixo, com a marca do meio inteira: 7 → 8, 23 → 30, 140 → 150. */
export function niceAxisMax(value: number) {
  if (value <= 0) return 4;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 1.2, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20]) {
    const top = Math.round(step * magnitude * 1000) / 1000;
    if (top >= value && Number.isInteger(top / 2)) return top;
  }
  return Math.ceil(value / 2) * 2;
}

/** Diferença campo a campo entre o antes e o depois (JSON gravado na auditoria). */
export function auditDiff(before: string | null | undefined, after: string | null | undefined) {
  const parse = (value?: string | null) => {
    if (!value) return null;
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };
  const a = parse(before);
  const b = parse(after);
  if (!a || !b) return null;
  const keys = Array.from(new Set([...Object.keys(a), ...Object.keys(b)])).filter((key) => !['updatedAt', 'createdAt'].includes(key));
  return keys
    .map((key) => ({ key, before: a[key], after: b[key] }))
    .filter((item) => JSON.stringify(item.before) !== JSON.stringify(item.after));
}

/** Autor registrado no payload quando a ação veio da equipe do Portal Admin. */
export function payloadActor(payload?: string | null): { name: string | null; email: string | null; origin: string } | null {
  if (!payload) return null;
  try {
    const parsed = JSON.parse(payload) as { actor?: { name?: string | null; email?: string | null; origin?: string } };
    if (!parsed?.actor || (!parsed.actor.email && !parsed.actor.name)) return null;
    return { name: parsed.actor.name ?? null, email: parsed.actor.email ?? null, origin: parsed.actor.origin ?? 'Portal Admin Global' };
  } catch {
    return null;
  }
}

export function displayValue(value: unknown) {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}
