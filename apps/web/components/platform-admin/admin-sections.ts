import {
  Activity,
  ArrowLeftRight,
  Building2,
  Database,
  Eye,
  Globe2,
  Inbox,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  Mail,
  MousePointerClick,
  Network,
  PackageCheck,
  ScrollText,
  ServerCog,
  Settings2,
  ShieldCheck,
  UserCog,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

export type SectionKey =
  | 'dashboard'
  | 'inbox'
  | 'companies'
  | 'plans'
  | 'modules'
  | 'users'
  | 'orgStructure'
  | 'visibilityAdmin'
  | 'generalSettings'
  | 'externalIntegrations'
  | 'privacidade'
  | 'companyAudit'
  | 'databaseAdmin'
  | 'siteVisitors'
  | 'seoPresence'
  | 'security'
  | 'team'
  | 'audit'
  | 'email'
  | 'portalAdmin'
  | 'system'
  | 'account';

export type SectionGroup = 'Visão geral' | 'Clientes' | 'Empresa selecionada' | 'Site e presença' | 'Plataforma';

export interface SectionItem {
  key: SectionKey;
  label: string;
  /** Rótulo curto para a barra inferior do celular. */
  short?: string;
  description: string;
  icon: LucideIcon;
  group: SectionGroup | null;
  /** Basta UMA das permissões (lista vazia = qualquer usuário interno). */
  permissions: string[];
  /** Opera sobre a empresa escolhida no seletor do topo. */
  companyScoped?: boolean;
  keywords?: string;
}

export const SECTION_GROUPS: SectionGroup[] = ['Visão geral', 'Clientes', 'Empresa selecionada', 'Site e presença', 'Plataforma'];

export const SECTIONS: SectionItem[] = [
  {
    key: 'dashboard',
    label: 'Painel',
    description: 'Saúde da plataforma, pendências e uso das empresas.',
    icon: LayoutDashboard,
    group: 'Visão geral',
    permissions: ['platform.dashboard.view'],
    keywords: 'inicio resumo indicadores kpi',
  },
  {
    key: 'inbox',
    label: 'Caixa de entrada',
    short: 'Entrada',
    description: 'Contatos recebidos pelo site e chamados de suporte das empresas.',
    icon: Inbox,
    group: 'Visão geral',
    permissions: ['platform.inbox.view'],
    keywords: 'mensagens contato chamado suporte helpdesk ticket lead',
  },
  {
    key: 'companies',
    label: 'Empresas',
    description: 'Cadastro, plano, situação e contrato de cada cliente.',
    icon: Building2,
    group: 'Clientes',
    permissions: ['platform.companies.view'],
    keywords: 'clientes tenants cnpj cadastro contrato',
  },
  {
    key: 'plans',
    label: 'Planos',
    description: 'Pacotes comerciais: preço, limites e abas incluídas.',
    icon: ListChecks,
    group: 'Clientes',
    permissions: ['platform.plans.view'],
    keywords: 'preco mensalidade comercial pacote',
  },
  {
    key: 'modules',
    label: 'Módulos e telas',
    description: 'O que cada empresa enxerga: plano, exceções por aba e telas bloqueadas.',
    icon: PackageCheck,
    group: 'Clientes',
    permissions: ['platform.modules.view'],
    keywords: 'matriz abas liberar bloquear excecao telas paginas',
  },
  {
    key: 'users',
    label: 'Usuários e permissões',
    short: 'Usuários',
    description: 'Contas, perfis de acesso e permissões da empresa selecionada.',
    icon: Users,
    group: 'Empresa selecionada',
    permissions: ['platform.users.view'],
    companyScoped: true,
    keywords: 'contas login perfil acesso senha',
  },
  {
    key: 'orgStructure',
    label: 'Áreas e setores',
    description: 'Árvore organizacional, responsáveis e códigos da empresa selecionada.',
    icon: Network,
    group: 'Empresa selecionada',
    permissions: ['platform.companies.view'],
    companyScoped: true,
    keywords: 'organograma arvore estrutura',
  },
  {
    key: 'visibilityAdmin',
    label: 'Visibilidade',
    description: 'Quem vê dados de quais áreas, com exceções e simulação por usuário.',
    icon: Eye,
    group: 'Empresa selecionada',
    permissions: ['platform.users.view'],
    companyScoped: true,
    keywords: 'matriz visibilidade areas excecoes simular',
  },
  {
    key: 'generalSettings',
    label: 'Configurações da empresa',
    description: 'Filiais, parâmetros, perfis e opções do sistema da empresa selecionada.',
    icon: Settings2,
    group: 'Empresa selecionada',
    permissions: ['platform.companies.view'],
    companyScoped: true,
    keywords: 'parametros filiais perfis configuracoes gerais',
  },
  {
    key: 'externalIntegrations',
    label: 'APIs externas',
    description: 'Conectores, chaves de API e registros de integração da empresa.',
    icon: ArrowLeftRight,
    group: 'Empresa selecionada',
    permissions: ['platform.integrations.manage'],
    companyScoped: true,
    keywords: 'integracao chave api conector webhook',
  },
  {
    key: 'privacidade',
    label: 'Privacidade e LGPD',
    description: 'Registros de tratamento, suboperadores e incidentes da empresa.',
    icon: ShieldCheck,
    group: 'Empresa selecionada',
    permissions: ['platform.companies.view'],
    companyScoped: true,
    keywords: 'lgpd dados pessoais incidentes',
  },
  {
    key: 'companyAudit',
    label: 'Auditoria da empresa',
    description: 'Entradas, alterações e permissões registradas na empresa selecionada.',
    icon: Activity,
    group: 'Empresa selecionada',
    permissions: ['platform.audit_logs.view'],
    companyScoped: true,
    keywords: 'log historico trilha alteracoes',
  },
  {
    key: 'databaseAdmin',
    label: 'Banco de dados',
    description: 'Tabelas, registros, importação e cópias dos dados da empresa selecionada.',
    icon: Database,
    group: 'Empresa selecionada',
    permissions: ['platform.database.read'],
    companyScoped: true,
    keywords: 'tabelas registros sql backup importar exportar',
  },
  {
    key: 'siteVisitors',
    label: 'Visitantes do site',
    description: 'Origem, localização e jornada de quem visita o site e a demonstração.',
    icon: MousePointerClick,
    group: 'Site e presença',
    permissions: ['platform.site_analytics.view'],
    keywords: 'analytics visitas demo acessos site',
  },
  {
    key: 'seoPresence',
    label: 'SEO e presença digital',
    description: 'Títulos, verificações, rastreadores e WhatsApp do site público.',
    icon: Globe2,
    group: 'Site e presença',
    permissions: ['platform.dashboard.view'],
    keywords: 'google search console sitemap robots whatsapp',
  },
  {
    key: 'security',
    label: 'Segurança e sessões',
    description: 'Sessões abertas, acessos negados e modo suporte somente leitura.',
    icon: KeyRound,
    group: 'Plataforma',
    permissions: ['platform.access_logs.view'],
    keywords: 'sessoes login acesso negado suporte revogar',
  },
  {
    key: 'team',
    label: 'Equipe interna',
    description: 'Quem administra a plataforma, com quais papéis e permissões.',
    icon: UserCog,
    group: 'Plataforma',
    permissions: ['platform.internal_users.manage'],
    keywords: 'administradores papeis convidar equipe interna',
  },
  {
    key: 'audit',
    label: 'Auditoria da plataforma',
    description: 'Tudo o que foi feito no Portal Admin, por quem e quando.',
    icon: ScrollText,
    group: 'Plataforma',
    permissions: ['platform.audit_logs.view'],
    keywords: 'log historico trilha',
  },
  {
    key: 'email',
    label: 'E-mail',
    description: 'Servidor SMTP e remetentes usados nas notificações.',
    icon: Mail,
    group: 'Plataforma',
    permissions: ['platform.integrations.manage'],
    keywords: 'smtp remetente notificacoes envio',
  },
  {
    key: 'portalAdmin',
    label: 'Central do Portal',
    description: 'Catálogo de módulos e páginas, menus, avisos, manutenção e parâmetros.',
    icon: Wrench,
    group: 'Plataforma',
    permissions: ['platform.modules.view'],
    keywords: 'manutencao avisos menus navegacao parametros snapshot',
  },
  {
    key: 'system',
    label: 'Sistema',
    description: 'Versão publicada, banco de dados, migrations e catálogo.',
    icon: ServerCog,
    group: 'Plataforma',
    permissions: ['platform.database.health', 'platform.environments.manage', 'platform.feature_flags.manage'],
    keywords: 'versao servidor migrations uptime memoria catalogo desenvolvimento tecnico',
  },
  {
    key: 'account',
    label: 'Minha conta',
    description: 'Seus dados, sua senha e os dispositivos conectados.',
    icon: UserCog,
    group: null,
    permissions: [],
    keywords: 'senha perfil sessoes dispositivos',
  },
];

const BY_KEY = new Map(SECTIONS.map((section) => [section.key, section]));

/** Endereços antigos continuam abrindo a seção equivalente. */
const ALIASES: Record<string, SectionKey> = {
  technical: 'system',
  governance: 'dashboard',
  settings: 'dashboard',
};

export const PLATFORM_WILDCARD = 'platform.*';

/** Mesma regra da API: curinga total, permissão exata ou curinga do prefixo. */
export function hasPlatformPermission(granted: readonly string[] | undefined, required: string) {
  if (!granted?.length) return false;
  const keys = new Set(granted);
  if (keys.has(PLATFORM_WILDCARD) || keys.has(required)) return true;
  const parts = required.split('.');
  while (parts.length > 1) {
    parts.pop();
    if (keys.has(`${parts.join('.')}.*`)) return true;
  }
  return false;
}

export function canAccessSection(section: SectionItem, permissions: readonly string[] | undefined) {
  return section.permissions.length === 0 || section.permissions.some((key) => hasPlatformPermission(permissions, key));
}

export function visibleSections(permissions: readonly string[] | undefined) {
  return SECTIONS.filter((section) => canAccessSection(section, permissions));
}

export function sectionByKey(key: SectionKey) {
  return BY_KEY.get(key)!;
}

export function resolveSectionKey(raw: string | null | undefined): SectionKey | null {
  if (!raw) return null;
  if (BY_KEY.has(raw as SectionKey)) return raw as SectionKey;
  return ALIASES[raw] ?? null;
}

/** Seção a abrir: a pedida (se permitida) ou a primeira disponível. */
export function initialSection(raw: string | null | undefined, permissions: readonly string[] | undefined): SectionKey {
  const requested = resolveSectionKey(raw);
  if (requested && canAccessSection(sectionByKey(requested), permissions)) return requested;
  return visibleSections(permissions).find((section) => section.group !== null)?.key ?? 'account';
}

export function sectionHref(key: SectionKey, params: Record<string, string | null | undefined> = {}) {
  const search = new URLSearchParams();
  if (key !== 'dashboard') search.set('section', key);
  for (const [name, value] of Object.entries(params)) if (value) search.set(name, value);
  const query = search.toString();
  return query ? `/platform-admin?${query}` : '/platform-admin';
}

/** Busca sem acento e sem caixa, para a paleta de comandos. */
export function normalizeSearch(value: string) {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

export function matchesSection(section: SectionItem, term: string) {
  const query = normalizeSearch(term);
  if (!query) return true;
  const haystack = normalizeSearch(`${section.label} ${section.description} ${section.group ?? ''} ${section.keywords ?? ''}`);
  return query.split(/\s+/).every((part) => haystack.includes(part));
}
