import { isProductRouteActive, isDemoRouteAllowed, PRODUCT_SCOPE } from '@g360/shared';
import {
  GraduationCap,
  AlertTriangle,
  Banknote,
  BarChart3,
  Brain,
  Briefcase,
  Calculator,
  CalendarDays,
  CarFront,
  CheckSquare,
  ClipboardCheck,
  Clock,
  Compass,
  DoorOpen,
  Download,
  FileBarChart,
  FileSpreadsheet,
  FileText,
  FileWarning,
  Fingerprint,
  FolderKanban,
  GanttChartSquare,
  Gauge,
  Goal,
  Globe2,
  Image as ImageIcon,
  KeyRound,
  Layers3,
  ListTodo,
  Megaphone,
  MessageSquare,
  Network,
  PackageCheck,
  Plus,
  QrCode,
  Radio,
  RadioTower,
  Scale,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Target,
  TrendingUp,
  Trophy,
  Truck,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  Waypoints,
  Workflow,
  type LucideIcon,
} from 'lucide-react';

export interface NavUser {
  role?: string;
  permissions?: string[];
  isDemo?: boolean;
}

export interface NavItem {
  href: string;
  label: string;
  description?: string;
  icon: LucideIcon;
  permissions?: string[];
  exact?: boolean;
}

export interface NavSection {
  heading: string;
  description: string;
  intent: 'view' | 'launch' | 'management' | 'reports';
  icon: LucideIcon;
  permissions?: string[];
  items: NavItem[];
  /** Seção de item único renderizada como link direto (sem accordion/sub-menu). */
  flat?: boolean;
}

export const SUPER_ADMIN_ONLY_PERMISSION = 'super-admin:only';

export const RECRUITMENT_ROUTE_PERMISSIONS = [
  'recruit:view',
  'recruit:requisition:create',
  'recruit:requisition:approve',
  'recruit:offer:approve',
  'recruit:prehire',
  'recruit:admit',
  'recruit:lgpd',
  'recruit:manage',
  'saude:occupational',
];

export const EMPLOYEE_SELF_SERVICE_PERMISSIONS = [
  'ponto:view',
  'ponto:clock',
  'folha:view',
  'pessoal:view',
  'pessoal:manage',
];

export const companyUsersNavItem: NavItem = {
  href: '/users',
  label: 'Usuários',
  description: 'Criação e manutenção dos usuários da própria empresa',
  icon: Users,
  permissions: ['users:view', 'users:profiles', 'users:manage'],
};

export const portalServiceSections: NavSection[] = [
  {
    heading: 'Atendimento',
    description: 'Central de atendimento e chamados de suporte',
    intent: 'view',
    icon: MessageSquare,
    flat: true,
    items: [
      { href: '/central-atendimento', label: 'Central de Atendimento', description: 'Abra chamados, tire dúvidas e solicite suporte', icon: MessageSquare, permissions: ['help:view'], exact: true },
    ],
  },
  {
    heading: 'Administração',
    description: 'Acesso centralizado às configurações da empresa',
    intent: 'management',
    icon: Briefcase,
    items: [
      { href: '/settings', label: 'Central Administrativa', description: 'Empresa, usuários, perfis, parâmetros e segurança', icon: Settings, permissions: ['settings:view', 'settings:manage', 'users:view', 'users:manage', 'integrations:view', 'company-data:view', 'audit:view'], exact: true },
    ],
  },
];

/** Seção "flat" com o nome e a descrição do próprio item (menu principal de link direto). */
function flatSection(item: NavItem): NavSection {
  return { heading: item.label, description: item.description ?? item.label, intent: 'view', icon: item.icon, flat: true, items: [item] };
}

export const navSections: NavSection[] = [
  {
    heading: 'Meu Dia',
    description: 'Central de trabalho e prioridades do usuário',
    intent: 'view',
    icon: ListTodo,
    flat: true,
    items: [
      { href: '/meu-dia', label: 'Meu Dia', description: 'Central de trabalho: tudo que exige sua atenção hoje', icon: ListTodo, permissions: ['myday:view'], exact: true },
    ],
  },
  {
    heading: 'Tarefas',
    description: 'Pendências operacionais, prazos e acompanhamento',
    intent: 'view',
    icon: ClipboardCheck,
    flat: true,
    items: [
      { href: '/tarefas', label: 'Tarefas', description: 'Tarefas e planos de ação do usuário', icon: ClipboardCheck, permissions: ['myday:view'], exact: true },
    ],
  },
  {
    heading: 'Totem',
    description: 'Terminal de reconhecimento facial para instalar em um totem físico',
    intent: 'view',
    icon: Fingerprint,
    flat: true,
    items: [
      { href: '/totem', label: 'Totem', description: 'Tela de reconhecimento facial do ponto', icon: Fingerprint, permissions: ['ponto:kiosk'], exact: true },
    ],
  },
  // Painel, estratégia, indicadores e ritos de gestão: cada página é um menu
  // principal (link direto), como Meu Dia e Tarefas.
  ...([
    { href: '/visualization', label: 'Painel Executivo', description: 'Visão 360 para decisão', icon: BarChart3, permissions: ['visualization:view', 'dashboard:view'] },
    { href: '/org', label: 'Árvore Organizacional', description: 'Áreas, setores, pilares e diretrizes', icon: Network, permissions: ['org:view', 'org:view_all'] },
    { href: '/strategy', label: 'Mapa Estratégico', description: 'Perspectivas, objetivos e impactos', icon: Compass, permissions: ['strategy:view'] },
    { href: '/okrs', label: 'OKRs', description: 'Ciclos e resultados-chave', icon: Goal, permissions: ['okrs:view'] },
    { href: '/indicators', label: 'Indicadores', description: 'Farol, ranking e histórico', icon: Target, permissions: ['indicators:view'], exact: true },
    { href: '/deviations', label: 'Desvios', description: 'Indicadores fora da meta, causas e tratativas', icon: AlertTriangle, permissions: ['deviations:view'] },
    { href: '/actions', label: 'Plano de Ação', description: 'Ações, execução, evidências e eficácia', icon: CheckSquare, permissions: ['actions:view'] },
    { href: '/projects/cronograma', label: 'Projetos', description: 'Portfólio, Gantt, curva S, tarefas e marcos', icon: FolderKanban, permissions: ['projects:view'] },
    { href: '/processes', label: 'Processos', description: 'SIPOC, BPMN, responsabilidades RACI e integrações', icon: Workflow, permissions: ['processes:view'] },
    { href: '/documents', label: 'Documentos', description: 'Procedimentos, POPs, normas, revisões e leitura obrigatória', icon: FileText, permissions: ['doc:view'] },
    { href: '/monthly-results', label: 'Reunião Mensal', description: 'Fechamento de resultados, pauta, ata e acompanhamento semanal', icon: CalendarDays, permissions: ['monthly:view'] },
    { href: '/meetings', label: 'Reuniões', description: 'Agenda, atas e decisões', icon: CalendarDays, permissions: ['meetings:view'] },
    { href: '/projects', label: 'Ata da Reunião', description: 'Ações da reunião mensal por área, setor e responsável', icon: GanttChartSquare, permissions: ['projects:view', 'actions:view'], exact: true },
    { href: '/reports', label: 'Relatórios', description: 'Exportações e consolidados de indicadores, planos e desvios', icon: FileBarChart, permissions: ['reports:view', 'reports:export'] },
    { href: '/central-impactos', label: 'Central de Impactos', description: 'Pendências geradas por mudanças em registros ligados', icon: Waypoints, permissions: ['vision360:view'] },
  ] satisfies NavItem[]).map(flatSection),
  {
    heading: 'Qualidade e Compliance',
    description: 'Sistema de gestão da qualidade: documentos, processos, auditorias, não conformidades e riscos',
    intent: 'management',
    icon: ShieldCheck,
    items: [
      // Ordenado pelo ciclo do SGQ: mapear -> verificar -> tratar -> gerir risco.
      // Documentos agora é item direto do menu principal.
      { href: '/forms', label: 'Formulários e Checklists', description: 'Modelos, listas de verificação, inspeções e preenchimentos', icon: FileSpreadsheet, permissions: ['forms:view'] },
      { href: '/audits', label: 'Auditorias', description: 'Auditorias, constatações e geração de NCs', icon: ClipboardCheck, permissions: ['audits:view'] },
      { href: '/nonconformities', label: 'Não Conformidades', description: 'NCs, causa raiz, ação corretiva e eficácia', icon: FileWarning, permissions: ['nc:view'] },
      { href: '/risks', label: 'Riscos', description: 'Matriz de risco, score inerente/residual e mitigações', icon: AlertTriangle, permissions: ['risks:view'] },
    ],
  },
  {
    heading: 'Segurança dos Alimentos',
    description: 'FSMS, APPCC, monitoramento, cadeia e inteligência',
    intent: 'management',
    icon: ShieldCheck,
    permissions: ['fsms:view'],
    items: [
      { href: '/seguranca-alimentos?tab=flow', label: 'Fluxograma', description: 'Fluxograma de processos e etapas', icon: Workflow, permissions: ['fsms:view'] },
      { href: '/seguranca-alimentos?tab=overview', label: 'Visão Geral', description: 'Painel do programa de segurança dos alimentos', icon: Gauge, permissions: ['fsms:view'] },
      { href: '/seguranca-alimentos?tab=processes', label: 'Processos', description: 'Processos, linhas e etapas', icon: Network, permissions: ['fsms:view'] },
      { href: '/seguranca-alimentos?tab=hazards', label: 'Perigos / APPCC', description: 'Perigos, PCC, PPRO e controles', icon: AlertTriangle, permissions: ['fsms:view'] },
      { href: '/seguranca-alimentos?tab=monitoring', label: 'Monitoramento', description: 'Planos e registros de monitoramento', icon: Gauge, permissions: ['fsms:view'] },
      { href: '/seguranca-alimentos?tab=compliance', label: 'Compliance', description: 'Normas, auditorias e requisitos', icon: ClipboardCheck, permissions: ['fsms:view'] },
      { href: '/seguranca-alimentos?tab=chain', label: 'Cadeia e Recall', description: 'Fornecedores, lotes, rastreabilidade e recall', icon: Truck, permissions: ['fsms:view'] },
      { href: '/seguranca-alimentos?tab=intelligence', label: 'Inteligência', description: 'Sinais, recomendações e análise assistida', icon: Brain, permissions: ['fsms:view'] },
      { href: '/seguranca-alimentos?tab=matrix', label: 'Matriz Geral', description: 'Matriz consolidada de processos e perigos', icon: Layers3, permissions: ['fsms:view'] },
    ],
  },
  {
    heading: 'Segurança Patrimonial',
    description: 'Portarias, acessos, rondas, ocorrências, materiais e chaves',
    intent: 'management',
    icon: ShieldCheck,
    permissions: ['asset-security:view'],
    items: [
      { href: '/seguranca-patrimonial?tab=operation', label: 'Operação', description: 'Entradas, saídas e pendências de portaria', icon: DoorOpen, permissions: ['asset-security:view'] },
      { href: '/seguranca-patrimonial?tab=people', label: 'Pessoas e Veículos', description: 'Pessoas, veículos e empresas prestadoras', icon: CarFront, permissions: ['asset-security:view'] },
      { href: '/seguranca-patrimonial?tab=authorizations', label: 'Autorizações', description: 'Autorizações, convites e QR Codes', icon: QrCode, permissions: ['asset-security:view'] },
      { href: '/seguranca-patrimonial?tab=rounds', label: 'Rondas e Ocorrências', description: 'Rondas, ocorrências e livro eletrônico', icon: RadioTower, permissions: ['asset-security:view'] },
      { href: '/seguranca-patrimonial?tab=assets', label: 'Materiais e Chaves', description: 'Chaves, materiais, cargas e correspondências', icon: KeyRound, permissions: ['asset-security:view'] },
      { href: '/seguranca-patrimonial?tab=settings', label: 'Configurações', description: 'Portarias, postos, documentos, bloqueios e auditoria', icon: PackageCheck, permissions: ['asset-security:view'] },
    ],
  },
  {
    heading: 'Cargos e Salários',
    description: 'Estrutura, catálogo, tabelas salariais e movimentações',
    intent: 'management',
    icon: Briefcase,
    permissions: ['compensation:view', 'org:positions:view'],
    items: [
      { href: '/cargos-salarios', label: 'Visão Geral', description: 'Painel de cargos e salários', icon: Gauge, permissions: ['compensation:view', 'org:positions:view'], exact: true },
      { href: '/cargos-salarios/estrutura-quadro', label: 'Estrutura e Quadro', description: 'Estrutura e quadro de pessoal', icon: Network, permissions: ['compensation:view', 'org:positions:view'] },
      { href: '/cargos-salarios/catalogo', label: 'Catálogo de Cargos', description: 'Catálogo e famílias de cargos', icon: Briefcase, permissions: ['compensation:view', 'org:positions:view'] },
      { href: '/cargos-salarios/descricoes', label: 'Descrições', description: 'Descrições de cargo e responsabilidades', icon: FileText, permissions: ['compensation:view', 'org:positions:view'] },
      { href: '/cargos-salarios/tabelas-salariais', label: 'Tabelas Salariais', description: 'Tabelas, faixas e referências salariais', icon: Banknote, permissions: ['compensation:view', 'org:positions:view'] },
      { href: '/cargos-salarios/enquadramento', label: 'Enquadramento', description: 'Enquadramento salarial e compa-ratio', icon: Target, permissions: ['compensation:view', 'org:positions:view'] },
      { href: '/cargos-salarios/equidade', label: 'Equidade Salarial', description: 'Gap de gênero e transparência salarial (Lei 14.611)', icon: Scale, permissions: ['compensation:view', 'org:positions:view'] },
      { href: '/cargos-salarios/movimentacoes', label: 'Movimentações', description: 'Movimentações e histórico salarial', icon: TrendingUp, permissions: ['compensation:view', 'org:positions:view'] },
      { href: '/cargos-salarios/ciclos', label: 'Ciclos de Mérito', description: 'Ciclos de mérito e revisão', icon: CalendarDays, permissions: ['compensation:view', 'org:positions:view'] },
      { href: '/cargos-salarios/orcamento', label: 'Orçamento de Pessoal', description: 'Orçamento e simulações de folha', icon: Calculator, permissions: ['compensation:view', 'org:positions:view'] },
      { href: '/cargos-salarios/pesquisas', label: 'Pesquisas Salariais', description: 'Pesquisas e benchmark salarial', icon: FileSpreadsheet, permissions: ['compensation:view', 'org:positions:view'] },
      { href: '/cargos-salarios/simulacoes', label: 'Simulações', description: 'Cenários e simulações salariais', icon: SlidersHorizontal, permissions: ['compensation:view', 'org:positions:view'] },
      { href: '/cargos-salarios/aprovacoes', label: 'Aprovações', description: 'Aprovações de cargos e movimentações', icon: ClipboardCheck, permissions: ['compensation:view', 'org:positions:view'] },
      { href: '/cargos-salarios/configuracoes', label: 'Configurações', description: 'Parâmetros do módulo', icon: Settings, permissions: ['compensation:view', 'org:positions:view'] },
      { href: '/cargos-salarios/relatorios', label: 'Relatórios', description: 'Relatórios e auditoria de cargos e salários', icon: FileBarChart, permissions: ['compensation:reports:view', 'compensation:view'] },
    ],
  },
  {
    heading: 'Recrutamento e Seleção',
    description: 'Contratação de ponta a ponta: requisições, vagas, candidatos, propostas e admissão',
    intent: 'management',
    icon: UserPlus,
    permissions: RECRUITMENT_ROUTE_PERMISSIONS,
    items: [
      { href: '/recrutamento', label: 'Requisições e Aprovações', description: 'Solicitação, alçadas e liberação de vagas', icon: ClipboardCheck, permissions: ['recruit:view', 'recruit:requisition:create', 'recruit:requisition:approve', 'recruit:manage'], exact: true },
      { href: '/recrutamento/vagas', label: 'Vagas e Candidatos', description: 'Divulgação, pipeline, avaliação, proposta e pré-admissão', icon: Briefcase, permissions: ['recruit:view', 'recruit:offer:approve', 'recruit:prehire', 'recruit:admit', 'recruit:manage', 'saude:occupational'] },
      { href: '/recrutamento/carreiras', label: 'Página de Carreiras', description: 'Banner, logo, cores e marca empregadora', icon: Globe2, permissions: ['recruit:view', 'recruit:manage'] },
      { href: '/recrutamento/lgpd', label: 'Privacidade e LGPD', description: 'Solicitações de titulares e proteção dos dados de candidatos', icon: ShieldCheck, permissions: ['recruit:lgpd', 'recruit:manage'] },
    ],
  },
  {
    heading: 'Serviço Pessoal',
    description: 'Departamento pessoal: colaboradores, ponto, escalas e fechamento',
    intent: 'management',
    icon: Clock,
    permissions: ['ponto:view', 'ponto:manage', 'pessoal:view', 'pessoal:manage', 'folha:view'],
    items: [
      { href: '/servico-pessoal/colaboradores', label: 'Colaboradores', description: 'Cadastro, prontuário 360°, dependentes e dossiê digital', icon: UserCheck, permissions: ['pessoal:view', 'pessoal:manage'] },
      { href: '/servico-pessoal/ponto', label: 'Controle de Ponto', description: 'Conferência da equipe, espelho de todos, ajustes, escalas e fechamento', icon: Clock, permissions: ['ponto:team', 'ponto:manage'] },
      { href: '/servico-pessoal/biometrias', label: 'Cadastros Faciais', description: 'Biometria por matrícula para reconhecimento nos totens', icon: Fingerprint, permissions: ['ponto:manage'] },
      { href: '/servico-pessoal/ferias', label: 'Férias e Afastamentos', description: 'Gestão do DP: saldos, aprovação de solicitações e atestados/afastamentos (o colaborador solicita em Minha Vida Funcional)', icon: CalendarDays, permissions: ['pessoal:view', 'pessoal:manage'] },
      { href: '/servico-pessoal/admissoes', label: 'Admissão e Desligamento', description: 'Checklists de admissão/desligamento e saúde ocupacional (ASO)', icon: ClipboardCheck, permissions: ['pessoal:view', 'pessoal:manage'] },
      { href: '/servico-pessoal/folha', label: 'Folha de Pagamento', description: 'Cálculo de folha, holerites, competências e adiantamento', icon: Banknote, permissions: ['folha:view'] },
      // Treinamentos e Comunicação Interna são ABAS desta página, não itens de
      // menu: repetir os atalhos aqui duplicava o que já está um clique adiante.
      { href: '/servico-pessoal/meu-holerite', label: 'Minha Vida Funcional', description: 'Seu ponto, férias, vagas internas, treinamentos, comunicação interna, holerites e informe de rendimentos', icon: Wallet, permissions: EMPLOYEE_SELF_SERVICE_PERMISSIONS },
      { href: '/servico-pessoal/relatorios', label: 'Relatórios', description: 'Turnover, absenteísmo, horas extras e exportação para a folha', icon: FileBarChart, permissions: ['pessoal:view', 'pessoal:manage'] },
      { href: '/servico-pessoal/configuracoes', label: 'Configurações', description: 'Numeração da matrícula e modelo do crachá de identificação', icon: Settings, permissions: ['pessoal:settings', 'pessoal:manage'] },
    ],
  },
  {
    heading: 'Treinamento e Desenvolvimento',
    description: 'Matriz de treinamento, turmas, pendências e certificados',
    intent: 'management',
    icon: GraduationCap,
    permissions: ['training:view', 'training:manage'],
    items: [
      { href: '/treinamento', label: 'Visão Geral', description: 'Conformidade, pendências, vencimentos e turmas', icon: GraduationCap, permissions: ['training:view'], exact: true },
      { href: '/treinamento/matriz', label: 'Matriz de Treinamento', description: 'O que cada colaborador precisa realizar e por quê', icon: ClipboardCheck, permissions: ['training:view'] },
      { href: '/treinamento/pendencias', label: 'Pendências e Vencimentos', description: 'Pendentes, vencidos e próximos do vencimento', icon: AlertTriangle, permissions: ['training:view'] },
      { href: '/treinamento/turmas', label: 'Turmas e Agenda', description: 'Programação, presença e conclusão', icon: CalendarDays, permissions: ['training:view'] },
      { href: '/treinamento/treinamentos', label: 'Treinamentos', description: 'Catálogo e exigências por cargo, área ou colaborador', icon: FileText, permissions: ['training:view'] },
      { href: '/treinamento/desenvolvimento', label: 'Eficácia e PDI', description: 'Avaliação de eficácia e planos de desenvolvimento', icon: Target, permissions: ['training:view'] },
      { href: '/treinamento/relatorios', label: 'Relatórios', description: 'Consultas e exportação para Excel', icon: FileBarChart, permissions: ['training:view'] },
    ],
  },
  {
    heading: 'Suprimentos',
    description: 'Compras, estoque, recebimentos e almoxarifados',
    intent: 'management',
    icon: Truck,
    permissions: ['compras:view', 'compras:request', 'compras:buy', 'compras:approve', 'compras:manage', 'estoque:view', 'estoque:withdraw', 'estoque:operate', 'estoque:approve', 'estoque:transfer', 'estoque:adjust', 'estoque:manage'],
    items: [
      { href: '/suprimentos?tab=dashboard', label: 'Painel', description: 'Visão operacional de compras e estoque', icon: Gauge, permissions: ['compras:view', 'compras:approve', 'compras:manage', 'estoque:view', 'estoque:manage'] },
      { href: '/suprimentos?tab=requisitions', label: 'Requisições', description: 'Minhas solicitações e fila do comprador', icon: ClipboardCheck, permissions: ['compras:view', 'compras:request', 'compras:buy'] },
      { href: '/suprimentos?tab=orders', label: 'Pedidos', description: 'Alçadas, envio e acompanhamento de entregas', icon: Truck, permissions: ['compras:view', 'compras:buy', 'compras:approve', 'compras:manage'] },
      { href: '/suprimentos?tab=stock', label: 'Estoque', description: 'Posição, custo médio e kardex', icon: PackageCheck, permissions: ['estoque:view', 'estoque:transfer', 'estoque:adjust', 'estoque:manage'] },
      { href: '/suprimentos?tab=warehouse', label: 'Almoxarifado', description: 'Retiradas, atendimento e baixa', icon: Download, permissions: ['estoque:view', 'estoque:withdraw', 'estoque:operate'] },
      { href: '/suprimentos?tab=registrations', label: 'Cadastros', description: 'Itens, fornecedores, almoxarifados e alçadas', icon: Settings, permissions: ['compras:manage', 'estoque:manage'] },
    ],
  },
  {
    // Central de publicações internas. O chat continua ativo em /comunicacao/chat,
    // acessível pelo botão de mensagens do cabeçalho — fora deste menu, que trata
    // apenas do fluxo de publicações.
    heading: 'Comunicação',
    description: 'Publicações institucionais enviadas aos colaboradores',
    intent: 'management',
    icon: Megaphone,
    permissions: ['communication:view'],
    items: [
      { href: '/comunicacao', label: 'Visão Geral', description: 'Indicadores, publicações recentes e programadas', icon: Megaphone, permissions: ['communication:view'], exact: true },
      { href: '/comunicacao/publicacoes', label: 'Publicações', description: 'Gerenciar todas as publicações da empresa', icon: FileText, permissions: ['communication:view'] },
      { href: '/comunicacao/publicacoes/nova', label: 'Criar Publicação', description: 'Conteúdo, aparência, público e divulgação', icon: Plus, permissions: ['communication:create', 'communication:manage'] },
      { href: '/comunicacao/midias', label: 'Biblioteca de Mídias', description: 'Imagens, banners e documentos reutilizáveis', icon: ImageIcon, permissions: ['communication:view'] },
      { href: '/comunicacao/configuracoes', label: 'Configurações', description: 'Categorias e fluxo de aprovação', icon: Settings, permissions: ['communication:manage', 'communication:categories'] },
    ],
  },
  {
    heading: 'Gestão de Prêmio',
    description: 'Remuneração variável: anexos, competências, apuração, folha e espelho',
    intent: 'management',
    icon: Trophy,
    permissions: ['prize:view'],
    items: [
      { href: '/gestao-premio', label: 'Visão Geral', description: 'Painel executivo da competência selecionada', icon: Gauge, permissions: ['prize:view'], exact: true },
      { href: '/gestao-premio/programas', label: 'Programas de Prêmio', description: 'Programas de remuneração variável e suas regras gerais', icon: Trophy, permissions: ['prize:view'] },
      { href: '/gestao-premio/competencias', label: 'Competências', description: 'Ciclo mensal: abertura, validação e fechamento', icon: CalendarDays, permissions: ['prize:view'] },
      { href: '/gestao-premio/anexos', label: 'Anexos e Regras', description: 'Governança, versões, indicadores, pesos e faixas dos anexos', icon: FileText, permissions: ['prize:view'] },
      { href: '/gestao-premio/realizado', label: 'Realizado', description: 'Sincronização dos lançamentos, conferência e Previsto x Realizado', icon: TrendingUp, permissions: ['prize:view'] },
      { href: '/gestao-premio/colaboradores', label: 'Colaboradores Elegíveis', description: 'Base elegível por competência, retrato e conciliação', icon: UserCheck, permissions: ['prize:view'] },
      { href: '/gestao-premio/apuracao', label: 'Apuração Mensal', description: 'Motor de cálculo, memória de cálculo e conferência', icon: Calculator, permissions: ['prize:view'] },
      { href: '/gestao-premio/ajustes', label: 'Ajustes e Exceções', description: 'Ajustes manuais, exceções, transitoriedade e moderadores', icon: SlidersHorizontal, permissions: ['prize:view'] },
      { href: '/gestao-premio/espelhos', label: 'Espelhos do Prêmio', description: 'Demonstrativo individual, publicação e ciência', icon: FileText, permissions: ['prize:view'] },
      { href: '/gestao-premio/relatorios', label: 'Relatório e Auditoria', description: 'Apuração, pendências, trilha de auditoria e resumo executivo', icon: FileBarChart, permissions: ['prize:reports:view', 'prize:view'] },
      { href: '/gestao-premio/folha', label: 'Integração com a Folha', description: 'Lote de pagamento, exportação e retorno da folha', icon: Banknote, permissions: ['prize:view'] },
    ],
  },
];

export const mobileNavItems: NavItem[] = [
  { href: '/meu-dia', label: 'Meu Dia', icon: ListTodo, permissions: ['myday:view'], exact: true },
  { href: '/tarefas', label: 'Tarefas', icon: ClipboardCheck, permissions: ['myday:view'], exact: true },
  { href: '/indicators', label: 'Indicadores', icon: Target, permissions: ['indicators:view'], exact: true },
  { href: '/visualization', label: 'Painel', icon: BarChart3, permissions: ['visualization:view', 'dashboard:view'] },
  companyUsersNavItem,
];

// Mapeamento centralizado URL -> permissoes necessarias.
// Usado pelo RouteGuard para bloquear acesso direto via URL.
export const ROUTE_PERMISSIONS: Array<{ prefix: string; permissions: string[]; exact?: boolean }> = [
  { prefix: '/meu-dia', permissions: ['myday:view'] },
  { prefix: '/tarefas', permissions: ['myday:view'] },
  { prefix: '/dashboard', permissions: ['myday:view'] },
  { prefix: '/central-automacoes', permissions: ['automations:view'] },
  { prefix: '/central-impactos', permissions: ['vision360:view'] },
  { prefix: '/privacidade', permissions: [SUPER_ADMIN_ONLY_PERMISSION] },
  { prefix: '/visualization', permissions: ['visualization:view', 'dashboard:view'] },
  { prefix: '/insights', permissions: ['insights:view'] },
  { prefix: '/indicators/new', permissions: ['indicators:create'] },
  { prefix: '/indicators', permissions: ['indicators:view'] },
  { prefix: '/strategy', permissions: ['strategy:view'] },
  { prefix: '/org', permissions: ['org:view', 'org:view_all'] },
  { prefix: '/cargos-salarios', permissions: ['compensation:view', 'org:positions:view'] },
  { prefix: '/servico-pessoal/folha', permissions: ['folha:view'] },
  { prefix: '/servico-pessoal/ferias', permissions: ['pessoal:view', 'pessoal:manage'] },
  { prefix: '/servico-pessoal/colaboradores', permissions: ['pessoal:view', 'pessoal:manage'] },
  { prefix: '/servico-pessoal/configuracoes', permissions: ['pessoal:settings', 'pessoal:manage'] },
  // O módulo usa família própria de permissões. O prefixo legado continua
  // protegido durante a transição e é redirecionado pelo middleware.
  { prefix: '/recrutamento', permissions: RECRUITMENT_ROUTE_PERMISSIONS },
  { prefix: '/servico-pessoal/recrutamento', permissions: RECRUITMENT_ROUTE_PERMISSIONS },
  // Portal do próprio colaborador (holerites/informe): exige ao menos uma
  // permissão de autoatendimento. Assim um perfil de módulo único não recebe
  // Serviço Pessoal implicitamente.
  { prefix: '/servico-pessoal/meu-holerite', permissions: EMPLOYEE_SELF_SERVICE_PERMISSIONS },
  // Batida facial pelo portal exige a permissão de bater ponto: quem marca no
  // totem não deve nem abrir a tela (o backend também recusa a batida).
  { prefix: '/servico-pessoal/ponto-facial', permissions: ['ponto:clock'] },
  { prefix: '/servico-pessoal', permissions: ['ponto:view', 'ponto:manage', 'pessoal:view', 'folha:view'] },
  { prefix: '/suprimentos', permissions: ['compras:view', 'compras:request', 'compras:buy', 'compras:approve', 'compras:manage', 'estoque:view', 'estoque:withdraw', 'estoque:operate', 'estoque:approve', 'estoque:transfer', 'estoque:adjust', 'estoque:manage'] },
  { prefix: '/organograma', permissions: ['compensation:view', 'org:positions:view', 'org:view'] },
  { prefix: '/aprovacoes-cargo', permissions: ['org:positions:approve', 'eficacia:view', 'actions:effectiveness', 'actions:delete', 'actions:approve', 'actions:manage'] },
  { prefix: '/projects', permissions: ['projects:view'] },
  { prefix: '/deviations', permissions: ['deviations:view'] },
  { prefix: '/imports', permissions: ['imports:view', 'imports:create'] },
  { prefix: '/scan', permissions: ['forms:view', 'asset-security:view'] },
  { prefix: '/eficacia', permissions: ['eficacia:view', 'actions:effectiveness'] },
  { prefix: '/periods', permissions: ['settings:manage'] },
  { prefix: '/actions', permissions: ['actions:view'] },
  { prefix: '/risks', permissions: ['risks:view'] },
  { prefix: '/nonconformities', permissions: ['nc:view'] },
  { prefix: '/documents', permissions: ['doc:view'] },
  { prefix: '/audits', permissions: ['audits:view'] },
  { prefix: '/processes', permissions: ['processes:view'] },
  { prefix: '/seguranca-alimentos', permissions: ['fsms:view'] },
  { prefix: '/seguranca-patrimonial', permissions: ['asset-security:view'] },
  { prefix: '/forms', permissions: ['forms:view'] },
  { prefix: '/monthly-results', permissions: ['monthly:view'] },
  { prefix: '/meetings', permissions: ['meetings:view'] },
  { prefix: '/okrs', permissions: ['okrs:view'] },
  { prefix: '/gestao-premio/integracoes', permissions: [SUPER_ADMIN_ONLY_PERMISSION] },
  { prefix: '/gestao-premio', permissions: ['prize:view'] },
  { prefix: '/plataforma', permissions: ['platform:admin'] },
  { prefix: '/selecionar-empresa', permissions: ['platform:admin'] },
  { prefix: '/reports', permissions: ['reports:view', 'reports:export'] },
  { prefix: '/audit', permissions: ['users:view', 'users:manage'] },
  { prefix: '/comunicacao', permissions: ['communication:view'] },
  { prefix: '/treinamento', permissions: ['training:view', 'training:manage'] },
  { prefix: '/pessoas', permissions: ['directory:view'] },
  { prefix: '/perfil', permissions: [] },
  { prefix: '/integracoes', permissions: [SUPER_ADMIN_ONLY_PERMISSION] },
  { prefix: '/ajuda', permissions: ['help:view'] },
  { prefix: '/central-atendimento', permissions: ['help:view'] },
  { prefix: '/users', permissions: ['users:view', 'users:manage'] },
  { prefix: '/settings/database', permissions: [SUPER_ADMIN_ONLY_PERMISSION] },
  { prefix: '/settings/portal', permissions: [SUPER_ADMIN_ONLY_PERMISSION] },
  { prefix: '/settings/empresas', permissions: ['users:view', 'users:manage'] },
  { prefix: '/settings/visibilidade', permissions: ['users:permissions', 'users:manage'] },
  { prefix: '/settings/dados', permissions: ['company-data:view', 'company-data:export'] },
  { prefix: '/settings/integracoes', permissions: ['integrations:view', 'integrations:manage'] },
  { prefix: '/settings/identidade-visual', permissions: ['settings:view', 'settings:manage'] },
  { prefix: '/settings', permissions: ['settings:view', 'settings:manage', 'users:view', 'users:profiles', 'users:manage', 'audit:view', 'integrations:view', 'company-data:view'] },
];

export function findRoutePermissions(pathname: string): string[] | null {
  if (pathname === '/projects') return ['projects:view', 'actions:view'];
  if (pathname.startsWith('/perfil/')) return ['directory:view'];
  const ordered = [...ROUTE_PERMISSIONS].sort((a, b) => b.prefix.length - a.prefix.length);
  for (const route of ordered) {
    if (pathname === route.prefix || pathname.startsWith(`${route.prefix}/`)) {
      return route.permissions;
    }
  }
  return null;
}

export const allNavSections: NavSection[] = [...navSections, ...portalServiceSections];

function visibleSections(sections: NavSection[], user: NavUser | null | undefined) {
  return sections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => isProductRouteActive(item.href) && (!user?.isDemo || isDemoRouteAllowed(item.href)) && canAccess(user, item.permissions)),
    }))
    .filter((section) => section.items.length > 0);
}

export function visibleNavSections(user: NavUser | null | undefined) {
  return visibleSections(navSections.filter(section => PRODUCT_SCOPE.activeSections.includes(section.heading)), user);
}

export function visiblePortalServiceSections(user: NavUser | null | undefined) {
  return visibleSections(portalServiceSections, user);
}

export function visibleAllNavSections(user: NavUser | null | undefined) {
  return [...visibleNavSections(user), ...visiblePortalServiceSections(user)];
}

export function visibleMobileItems(user: NavUser | null | undefined) {
  return mobileNavItems.filter((item) => isProductRouteActive(item.href) && (!user?.isDemo || isDemoRouteAllowed(item.href)) && canAccess(user, item.permissions));
}

export function defaultLandingFor(user: NavUser | null | undefined, preferred?: string | null) {
  const normalizedPreferred = preferred === '/dashboard' ? '/meu-dia' : preferred;
  if (
    normalizedPreferred &&
    normalizedPreferred.startsWith('/') &&
    canAccessRoute(user, normalizedPreferred)
  ) {
    return normalizedPreferred;
  }

  const firstVisible = visibleAllNavSections(user)
    .flatMap((section) => section.items)
    .find((item) => item.href !== '/totem');
  return firstVisible?.href ?? '/perfil';
}

export function canAccessRoute(user: NavUser | null | undefined, pathname: string) {
  if (!isProductRouteActive(pathname) || (user?.isDemo && !isDemoRouteAllowed(pathname))) return false;
  const required = findRoutePermissions(pathname.split('?')[0]);
  return required === null || canAccess(user, required);
}

export function canAccess(user: NavUser | null | undefined, permissions?: string[]) {
  if (!permissions || permissions.length === 0) return true;
  if (!user) return false;
  if (user.role === 'SUPER_ADMIN') return true;
  if (permissions.includes(SUPER_ADMIN_ONLY_PERMISSION)) return false;
  const granted = new Set(user.permissions ?? []);
  return permissions.some((permission) => granted.has(permission) || granted.has(`${permission.split(':')[0]}:manage`));
}

export function isActivePath(pathname: string, href: string, exact = false, currentSearch = '') {
  const [cleanHref, expectedSearch] = href.split('?');
  if (cleanHref === '/projects/cronograma' && pathname.startsWith('/projects/')) return true;
  if (expectedSearch) {
    if (pathname !== cleanHref) return false;
    const expected = new URLSearchParams(expectedSearch);
    const current = new URLSearchParams(currentSearch);
    for (const [key, value] of expected.entries()) {
      if (current.get(key) !== value) return false;
    }
    return true;
  }
  if (href === '/' || exact) return pathname === cleanHref;
  return pathname === cleanHref || pathname.startsWith(`${cleanHref}/`);
}
