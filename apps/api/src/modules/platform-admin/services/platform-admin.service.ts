import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CompanyStatus, Prisma } from '@prisma/client';
import { isProductModuleActive } from '@g360/shared';
import { PrismaService } from '../../../prisma/prisma.service';
import { PlatformAdminAuditService } from './platform-admin-audit.service';
import { PlatformAdminIdentity } from '../platform-admin.types';
import { PLATFORM_MODULES, PLATFORM_PLANS } from '../platform-admin.catalog';
import { isModuleEffectivelyActive } from '../platform-admin.access';
import { activeBusinessModules, alwaysOnModuleCodes, businessModuleMembers, expandPlanModules, nonBlockableModuleCodes } from '../../portal-admin/business-modules';
import { prepareTenantFields } from '../../../common/tenant-fields';
import { resolveSmtpConfig, buildTransport, smtpFrom } from '../../../common/smtp';
import { revokeActiveSessions } from '../../auth/revoke-sessions';


const BLOCKED_MODULE_STATUSES = ['BLOQUEADO', 'SUSPENSO', 'BLOCKED', 'SUSPENDED'];
const CLOSED_TICKET_STATUSES = ['Resolvido', 'Encerrado', 'Cancelado'];
const DAY_MS = 24 * 60 * 60 * 1000;
const SAO_PAULO_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });

/** AAAA-MM-DD no horário de Brasília (sem horário de verão desde 2019: UTC-3). */
function saoPauloDay(date: Date) {
  return SAO_PAULO_DAY.format(date);
}

function saoPauloDayStart(now: Date, offsetDays = 0) {
  return new Date(new Date(`${saoPauloDay(now)}T00:00:00-03:00`).getTime() + offsetDays * DAY_MS);
}

function saoPauloMonthStart(now: Date) {
  return new Date(`${saoPauloDay(now).slice(0, 7)}-01T00:00:00-03:00`);
}
// Ativos por padrão em qualquer plano: Meu Dia, Tarefas, Atendimento e
// Administração + módulos de sistema. "Padrão" ≠ "obrigatório": só a
// infraestrutura do portal é inbloqueável (senão o cliente fica sem login/
// configuração e sem como ser reconfigurado).
const COMPANY_CORE_MODULES = new Set<string>(alwaysOnModuleCodes());
const NON_BLOCKABLE_MODULES = new Set<string>(nonBlockableModuleCodes());
const SEO_GROUP = 'SEO_PRESENCE';
const SEO_DEFAULTS: Record<string, string> = {
  defaultTitle: 'Gestão 360 | Plataforma de gestão corporativa integrada',
  defaultDescription: 'Plataforma SaaS B2B para indicadores, estratégia, planos de ação, documentos, auditorias, riscos e melhoria contínua.',
  productName: 'Gestão 360',
  primaryDomain: 'https://gestao360.org',
  defaultSocialImage: '/brand/social-preview.svg',
  googleVerification: '',
  bingVerification: '',
  gaMeasurementId: '',
  gtmId: '',
  indexNowEnabled: 'false',
  indexNowKey: '',
  whatsappNumber: '5564981009108',
  whatsappMessage: 'Ola, tenho interesse em conhecer melhor o Gestão 360.',
  floatingWhatsappEnabled: 'true',
  oaiSearchBotPolicy: 'allow_public',
  gptBotPolicy: 'disallow_training_by_default',
};

interface CompanyInput {
  name?: string;
  tradeName?: string | null;
  cnpj?: string | null;
  email?: string | null;
  phone?: string | null;
  addressLine?: string | null;
  city?: string | null;
  state?: string | null;
  segment?: string | null;
  maxUsers?: number | null;
  notes?: string | null;
  status?: string | null;
  areaAccessEnabled?: boolean | null;
  slug?: string | null;
  customDomain?: string | null;
  lifecycleStatus?: string;
  planCode?: string | null;
  internalCode?: string | null;
  commercialOwner?: string | null;
  implementationOwner?: string | null;
  primaryContactName?: string | null;
  primaryContactEmail?: string | null;
  contractEndsAt?: string | null;
  storageLimitMb?: number | null;
  maxBranches?: number | null;
  maxDocuments?: number | null;
  maxForms?: number | null;
  maxIndicators?: number | null;
  maxIntegrations?: number | null;
}

interface ModuleUpdateInput {
  status: string;
  reason?: string | null;
  note?: string | null;
  readOnly?: boolean;
  activationScheduledAt?: string | null;
  expirationScheduledAt?: string | null;
  trialEndsAt?: string | null;
}

@Injectable()
export class PlatformAdminService {
  /**
   * O catálogo de módulos, os planos padrão e os ambientes vêm do código: basta
   * reconciliá-los uma vez por processo (ou no "Sincronizar catálogo"). Antes,
   * cada leitura da matriz regravava o catálogo inteiro (centenas de upserts).
   */
  private moduleCatalogReady: Promise<void> | null = null;
  private plansReady: Promise<void> | null = null;
  private environmentsReady: Promise<void> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAdminAuditService,
  ) {}

  async syncFoundation(user: PlatformAdminIdentity) {
    this.moduleCatalogReady = null;
    this.plansReady = null;
    this.environmentsReady = null;
    await this.syncCatalogData();
    await this.audit.record({ user, action: 'SYNC_FOUNDATION', targetType: 'PlatformFoundation' });
    return { ok: true, syncedAt: new Date().toISOString() };
  }

  async dashboard() {
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * DAY_MS);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * DAY_MS);
    const dayStart = saoPauloDayStart(now);
    const monthStart = saoPauloMonthStart(now);
    const liveCompanies = await this.prisma.company.findMany({ where: { deletedAt: null }, select: { id: true, name: true, tradeName: true } });
    const liveIds = liveCompanies.map((company) => company.id);

    const [
      companyStatus,
      profileStatus,
      totalUsers,
      active7d,
      active30d,
      onlineUsers,
      accessesToday,
      accessesMonth,
      recentErrors,
      health,
      alerts,
      recentAudit,
      inbox,
      companiesByPlan,
      loginsByDay,
      topCompanies,
      lastSync,
    ] = await Promise.all([
      this.prisma.company.groupBy({ by: ['status'], where: { deletedAt: null }, _count: { _all: true } }),
      this.prisma.platformCompanyProfile.groupBy({ by: ['lifecycleStatus'], where: { companyId: { in: liveIds } }, _count: { _all: true } }),
      this.prisma.user.count({ where: { deletedAt: null } }),
      this.prisma.user.count({ where: { deletedAt: null, lastLoginAt: { gte: sevenDaysAgo } } }),
      this.prisma.user.count({ where: { deletedAt: null, lastLoginAt: { gte: thirtyDaysAgo } } }),
      this.prisma.userPresence.count({ where: { status: 'ONLINE' } }).catch(() => 0),
      this.prisma.auditLog.count({ where: { action: 'LOGIN', createdAt: { gte: dayStart } } }),
      this.prisma.auditLog.count({ where: { action: 'LOGIN', createdAt: { gte: monthStart } } }),
      this.prisma.platformAuditLog.count({ where: { result: 'ERROR', createdAt: { gte: thirtyDaysAgo } } }),
      this.systemHealth(),
      this.adminAlerts(now, liveIds),
      this.prisma.platformAuditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 8,
        select: { id: true, userEmail: true, action: true, companyId: true, moduleCode: true, targetLabel: true, result: true, createdAt: true },
      }),
      this.inboxSummary(),
      this.companiesByPlan(liveIds),
      this.loginsByDay(now, 14),
      this.topCompaniesByLogins(thirtyDaysAgo, liveCompanies),
      this.prisma.platformAuditLog.findFirst({ where: { action: 'SYNC_FOUNDATION' }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    ]);

    const companyStatusMap = new Map(companyStatus.map((item) => [item.status, item._count._all]));
    const lifecycleMap = new Map(profileStatus.map((item) => [item.lifecycleStatus, item._count._all]));

    return {
      generatedAt: now.toISOString(),
      cards: {
        totalCompanies: liveIds.length,
        activeCompanies: companyStatusMap.get(CompanyStatus.ACTIVE) ?? 0,
        suspendedCompanies: companyStatusMap.get(CompanyStatus.SUSPENDED) ?? 0,
        inactiveCompanies: companyStatusMap.get(CompanyStatus.INACTIVE) ?? 0,
        implementationCompanies: lifecycleMap.get('IMPLEMENTATION') ?? 0,
        trialCompanies: lifecycleMap.get('TRIAL') ?? 0,
        totalUsers,
        activeUsers7d: active7d,
        activeUsers30d: active30d,
        onlineUsers,
        accessesToday,
        accessesMonth,
        recentErrors,
        unreadContacts: inbox.unreadContacts,
        openTickets: inbox.openTickets,
        databaseStatus: health.status,
        currentVersion: health.version,
        lastCatalogSyncAt: lastSync?.createdAt ?? null,
      },
      charts: {
        companiesByPlan,
        loginsByDay,
        topCompanies,
      },
      alerts,
      health,
      recentAudit,
    };
  }

  /** Contadores leves para os selos da navegação (Caixa de Entrada). */
  async inboxSummary() {
    const [unreadContacts, openTickets, lastContact] = await Promise.all([
      this.prisma.publicContactMessage.count({ where: { read: false } }),
      this.prisma.supportTicket.count({ where: { status: { notIn: CLOSED_TICKET_STATUSES } } }),
      this.prisma.publicContactMessage.findFirst({ orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    ]);
    return { unreadContacts, openTickets, lastContactAt: lastContact?.createdAt ?? null };
  }

  /** Entradas por dia (horário de Brasília) nos últimos `days` dias, com zeros nos dias sem acesso. */
  private async loginsByDay(now: Date, days: number) {
    const since = saoPauloDayStart(now, -(days - 1));
    const rows = await this.prisma.$queryRaw<Array<{ day: string; logins: number }>>`
      SELECT to_char((("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Sao_Paulo')::date, 'YYYY-MM-DD') AS day,
             COUNT(*)::int AS logins
      FROM "AuditLog"
      WHERE action = 'LOGIN' AND "createdAt" >= ${since}
      GROUP BY 1
      ORDER BY 1
    `.catch(() => [] as Array<{ day: string; logins: number }>);
    const byDay = new Map(rows.map((row) => [row.day, Number(row.logins)]));
    return Array.from({ length: days }, (_, index) => {
      const day = saoPauloDay(new Date(since.getTime() + index * DAY_MS + 12 * 60 * 60 * 1000));
      return { day, logins: byDay.get(day) ?? 0 };
    });
  }

  private async topCompaniesByLogins(since: Date, companies: Array<{ id: string; name: string; tradeName: string | null }>) {
    const rows = await this.prisma.auditLog.groupBy({
      by: ['companyId'],
      where: { action: 'LOGIN', createdAt: { gte: since }, companyId: { in: companies.map((company) => company.id) } },
      _count: { _all: true },
      orderBy: { _count: { companyId: 'desc' } },
      take: 6,
    });
    const names = new Map(companies.map((company) => [company.id, company.tradeName || company.name]));
    return rows
      .filter((row) => row.companyId)
      .map((row) => ({ companyId: row.companyId as string, name: names.get(row.companyId as string) ?? 'Empresa', logins: row._count._all }));
  }

  async getSeoPresence() {
    const rows = await this.prisma.appSetting.findMany({
      where: { companyId: null, group: SEO_GROUP },
      orderBy: { key: 'asc' },
    });
    const settings = { ...SEO_DEFAULTS };
    for (const row of rows) settings[row.key] = row.value;
    return {
      settings,
      publicUrls: [
        '/',
        '/solucoes',
        '/modulos',
        '/segmentos',
        '/recursos',
        '/conteudos',
        '/sobre',
        '/contato',
        '/politica-de-privacidade',
        '/termos-de-uso',
      ],
      protectedPrefixes: ['/login', '/platform-admin', '/api', '/dashboard', '/meu-dia', '/settings', '/users'],
      robotsPolicy: {
        oaiSearchBot: 'Allowed for public pages.',
        gptBot: 'Disallowed by default until owner explicitly opts into model training.',
      },
      generatedFiles: {
        sitemap: `${settings.primaryDomain.replace(/\/$/, '')}/sitemap.xml`,
        robots: `${settings.primaryDomain.replace(/\/$/, '')}/robots.txt`,
        llms: `${settings.primaryDomain.replace(/\/$/, '')}/llms.txt`,
        indexNowKey: `${settings.primaryDomain.replace(/\/$/, '')}/indexnow-key.txt`,
      },
    };
  }

  async updateSeoPresence(user: PlatformAdminIdentity, body: Record<string, unknown>) {
    const entries = Object.entries(SEO_DEFAULTS)
      .map(([key, fallback]) => [key, body[key] === undefined || body[key] === null ? fallback : String(body[key]).slice(0, 1000)] as const);
    for (const [key, value] of entries) {
      const existing = await this.prisma.appSetting.findFirst({ where: { companyId: null, key, group: SEO_GROUP } });
      if (existing) {
        await this.prisma.appSetting.update({ where: { id: existing.id }, data: { value, active: true } });
      } else {
        await this.prisma.appSetting.create({
          data: {
            companyId: null,
            group: SEO_GROUP,
            key,
            value,
            valueType: key.toLowerCase().includes('enabled') ? 'boolean' : 'text',
            description: `SEO e Presença Digital: ${key}`,
            active: true,
          },
        });
      }
    }
    await this.audit.record({ user, action: 'UPDATE_SEO_PRESENCE', targetType: 'AppSetting', targetLabel: SEO_GROUP });
    return this.getSeoPresence();
  }

  async listCompanies(params: { q?: string; status?: string; plan?: string; lifecycle?: string; skip?: number; take?: number }) {
    const where: Prisma.CompanyWhereInput = { deletedAt: null };
    const q = params.q?.trim();
    if (q) {
      const digits = q.replace(/\D/g, '');
      // CNPJ pode estar gravado com ou sem pontuação: só dígitos também encontram.
      const byDigits = digits.length >= 4
        ? await this.prisma.$queryRaw<Array<{ id: string }>>`
            SELECT id FROM "Company"
            WHERE "deletedAt" IS NULL AND regexp_replace(coalesce(cnpj, ''), '\\D', '', 'g') LIKE ${`%${digits}%`}
          `.catch(() => [] as Array<{ id: string }>)
        : [];
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { tradeName: { contains: q, mode: 'insensitive' } },
        { cnpj: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { slug: { contains: q, mode: 'insensitive' } },
        ...(byDigits.length > 0 ? [{ id: { in: byDigits.map((row) => row.id) } }] : []),
      ];
    }
    if (params.status && ['ACTIVE', 'SUSPENDED', 'INACTIVE'].includes(params.status)) {
      where.status = params.status as CompanyStatus;
    }
    // Plano e situação de implantação ficam no perfil: o filtro entra antes da
    // paginação (antes ele era aplicado depois e o total ficava errado).
    if (params.plan || params.lifecycle) {
      const profiles = await this.prisma.platformCompanyProfile.findMany({
        where: {
          ...(params.plan ? { planCode: params.plan } : {}),
          ...(params.lifecycle ? { lifecycleStatus: params.lifecycle } : {}),
        },
        select: { companyId: true },
      });
      where.id = { in: profiles.map((profile) => profile.companyId) };
    }

    const take = Math.min(Math.max(params.take ?? 50, 1), 500);
    const skip = Math.max(params.skip ?? 0, 0);
    const [companies, total] = await Promise.all([
      this.prisma.company.findMany({ where, orderBy: { createdAt: 'desc' }, take, skip }),
      this.prisma.company.count({ where }),
    ]);
    const rows = await this.decorateCompanies(companies);
    return { rows, total, take, skip };
  }

  async getCompany(id: string) {
    const company = await this.prisma.company.findFirst({ where: { id, deletedAt: null } });
    if (!company) throw new NotFoundException('Empresa não encontrada.');

    const [profile, users, branches, orgNodes, indicators, actions, documents, audits, forms, modules, logs, integrations, support, statusHistory] =
      await Promise.all([
        this.prisma.platformCompanyProfile.findUnique({ where: { companyId: id } }),
        this.prisma.user.findMany({
          where: { companyId: id, deletedAt: null },
          orderBy: { name: 'asc' },
          take: 200,
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            status: true,
            active: true,
            lastLoginAt: true,
            createdAt: true,
            branch: { select: { name: true } },
            defaultNode: { select: { name: true } },
          },
        }),
        this.prisma.branch.count({ where: { companyId: id, deletedAt: null } }),
        this.prisma.orgNode.count({ where: { companyId: id, deletedAt: null } }),
        this.prisma.indicator.count({ where: { companyId: id, deletedAt: null } }),
        this.prisma.actionPlan.count({ where: { companyId: id, deletedAt: null } }),
        this.prisma.document.count({ where: { companyId: id, deletedAt: null } }).catch(() => 0),
        this.prisma.audit.count({ where: { companyId: id, deletedAt: null } }).catch(() => 0),
        this.prisma.formTemplate.count({ where: { companyId: id, deletedAt: null } }).catch(() => 0),
        this.companyModules(id),
        this.prisma.platformAuditLog.findMany({ where: { companyId: id }, orderBy: { createdAt: 'desc' }, take: 50 }),
        this.prisma.platformIntegrationConfig.findMany({ where: { companyId: id }, orderBy: { name: 'asc' } }),
        this.prisma.platformSupportSession.findMany({ where: { companyId: id }, orderBy: { createdAt: 'desc' }, take: 20 }),
        this.prisma.platformCompanyStatusHistory.findMany({ where: { companyId: id }, orderBy: { createdAt: 'desc' }, take: 20 }),
      ]);

    return {
      company: this.serializeCompany(company),
      profile,
      usage: { users: users.length, branches, orgNodes, indicators, actions, documents, audits, forms },
      users,
      modules,
      businessModules: await this.businessTabsFor(modules.map((item) => ({ code: item.module.code, status: item.assignment?.status ?? null })), profile?.planCode ?? 'ESSENCIAL'),
      logs,
      integrations,
      supportSessions: support,
      statusHistory,
    };
  }

  /** Abas de negócio com o estado efetivo para a empresa (plano + exceções), na régua da matriz. */
  private async businessTabsFor(modules: Array<{ code: string; status: string | null }>, planCode: string) {
    const statusByCode = new Map(modules.map((item) => [item.code, item.status]));
    const included = await this.prisma.platformPlanModule.findMany({
      where: { included: true, plan: { code: planCode } },
      select: { moduleCode: true },
    });
    const planModules = new Set(included.length > 0 ? included.map((row) => row.moduleCode) : expandPlanModules(planCode));
    return activeBusinessModules().map((tab) => {
      const members = activeMembers(tab.members);
      const states = members.map((member) => statusByCode.get(member) ?? 'HERDADO_DO_PLANO');
      const exceptions = states.filter((status) => status !== 'HERDADO_DO_PLANO');
      const active = members.every((member) => isModuleEffectivelyActive(statusByCode.get(member), Boolean(tab.core) || planModules.has(member)));
      return {
        code: tab.code,
        name: tab.name,
        core: Boolean(tab.core),
        active,
        exception: exceptions.length > 0,
      };
    });
  }

  async createCompany(user: PlatformAdminIdentity, input: CompanyInput) {
    if (!input.name) throw new ConflictException('Nome da empresa é obrigatório.');
    await this.assertValidPlanCode(input.planCode ?? 'ESSENCIAL');
    if (input.cnpj) {
      const dup = await this.prisma.company.findFirst({ where: { cnpj: input.cnpj, deletedAt: null } });
      if (dup) throw new ConflictException('Já existe empresa com este CNPJ.');
    }

    const companyStatus = parseCompanyStatus(input.status ?? input.lifecycleStatus);
    const tenantFields = await this.tenantFields(input);
    const company = await this.prisma.company.create({
      data: {
        name: input.name,
        tradeName: input.tradeName ?? null,
        cnpj: input.cnpj ?? null,
        email: input.email ?? null,
        phone: input.phone ?? null,
        addressLine: input.addressLine ?? null,
        city: input.city ?? null,
        state: input.state ?? null,
        segment: input.segment ?? null,
        maxUsers: input.maxUsers ?? null,
        notes: input.notes ?? null,
        areaAccessEnabled: input.areaAccessEnabled ?? true,
        status: companyStatus,
        active: companyStatus === CompanyStatus.ACTIVE,
        ...tenantFields,
      },
    });
    await this.upsertCompanyProfile(company.id, input, user);
    await this.applyPlanDefaults(company.id, input.planCode ?? 'ESSENCIAL', user);
    await this.audit.record({
      user,
      action: 'COMPANY_CREATE',
      permissionKey: 'platform.companies.create',
      companyId: company.id,
      targetType: 'Company',
      targetId: company.id,
      targetLabel: company.name,
      afterValue: { company, profile: input },
      justification: input.notes ?? null,
    });
    return this.getCompany(company.id);
  }

  async updateCompany(user: PlatformAdminIdentity, id: string, input: CompanyInput) {
    const before = await this.prisma.company.findFirst({ where: { id, deletedAt: null } });
    if (!before) throw new NotFoundException('Empresa não encontrada.');
    if (input.planCode) await this.assertValidPlanCode(input.planCode);
    if (input.cnpj && input.cnpj !== before.cnpj) {
      const dup = await this.prisma.company.findFirst({ where: { cnpj: input.cnpj, deletedAt: null, NOT: { id } } });
      if (dup) throw new ConflictException('Já existe empresa com este CNPJ.');
    }

    const data: Prisma.CompanyUpdateInput = {};
    for (const key of ['name', 'tradeName', 'cnpj', 'email', 'phone', 'addressLine', 'city', 'state', 'segment', 'maxUsers', 'notes'] as const) {
      if (key in input) (data as Record<string, unknown>)[key] = input[key] ?? null;
    }
    if (input.areaAccessEnabled !== undefined && input.areaAccessEnabled !== null) {
      data.areaAccessEnabled = Boolean(input.areaAccessEnabled);
    }
    if (input.status !== undefined && input.status !== null) {
      const companyStatus = parseCompanyStatus(input.status);
      data.status = companyStatus;
      data.active = companyStatus === CompanyStatus.ACTIVE;
    }
    Object.assign(data, await this.tenantFields(input, id));
    const company = await this.prisma.company.update({ where: { id }, data });
    const profileBefore = await this.prisma.platformCompanyProfile.findUnique({ where: { companyId: id }, select: { planCode: true } });
    const profile = await this.upsertCompanyProfile(id, input, user);
    // Trocar o plano realinha os módulos da empresa ao novo plano na hora:
    // módulos do plano voltam a "herdado", módulos fora do plano são bloqueados
    // e exceções manuais anteriores são resetadas (ajustes pontuais são refeitos
    // depois na Matriz de Módulos). Sem isso, o plano vira só um rótulo.
    if (input.planCode && input.planCode !== profileBefore?.planCode) {
      await this.applyPlanDefaults(id, input.planCode, user);
    }

    await this.audit.record({
      user,
      action: 'COMPANY_UPDATE',
      permissionKey: 'platform.companies.edit',
      companyId: id,
      targetType: 'Company',
      targetId: id,
      targetLabel: company.name,
      beforeValue: before,
      afterValue: { company, profile },
      justification: input.notes ?? null,
    });
    return this.getCompany(id);
  }

  async setCompanyStatus(user: PlatformAdminIdentity, id: string, status: string, reason?: string | null) {
    const before = await this.prisma.company.findFirst({ where: { id, deletedAt: null } });
    if (!before) throw new NotFoundException('Empresa não encontrada.');
    const companyStatus = status === 'SUSPENDED' ? CompanyStatus.SUSPENDED : status === 'INACTIVE' ? CompanyStatus.INACTIVE : CompanyStatus.ACTIVE;
    const company = await this.prisma.company.update({
      where: { id },
      data: { status: companyStatus, active: companyStatus === CompanyStatus.ACTIVE },
    });
    const profile = await this.prisma.platformCompanyProfile.upsert({
      where: { companyId: id },
      create: {
        companyId: id,
        internalCode: await this.nextCompanyCode(),
        lifecycleStatus: status,
      },
      update: { lifecycleStatus: status },
    });
    await this.prisma.platformCompanyStatusHistory.create({
      data: {
        companyId: id,
        previousStatus: before.status,
        newStatus: status,
        reason: reason ?? null,
        changedBy: user.sub,
        changedByEmail: user.email,
      },
    });
    await this.audit.record({
      user,
      action: status === 'SUSPENDED' ? 'COMPANY_SUSPEND' : status === 'ACTIVE' ? 'COMPANY_REACTIVATE' : 'COMPANY_STATUS_CHANGE',
      permissionKey: 'platform.companies.suspend',
      companyId: id,
      targetType: 'Company',
      targetId: id,
      targetLabel: company.name,
      beforeValue: before,
      afterValue: { company, profile },
      justification: reason ?? null,
    });
    return this.getCompany(id);
  }

  async listModules() {
    await this.ensureModuleCatalog();
    return this.prisma.platformModuleCatalog.findMany({ orderBy: [{ category: 'asc' }, { name: 'asc' }] });
  }

  async moduleMatrix() {
    await this.ensureCompanyModuleAssignments();
    const [companies, modules, assignments, profiles, plans] = await Promise.all([
      this.prisma.company.findMany({ where: { deletedAt: null }, orderBy: { name: 'asc' }, select: { id: true, name: true, tradeName: true, status: true } }),
      this.listModules(),
      this.prisma.platformCompanyModule.findMany(),
      this.prisma.platformCompanyProfile.findMany({ select: { companyId: true, planCode: true } }),
      this.prisma.platformPlan.findMany({ where: { deletedAt: null }, include: { modules: true } }),
    ]);
    const byKey = new Map(assignments.map((item) => [`${item.companyId}:${item.moduleCode}`, item]));
    const planByCompany = new Map(profiles.map((profile) => [profile.companyId, profile.planCode ?? 'ESSENCIAL']));
    // Composição de cada plano em ABAS de negócio (aba inclusa = todos os membros
    // ativos inclusos), para a matriz mostrar "no plano" vs "fora do plano".
    const planCompositions = plans.map((plan) => {
      const included = new Set(plan.modules.filter((m) => m.included).map((m) => m.moduleCode));
      return {
        code: plan.code,
        name: plan.name,
        businessModules: activeBusinessModules()
          .filter((bm) => !bm.core && activeMembers(bm.members).every((member) => included.has(member)))
          .map((bm) => bm.code),
      };
    });
    return {
      modules,
      plans: planCompositions,
      companies: companies.map((company) => ({
        ...company,
        planCode: planByCompany.get(company.id) ?? 'ESSENCIAL',
        modules: modules.map((module) => {
          const assignment = byKey.get(`${company.id}:${module.code}`);
          return {
            moduleCode: module.code,
            status: assignment?.status ?? 'HERDADO_DO_PLANO',
            readOnly: assignment?.readOnly ?? false,
            note: assignment?.note ?? null,
          };
        }),
      })),
    };
  }

  /**
   * Abas de negócio em uso no produto (com os códigos granulares de cada uma).
   * Abas cujos módulos estão todos suspensos no escopo do produto ficam fora:
   * não há o que liberar para o cliente. A composição salva nos planos continua
   * no banco e volta a aparecer quando o módulo for reativado.
   */
  listBusinessModules() {
    return activeBusinessModules().map((m) => ({
      code: m.code,
      name: m.name,
      menuOrder: m.menuOrder,
      core: Boolean(m.core),
      members: m.members,
    }));
  }

  /**
   * Liga/desliga uma ABA de negócio inteira para a empresa: aplica o status a
   * todos os módulos granulares membros (reusa setCompanyModule p/ histórico+auditoria).
   */
  async setCompanyBusinessModule(
    user: PlatformAdminIdentity,
    companyId: string,
    businessCode: string,
    input: { status: string; reason?: string },
  ) {
    const members = businessModuleMembers(businessCode);
    if (members.length === 0) throw new NotFoundException('Módulo de negócio não encontrado.');
    await this.ensureModuleCatalog();
    const catalog = new Set((await this.prisma.platformModuleCatalog.findMany({ select: { code: true } })).map((m) => m.code));
    let changed = 0;
    for (const moduleCode of members) {
      if (!catalog.has(moduleCode)) continue;
      // Infraestrutura do portal nunca é bloqueada — pula silenciosamente.
      if (NON_BLOCKABLE_MODULES.has(moduleCode) && BLOCKED_MODULE_STATUSES.includes(input.status)) continue;
      await this.setCompanyModule(user, companyId, moduleCode, { status: input.status, reason: input.reason });
      changed += 1;
    }
    return { businessCode, status: input.status, changed };
  }

  /**
   * Telas (páginas) de uma empresa: catálogo do portal + a exceção gravada para
   * ela. O catálogo de páginas é global; aqui é onde se tira UMA tela de UM
   * cliente sem afetar os demais.
   */
  async companyPages(companyId: string) {
    const company = await this.prisma.company.findFirst({
      where: { id: companyId, deletedAt: null },
      select: { id: true, name: true, tradeName: true },
    });
    if (!company) throw new NotFoundException('Empresa não encontrada.');
    const [pages, overrides] = await Promise.all([
      this.prisma.portalPage.findMany({ orderBy: [{ menuOrder: 'asc' }, { name: 'asc' }] }),
      this.prisma.platformCompanyPage.findMany({ where: { companyId } }),
    ]);
    const byCode = new Map(overrides.map((item) => [item.pageCode, item]));
    return {
      company,
      pages: pages.map((page) => ({
        code: page.code,
        name: page.name,
        route: page.route,
        moduleCode: page.moduleCode,
        globalStatus: page.status,
        companyStatus: byCode.get(page.code)?.status ?? 'HERDADO_DO_MODULO',
        note: byCode.get(page.code)?.note ?? null,
      })),
    };
  }

  async setCompanyPage(
    user: PlatformAdminIdentity,
    companyId: string,
    pageCode: string,
    input: { status: string; reason?: string; note?: string },
  ) {
    const company = await this.prisma.company.findFirst({ where: { id: companyId, deletedAt: null } });
    if (!company) throw new NotFoundException('Empresa não encontrada.');
    const page = await this.prisma.portalPage.findUnique({ where: { code: pageCode } });
    if (!page) throw new NotFoundException('Tela não encontrada no catálogo do portal.');
    const status = String(input.status ?? '').toUpperCase();
    // SOMENTE_LEITURA não é suportado por tela (o overlay do frontend só sabe
    // esconder/liberar) — melhor recusar do que prometer o que não se cumpre.
    if (!['HERDADO_DO_MODULO', 'ATIVO', 'BLOQUEADO'].includes(status)) {
      throw new BadRequestException('Status de tela inválido. Use HERDADO_DO_MODULO, ATIVO ou BLOQUEADO.');
    }

    const before = await this.prisma.platformCompanyPage.findUnique({ where: { companyId_pageCode: { companyId, pageCode } } });
    const updated = await this.prisma.platformCompanyPage.upsert({
      where: { companyId_pageCode: { companyId, pageCode } },
      create: { companyId, pageCode, status, note: input.note ?? null, updatedBy: user.sub, updatedByEmail: user.email },
      update: { status, note: input.note ?? null, updatedBy: user.sub, updatedByEmail: user.email },
    });
    await this.audit.record({
      user,
      action: status === 'BLOQUEADO' ? 'MODULE_BLOCK' : 'MODULE_CHANGE',
      permissionKey: 'platform.modules.manage',
      companyId,
      targetType: 'PlatformCompanyPage',
      targetId: updated.id,
      targetLabel: `${company.name} / ${page.name}`,
      beforeValue: before,
      afterValue: updated,
      justification: input.reason ?? null,
    });
    return updated;
  }

  async setCompanyModule(user: PlatformAdminIdentity, companyId: string, moduleCode: string, input: ModuleUpdateInput) {
    const company = await this.prisma.company.findFirst({ where: { id: companyId, deletedAt: null } });
    if (!company) throw new NotFoundException('Empresa não encontrada.');
    await this.ensureModuleCatalog();
    const module = await this.prisma.platformModuleCatalog.findUnique({ where: { code: moduleCode } });
    if (!module) throw new NotFoundException('Módulo não encontrado.');
    if (NON_BLOCKABLE_MODULES.has(moduleCode) && BLOCKED_MODULE_STATUSES.includes(input.status)) {
      throw new ConflictException('Módulo de infraestrutura do portal (login, permissões, configurações) não pode ser bloqueado.');
    }

    const before = await this.prisma.platformCompanyModule.findUnique({ where: { companyId_moduleCode: { companyId, moduleCode } } });
    const updated = await this.prisma.platformCompanyModule.upsert({
      where: { companyId_moduleCode: { companyId, moduleCode } },
      create: {
        companyId,
        moduleCode,
        status: input.status,
        readOnly: input.readOnly ?? input.status === 'SOMENTE_LEITURA',
        activationScheduledAt: toDate(input.activationScheduledAt),
        expirationScheduledAt: toDate(input.expirationScheduledAt),
        trialEndsAt: toDate(input.trialEndsAt),
        inheritedFromPlan: input.status === 'HERDADO_DO_PLANO',
        manuallyOverridden: input.status !== 'HERDADO_DO_PLANO',
        note: input.note ?? null,
        updatedBy: user.sub,
        updatedByEmail: user.email,
      },
      update: {
        status: input.status,
        readOnly: input.readOnly ?? input.status === 'SOMENTE_LEITURA',
        activationScheduledAt: toDate(input.activationScheduledAt),
        expirationScheduledAt: toDate(input.expirationScheduledAt),
        trialEndsAt: toDate(input.trialEndsAt),
        inheritedFromPlan: input.status === 'HERDADO_DO_PLANO',
        manuallyOverridden: input.status !== 'HERDADO_DO_PLANO',
        note: input.note ?? null,
        updatedBy: user.sub,
        updatedByEmail: user.email,
      },
    });
    await this.prisma.platformCompanyModuleHistory.create({
      data: {
        companyId,
        moduleCode,
        previousStatus: before?.status ?? null,
        newStatus: input.status,
        reason: input.reason ?? null,
        note: input.note ?? null,
        changedBy: user.sub,
        changedByEmail: user.email,
      },
    });
    await this.audit.record({
      user,
      action: BLOCKED_MODULE_STATUSES.includes(input.status) ? 'MODULE_BLOCK' : 'MODULE_CHANGE',
      permissionKey: 'platform.modules.manage',
      companyId,
      moduleCode,
      targetType: 'PlatformCompanyModule',
      targetId: updated.id,
      targetLabel: `${company.name} / ${module.name}`,
      beforeValue: before,
      afterValue: updated,
      justification: input.reason ?? null,
    });
    return updated;
  }

  /**
   * Realinha a empresa ao plano: grava o plano no perfil e faz TODOS os módulos
   * voltarem a "seguir o plano" (HERDADO_DO_PLANO), zerando exceções manuais.
   * O acesso efetivo é resolvido na LEITURA (guard/config) pelo plano atual, então
   * não é preciso — nem correto — gravar ATIVO/BLOQUEADO módulo a módulo aqui.
   */
  async applyPlanDefaults(companyId: string, planCode: string, user: PlatformAdminIdentity) {
    await this.ensureModuleCatalog();
    await this.ensurePlans();
    const plan = await this.prisma.platformPlan.findUnique({ where: { code: planCode }, select: { id: true } });
    if (!plan) throw new NotFoundException('Plano não encontrado.');
    await this.prisma.platformCompanyProfile.upsert({
      where: { companyId },
      create: { companyId, internalCode: await this.nextCompanyCode(), lifecycleStatus: 'ACTIVE', planCode },
      update: { planCode },
    });
    const catalogModules = await this.prisma.platformModuleCatalog.findMany({ select: { code: true } });
    await this.prisma.$transaction([
      this.prisma.platformCompanyModule.updateMany({
        where: { companyId },
        data: {
          status: 'HERDADO_DO_PLANO',
          readOnly: false,
          inheritedFromPlan: true,
          manuallyOverridden: false,
          note: null,
          updatedBy: user.sub,
          updatedByEmail: user.email,
        },
      }),
      this.prisma.platformCompanyModule.createMany({
        data: catalogModules.map((module) => ({
          companyId,
          moduleCode: module.code,
          status: 'HERDADO_DO_PLANO',
          inheritedFromPlan: true,
          manuallyOverridden: false,
        })),
        skipDuplicates: true,
      }),
    ]);
    await this.audit.record({
      user,
      action: 'PLAN_APPLY',
      permissionKey: 'platform.modules.manage',
      companyId,
      targetType: 'PlatformCompanyModule',
      targetLabel: `Plano ${planCode} aplicado aos módulos da empresa`,
      afterValue: { planCode, modules: catalogModules.length },
    });
    return { planCode, applied: catalogModules.length };
  }

  async listPlans() {
    await this.ensurePlans();
    return this.prisma.platformPlan.findMany({ where: { deletedAt: null }, include: { modules: true }, orderBy: { monthlyPriceCents: 'asc' } });
  }

  async upsertPlan(user: PlatformAdminIdentity, input: Record<string, unknown>) {
    await this.ensureModuleCatalog();
    const code = String(input.code ?? '').trim().toUpperCase();
    const name = String(input.name ?? '').trim();
    if (!code || !name) throw new ConflictException('Código e nome do plano são obrigatórios.');
    const before = await this.prisma.platformPlan.findUnique({ where: { code }, include: { modules: true } });
    const hasModuleInput = 'moduleCodes' in input || 'modules' in input;
    const selectedModuleCodes = moduleCodeArray(input.moduleCodes ?? input.modules);
    const plan = await this.prisma.platformPlan.upsert({
      where: { code },
      create: {
        code,
        name,
        description: stringOrNull(input.description),
        monthlyPriceCents: numberOrZero(input.monthlyPriceCents),
        setupPriceCents: numberOrZero(input.setupPriceCents),
        defaultUsers: numberOrNull(input.defaultUsers),
        defaultBranches: numberOrNull(input.defaultBranches),
        storageLimitMb: numberOrNull(input.storageLimitMb),
        supportLevel: stringOrNull(input.supportLevel),
        sla: stringOrNull(input.sla),
        trialDays: numberOrNull(input.trialDays),
      },
      update: {
        name,
        description: stringOrNull(input.description),
        monthlyPriceCents: numberOrZero(input.monthlyPriceCents),
        setupPriceCents: numberOrZero(input.setupPriceCents),
        defaultUsers: numberOrNull(input.defaultUsers),
        defaultBranches: numberOrNull(input.defaultBranches),
        storageLimitMb: numberOrNull(input.storageLimitMb),
        supportLevel: stringOrNull(input.supportLevel),
        sla: stringOrNull(input.sla),
        trialDays: numberOrNull(input.trialDays),
      },
    });
    if (hasModuleInput) {
      await this.syncPlanModules(plan.id, selectedModuleCodes);
    }
    const updated = await this.prisma.platformPlan.findUnique({ where: { id: plan.id }, include: { modules: true } });
    await this.audit.record({
      user,
      action: before ? 'PLAN_UPDATE' : 'PLAN_CREATE',
      permissionKey: 'platform.plans.manage',
      targetType: 'PlatformPlan',
      targetId: plan.id,
      targetLabel: plan.name,
      beforeValue: before,
      afterValue: updated ?? plan,
    });
    return updated ?? plan;
  }

  async listUsers(params: { q?: string; companyId?: string; status?: string }) {
    const where: Prisma.UserWhereInput = { deletedAt: null };
    if (params.companyId) where.companyId = params.companyId;
    if (params.status) where.status = params.status as Prisma.EnumUserAccessStatusFilter;
    if (params.q) {
      where.OR = [
        { name: { contains: params.q, mode: 'insensitive' } },
        { email: { contains: params.q, mode: 'insensitive' } },
      ];
    }
    return this.prisma.user.findMany({
      where,
      orderBy: { lastLoginAt: 'desc' },
      take: 300,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        active: true,
        lastLoginAt: true,
        createdAt: true,
        passwordResetRequired: true,
        company: { select: { id: true, name: true, tradeName: true } },
        branch: { select: { name: true } },
        defaultNode: { select: { name: true } },
        refreshTokens: { where: { revokedAt: null, expiresAt: { gt: new Date() } }, select: { id: true, createdAt: true, userAgent: true, ip: true } },
      },
    });
  }

  async setUserStatus(user: PlatformAdminIdentity, id: string, status: 'ACTIVE' | 'INACTIVE' | 'BLOCKED' | 'PENDING') {
    const before = await this.prisma.user.findUnique({ where: { id } });
    if (!before || before.deletedAt) throw new NotFoundException('Usuário não encontrado.');
    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        status,
        active: status === 'ACTIVE',
        blockedAt: status === 'BLOCKED' ? new Date() : null,
        refreshTokens: status === 'ACTIVE' ? undefined : revokeActiveSessions(),
      },
    });
    await this.audit.record({
      user,
      action: 'USER_STATUS_CHANGE',
      permissionKey: 'platform.users.manage',
      companyId: updated.companyId,
      targetType: 'User',
      targetId: id,
      targetLabel: updated.email,
      beforeValue: before,
      afterValue: updated,
    });
    return updated;
  }

  async revokeUserSessions(user: PlatformAdminIdentity, id: string) {
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target || target.deletedAt) throw new NotFoundException('Usuário não encontrado.');
    const updated = await this.prisma.refreshToken.updateMany({
      where: { userId: id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.audit.record({
      user,
      action: 'USER_SESSIONS_REVOKE',
      permissionKey: 'platform.users.manage',
      companyId: target.companyId,
      targetType: 'User',
      targetId: id,
      targetLabel: target.email,
      afterValue: updated,
    });
    return updated;
  }

  async sessions() {
    const now = new Date();
    const [companySessions, adminSessions, deniedLast24h, activeSupport] = await Promise.all([
      this.prisma.refreshToken.findMany({
        where: { revokedAt: null, expiresAt: { gt: now } },
        orderBy: { createdAt: 'desc' },
        take: 300,
        select: {
          id: true,
          createdAt: true,
          expiresAt: true,
          ip: true,
          userAgent: true,
          user: { select: { id: true, name: true, email: true, role: true, company: { select: { id: true, name: true, tradeName: true } } } },
        },
      }),
      this.prisma.platformAdminSession.findMany({
        where: { revokedAt: null, expiresAt: { gt: now } },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          createdAt: true,
          lastSeenAt: true,
          expiresAt: true,
          ip: true,
          userAgent: true,
          user: { select: { id: true, name: true, email: true } },
        },
      }),
      this.prisma.platformAccessLog.count({ where: { result: 'DENIED', createdAt: { gte: new Date(now.getTime() - DAY_MS) } } }),
      this.prisma.platformSupportSession.count({ where: { endedAt: null, expiresAt: { gt: now } } }),
    ]);
    return { companySessions, adminSessions, deniedLast24h, activeSupport };
  }

  /** Encerra UMA sessão de usuário de empresa (refresh token) sem afetar as demais. */
  async revokeCompanySession(user: PlatformAdminIdentity, id: string) {
    const session = await this.prisma.refreshToken.findUnique({
      where: { id },
      select: { id: true, revokedAt: true, user: { select: { id: true, email: true, companyId: true } } },
    });
    if (!session) throw new NotFoundException('Sessão não encontrada.');
    if (!session.revokedAt) await this.prisma.refreshToken.update({ where: { id }, data: { revokedAt: new Date() }, select: { id: true } });
    await this.audit.record({
      user,
      action: 'USER_SESSION_REVOKE',
      permissionKey: 'platform.users.manage',
      companyId: session.user.companyId,
      targetType: 'RefreshToken',
      targetId: id,
      targetLabel: session.user.email,
    });
    return { ok: true };
  }

  /** Encerra a sessão de um usuário interno (Portal Admin). */
  async revokeAdminSession(user: PlatformAdminIdentity, id: string) {
    const session = await this.prisma.platformAdminSession.findUnique({
      where: { id },
      select: { id: true, revokedAt: true, user: { select: { id: true, email: true, roles: { select: { role: { select: { code: true } } } } } } },
    });
    if (!session) throw new NotFoundException('Sessão não encontrada.');
    const targetIsOwner = session.user.roles.some((link) => link.role.code === 'PLATFORM_OWNER');
    if (targetIsOwner && session.user.id !== user.sub && !user.permissions.includes('platform.*')) {
      throw new ForbiddenException('Somente um Platform Owner encerra a sessão de outro Platform Owner.');
    }
    if (!session.revokedAt) await this.prisma.platformAdminSession.update({ where: { id }, data: { revokedAt: new Date() }, select: { id: true } });
    await this.audit.record({
      user,
      action: 'INTERNAL_SESSION_REVOKE',
      permissionKey: 'platform.internal_users.manage',
      targetType: 'PlatformAdminSession',
      targetId: id,
      targetLabel: session.user.email,
    });
    return { ok: true, current: id === user.sessionId };
  }

  async listSupportSessions() {
    const sessions = await this.prisma.platformSupportSession.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
    const companies = await this.prisma.company.findMany({
      where: { id: { in: Array.from(new Set(sessions.map((session) => session.companyId))) } },
      select: { id: true, name: true, tradeName: true },
    });
    const names = new Map(companies.map((company) => [company.id, company.tradeName || company.name]));
    const now = Date.now();
    return sessions.map((session) => ({
      ...session,
      companyName: names.get(session.companyId) ?? 'Empresa removida',
      state: session.endedAt ? 'ENDED' : session.expiresAt.getTime() <= now ? 'EXPIRED' : 'ACTIVE',
    }));
  }

  async listAccessLogs(params: { result?: string; q?: string; take?: number; skip?: number }) {
    const where: Prisma.PlatformAccessLogWhereInput = {};
    if (params.result) where.result = params.result;
    if (params.q) {
      where.OR = [
        { userEmail: { contains: params.q, mode: 'insensitive' } },
        { ip: { contains: params.q } },
        { message: { contains: params.q, mode: 'insensitive' } },
        { path: { contains: params.q, mode: 'insensitive' } },
      ];
    }
    const take = params.take ?? 50;
    const skip = params.skip ?? 0;
    const [rows, total] = await Promise.all([
      this.prisma.platformAccessLog.findMany({ where, orderBy: { createdAt: 'desc' }, take, skip }),
      this.prisma.platformAccessLog.count({ where }),
    ]);
    return { rows, total, take, skip };
  }

  async startSupportSession(
    user: PlatformAdminIdentity,
    input: { companyId?: string; reason?: string; justification?: string; minutes?: number; readOnly?: boolean },
  ) {
    if (!input.companyId || !input.reason || !input.justification) {
      throw new ConflictException('Empresa, motivo e justificativa são obrigatórios para o modo de suporte.');
    }
    const company = await this.prisma.company.findFirst({ where: { id: input.companyId, deletedAt: null } });
    if (!company) throw new NotFoundException('Empresa não encontrada.');
    const minutes = Math.min(Math.max(input.minutes ?? 60, 5), 240);
    const session = await this.prisma.platformSupportSession.create({
      data: {
        companyId: input.companyId,
        adminUserId: user.sub,
        adminEmail: user.email,
        reason: input.reason,
        justification: input.justification,
        readOnly: input.readOnly ?? true,
        expiresAt: new Date(Date.now() + minutes * 60 * 1000),
      },
    });
    await this.audit.record({
      user,
      action: 'SUPPORT_MODE_START',
      permissionKey: 'platform.support_mode.start',
      companyId: input.companyId,
      targetType: 'PlatformSupportSession',
      targetId: session.id,
      targetLabel: company.name,
      afterValue: session,
      justification: input.justification,
    });
    return session;
  }

  async endSupportSession(user: PlatformAdminIdentity, id: string) {
    const before = await this.prisma.platformSupportSession.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Sessão de suporte não encontrada.');
    const updated = await this.prisma.platformSupportSession.update({ where: { id }, data: { endedAt: new Date() } });
    await this.audit.record({
      user,
      action: 'SUPPORT_MODE_END',
      permissionKey: 'platform.support_mode.start',
      companyId: updated.companyId,
      targetType: 'PlatformSupportSession',
      targetId: id,
      beforeValue: before,
      afterValue: updated,
    });
    return updated;
  }

  /** Saúde do sistema com dados reais do processo, do PostgreSQL e das migrations do Prisma. */
  async database() {
    const [health, migrations] = await Promise.all([this.systemHealth(), this.recentMigrations(15)]);
    return { health, migrations };
  }

  private async recentMigrations(limit: number) {
    const rows = await this.prisma.$queryRaw<Array<{ name: string; finishedAt: Date | null; startedAt: Date; rolledBackAt: Date | null; steps: number; failed: boolean }>>`
      SELECT migration_name AS name,
             finished_at AS "finishedAt",
             started_at AS "startedAt",
             rolled_back_at AS "rolledBackAt",
             applied_steps_count AS steps,
             (finished_at IS NULL AND rolled_back_at IS NULL) AS failed
      FROM _prisma_migrations
      ORDER BY started_at DESC
      LIMIT ${limit}
    `.catch(() => []);
    return rows.map((row) => ({ ...row, steps: Number(row.steps ?? 0) }));
  }

  private async migrationStatus() {
    const rows = await this.prisma.$queryRaw<Array<{ applied: number; failed: number; lastName: string | null; lastAt: Date | null }>>`
      SELECT COUNT(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS applied,
             COUNT(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL)::int AS failed,
             (SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 1) AS "lastName",
             MAX(finished_at) AS "lastAt"
      FROM _prisma_migrations
    `.catch(() => null);
    const row = rows?.[0];
    return row ? { applied: Number(row.applied), failed: Number(row.failed), lastName: row.lastName, lastAt: row.lastAt } : null;
  }

  private async systemHealth() {
    const [db, sizeRows, connectionRows, migrations] = await Promise.all([
      this.databaseHealth(),
      this.prisma.$queryRaw<Array<{ bytes: bigint }>>`SELECT pg_database_size(current_database())::bigint AS bytes`.catch(() => null),
      this.prisma.$queryRaw<Array<{ count: number }>>`SELECT COUNT(*)::int AS count FROM pg_stat_activity WHERE datname = current_database()`.catch(() => null),
      this.migrationStatus(),
    ]);
    const memory = process.memoryUsage();
    const uptimeSeconds = Math.round(process.uptime());
    return {
      ...db,
      version: process.env.APP_VERSION ?? process.env.npm_package_version ?? null,
      nodeVersion: process.version,
      uptimeSeconds,
      startedAt: new Date(Date.now() - uptimeSeconds * 1000).toISOString(),
      memoryRssBytes: memory.rss,
      heapUsedBytes: memory.heapUsed,
      databaseSizeBytes: sizeRows?.[0] ? Number(sizeRows[0].bytes) : null,
      connections: connectionRows?.[0] ? Number(connectionRows[0].count) : null,
      migrations,
    };
  }

  async featureFlags() {
    const [flags, targets] = await Promise.all([
      this.prisma.portalFeatureFlag.findMany({ orderBy: { key: 'asc' } }),
      this.prisma.platformFeatureFlagTarget.findMany({ orderBy: { createdAt: 'desc' } }),
    ]);
    return { flags, targets };
  }

  async upsertFeatureFlag(user: PlatformAdminIdentity, input: Record<string, unknown>) {
    const key = String(input.key ?? '').trim();
    if (!key) throw new ConflictException('Chave da flag é obrigatória.');
    const before = await this.prisma.portalFeatureFlag.findUnique({ where: { key } });
    const flag = await this.prisma.portalFeatureFlag.upsert({
      where: { key },
      create: {
        key,
        name: String(input.name ?? key),
        description: stringOrNull(input.description),
        enabled: Boolean(input.enabled),
        rolloutPercentage: numberOrNull(input.rolloutPercentage),
        environment: stringOrNull(input.environment),
        experimental: Boolean(input.experimental),
        updatedBy: user.email,
      },
      update: {
        name: String(input.name ?? key),
        description: stringOrNull(input.description),
        enabled: Boolean(input.enabled),
        rolloutPercentage: numberOrNull(input.rolloutPercentage),
        environment: stringOrNull(input.environment),
        experimental: Boolean(input.experimental),
        updatedBy: user.email,
      },
    });
    await this.audit.record({
      user,
      action: before ? 'FEATURE_FLAG_UPDATE' : 'FEATURE_FLAG_CREATE',
      permissionKey: 'platform.feature_flags.manage',
      targetType: 'PortalFeatureFlag',
      targetId: flag.id,
      targetLabel: flag.key,
      beforeValue: before,
      afterValue: flag,
    });
    return flag;
  }

  async environments() {
    const [environments, releases] = await Promise.all([
      this.prisma.platformEnvironment.findMany({ orderBy: { code: 'asc' } }),
      this.prisma.platformRelease.findMany({ orderBy: { createdAt: 'desc' }, take: 30 }),
    ]);
    return { environments, releases };
  }

  async integrations() {
    return this.prisma.platformIntegrationConfig.findMany({ orderBy: [{ status: 'asc' }, { name: 'asc' }] });
  }

  async jobs() {
    return this.prisma.platformJob.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
  }

  async maintenance() {
    return this.prisma.portalMaintenanceWindow.findMany({ where: { active: true }, orderBy: { createdAt: 'desc' } });
  }

  async createMaintenance(user: PlatformAdminIdentity, input: Record<string, unknown>) {
    const window = await this.prisma.portalMaintenanceWindow.create({
      data: {
        scope: String(input.scope ?? 'global'),
        targetCode: stringOrNull(input.targetCode),
        message: stringOrNull(input.message),
        startsAt: toDate(input.startsAt),
        endsAt: toDate(input.endsAt),
        allowSuperAdmin: input.allowSuperAdmin === undefined ? true : Boolean(input.allowSuperAdmin),
        createdBy: user.email,
      },
    });
    await this.audit.record({
      user,
      action: 'MAINTENANCE_CREATE',
      permissionKey: 'platform.maintenance.manage',
      targetType: 'PortalMaintenanceWindow',
      targetId: window.id,
      targetLabel: window.scope,
      afterValue: window,
      justification: stringOrNull(input.message),
    });
    return window;
  }

  // ---- Caixa de Entrada (Inbox) ----

  async listInboxContacts(filters: { q?: string; read?: boolean }) {
    const where: Prisma.PublicContactMessageWhereInput = {};
    if (filters.read !== undefined) {
      where.read = filters.read;
    }
    if (filters.q) {
      where.OR = [
        { name: { contains: filters.q, mode: 'insensitive' } },
        { company: { contains: filters.q, mode: 'insensitive' } },
        { email: { contains: filters.q, mode: 'insensitive' } },
        { message: { contains: filters.q, mode: 'insensitive' } },
      ];
    }
    return this.prisma.publicContactMessage.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });
  }

  async setInboxContactRead(user: PlatformAdminIdentity, id: string, read: boolean) {
    const contact = await this.prisma.publicContactMessage.findUnique({ where: { id } });
    if (!contact) throw new NotFoundException('Contato não encontrado.');

    const updated = await this.prisma.publicContactMessage.update({
      where: { id },
      data: { read },
    });

    await this.audit.record({
      user,
      action: read ? 'CONTACT_MARK_READ' : 'CONTACT_MARK_UNREAD',
      permissionKey: 'platform.dashboard.view',
      targetType: 'PublicContactMessage',
      targetId: id,
      targetLabel: contact.email,
      afterValue: updated,
    });

    return updated;
  }

  async deleteInboxContact(user: PlatformAdminIdentity, id: string) {
    const contact = await this.prisma.publicContactMessage.findUnique({ where: { id } });
    if (!contact) throw new NotFoundException('Contato não encontrado.');

    await this.prisma.publicContactMessage.delete({ where: { id } });

    await this.audit.record({
      user,
      action: 'CONTACT_DELETE',
      permissionKey: 'platform.dashboard.view',
      targetType: 'PublicContactMessage',
      targetId: id,
      targetLabel: contact.email,
    });

    return { ok: true };
  }

  async listInboxSupportTickets(filters: { q?: string; status?: string; priority?: string; companyId?: string }) {
    const where: Prisma.SupportTicketWhereInput = {};
    if (filters.status) {
      where.status = filters.status;
    }
    if (filters.priority) {
      where.priority = filters.priority;
    }
    if (filters.companyId) {
      where.companyId = filters.companyId;
    }
    if (filters.q) {
      where.OR = [
        { title: { contains: filters.q, mode: 'insensitive' } },
        { description: { contains: filters.q, mode: 'insensitive' } },
        { requesterName: { contains: filters.q, mode: 'insensitive' } },
        { requesterEmail: { contains: filters.q, mode: 'insensitive' } },
      ];
    }
    return this.prisma.supportTicket.findMany({
      where,
      include: {
        company: { select: { id: true, name: true } },
        user: { select: { id: true, name: true, email: true, avatarUrl: true } },
        assignedToUser: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getInboxSupportTicketById(id: string) {
    const ticket = await this.prisma.supportTicket.findUnique({
      where: { id },
      include: {
        company: { select: { id: true, name: true } },
        user: { select: { id: true, name: true, email: true, avatarUrl: true } },
        assignedToUser: { select: { id: true, name: true } },
        attachments: true,
        messages: {
          include: {
            user: { select: { id: true, name: true, email: true, avatarUrl: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!ticket) throw new NotFoundException('Chamado não encontrado.');
    return ticket;
  }

  async addInboxSupportTicketMessage(user: PlatformAdminIdentity, id: string, body: { message: string; isInternal?: boolean }) {
    const ticket = await this.prisma.supportTicket.findUnique({ where: { id } });
    if (!ticket) throw new NotFoundException('Chamado não encontrado.');
    const message = String(body?.message ?? '').trim();
    if (!message) throw new BadRequestException('Escreva uma resposta.');

    // O autor é um platformAdminUser (modelo separado de User): NÃO gravamos
    // userId (a FK -> User falharia com 500 — causa de "o chamado não podia ser
    // atendido"). Registramos o autor da plataforma em authorName/authorRole.
    const msg = await this.prisma.supportTicketMessage.create({
      data: {
        ticketId: id,
        userId: null,
        authorName: user.name,
        authorRole: 'Suporte Gestão 360',
        message,
        isInternal: body.isInternal ?? false,
      },
      include: {
        user: { select: { id: true, name: true, email: true, avatarUrl: true } },
      },
    });

    // Ao responder ao cliente, o chamado sai de "Aberto" para "Em atendimento".
    if (!msg.isInternal && ticket.status === 'Aberto') {
      await this.prisma.supportTicket.update({ where: { id }, data: { status: 'Em atendimento' } });
    }

    // Comentários internos nunca podem sair do Portal Global. Para respostas ao
    // cliente, a mensagem persistida é a fonte de verdade e o SMTP é best-effort.
    if (!msg.isInternal) {
      void this.notifyInboxSupportReply(ticket, message).catch((err: any) => {
        console.error(`Erro ao notificar resposta de chamado para ${ticket.requesterEmail}:`, err?.message);
      });
    }

    return msg;
  }

  private async notifyInboxSupportReply(ticket: {
    id: string;
    requesterName: string;
    requesterEmail: string;
  }, message: string): Promise<void> {
    try {
      const smtp = await resolveSmtpConfig(this.prisma);
      if (smtp?.host) {
        const from = smtpFrom(smtp);
        const recipient = ticket.requesterEmail;
        const subject = `[Chamado #${ticket.id.substring(0, 8)}] Nova resposta de suporte`;
        const portalUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://gestao360.org';
        const ticketLink = `${portalUrl}/central-atendimento/detalhes/${ticket.id}`;
        const emailBody = `
Olá, ${ticket.requesterName}.

O suporte do Gestão 360 respondeu ao seu chamado:

---------------------------------------------------------
RESPOSTA:
${message}
---------------------------------------------------------

Você pode interagir e ver a resposta completa no link abaixo:
${ticketLink}

Atenciosamente,
Equipe Gestão 360
        `.trim();

        const transporter = buildTransport(smtp);
        await transporter.sendMail({
          from,
          to: recipient,
          subject,
          text: emailBody,
          html: emailBody.replace(/\n/g, '<br />'),
        });
      }
    } catch (err: any) {
      console.error(`Erro ao notificar resposta de chamado para ${ticket.requesterEmail}:`, err?.message);
    }
  }

  async updateInboxSupportTicket(user: PlatformAdminIdentity, id: string, body: { status?: string; priority?: string; assignedToUserId?: string }) {
    const ticket = await this.prisma.supportTicket.findUnique({ where: { id } });
    if (!ticket) throw new NotFoundException('Chamado não encontrado.');

    const updateData: any = {};
    if (body.status) {
      updateData.status = body.status;
      if (body.status === 'Resolvido' || body.status === 'Encerrado' || body.status === 'Cancelado') {
        updateData.closedAt = new Date();
      } else {
        updateData.closedAt = null;
      }
    }
    if (body.priority) {
      updateData.priority = body.priority;
    }
    if (body.assignedToUserId !== undefined) {
      updateData.assignedToUserId = body.assignedToUserId;
    }

    const updated = await this.prisma.supportTicket.update({
      where: { id },
      data: updateData,
      include: {
        company: { select: { id: true, name: true } },
        user: { select: { id: true, name: true, email: true, avatarUrl: true } },
        assignedToUser: { select: { id: true, name: true } },
      },
    });

    await this.audit.record({
      user,
      action: 'TICKET_UPDATE',
      permissionKey: 'platform.dashboard.view',
      targetType: 'SupportTicket',
      targetId: id,
      targetLabel: updated.title,
      afterValue: updated,
    });

    return updated;
  }

  private async decorateCompanies(companies: Array<Prisma.CompanyGetPayload<object>>) {
    const ids = companies.map((item) => item.id);
    if (ids.length === 0) return [];
    const [profiles, users, assignments, planModules, lastAccess] = await Promise.all([
      this.prisma.platformCompanyProfile.findMany({ where: { companyId: { in: ids } } }),
      this.prisma.user.groupBy({ by: ['companyId'], where: { companyId: { in: ids }, deletedAt: null }, _count: { _all: true } }),
      this.prisma.platformCompanyModule.findMany({
        where: { companyId: { in: ids } },
        select: { companyId: true, moduleCode: true, status: true },
      }),
      this.prisma.platformPlanModule.findMany({ where: { included: true }, select: { moduleCode: true, plan: { select: { code: true } } } }),
      this.prisma.user.groupBy({ by: ['companyId'], where: { companyId: { in: ids }, deletedAt: null }, _max: { lastLoginAt: true } }),
    ]);
    const profileMap = new Map(profiles.map((item) => [item.companyId, item]));
    const userMap = new Map(users.map((item) => [item.companyId, item._count._all]));
    const accessMap = new Map(lastAccess.map((item) => [item.companyId, item._max.lastLoginAt ?? null]));
    const includedByPlan = new Map<string, Set<string>>();
    for (const row of planModules) {
      const set = includedByPlan.get(row.plan.code) ?? new Set<string>();
      set.add(row.moduleCode);
      includedByPlan.set(row.plan.code, set);
    }
    const statusByCompany = new Map<string, Map<string, string>>();
    for (const assignment of assignments) {
      const map = statusByCompany.get(assignment.companyId) ?? new Map<string, string>();
      map.set(assignment.moduleCode, assignment.status);
      statusByCompany.set(assignment.companyId, map);
    }
    // "Módulos" = abas de NEGÓCIO efetivamente liberadas (plano + exceções),
    // a mesma régua da Matriz de Módulos — não a contagem granular crua.
    const businessTabs = activeBusinessModules().filter((bm) => !bm.core);
    const enabledTabs = (companyId: string, planCode: string) => {
      const statuses = statusByCompany.get(companyId);
      const planSet = includedByPlan.get(planCode);
      const inPlan = (moduleCode: string) => planSet?.has(moduleCode) ?? expandPlanModules(planCode).includes(moduleCode);
      return businessTabs.filter((bm) => activeMembers(bm.members).every((member) => isModuleEffectivelyActive(statuses?.get(member), inPlan(member)))).length;
    };
    return companies.map((company) => {
      const profile = profileMap.get(company.id) ?? null;
      return {
        ...this.serializeCompany(company),
        profile,
        usage: {
          users: userMap.get(company.id) ?? 0,
          modules: enabledTabs(company.id, profile?.planCode ?? 'ESSENCIAL'),
          lastAccessAt: accessMap.get(company.id) ?? null,
        },
      };
    });
  }

  private async companyModules(companyId: string) {
    await this.ensureCompanyModuleAssignments();
    const [modules, assignments] = await Promise.all([
      this.listModules(),
      this.prisma.platformCompanyModule.findMany({ where: { companyId } }),
    ]);
    const assignmentMap = new Map(assignments.map((item) => [item.moduleCode, item]));
    return modules.map((module) => ({ module, assignment: assignmentMap.get(module.code) ?? null }));
  }

  private async upsertCompanyProfile(companyId: string, input: CompanyInput, user: PlatformAdminIdentity) {
    const profile = await this.prisma.platformCompanyProfile.upsert({
      where: { companyId },
      create: {
        companyId,
        internalCode: input.internalCode ?? (await this.nextCompanyCode()),
        lifecycleStatus: input.lifecycleStatus ?? 'ACTIVE',
        planCode: input.planCode ?? 'ESSENCIAL',
        commercialOwner: input.commercialOwner ?? null,
        implementationOwner: input.implementationOwner ?? null,
        primaryContactName: input.primaryContactName ?? null,
        primaryContactEmail: input.primaryContactEmail ?? null,
        contractEndsAt: toDate(input.contractEndsAt),
        storageLimitMb: input.storageLimitMb ?? null,
        maxBranches: input.maxBranches ?? null,
        maxDocuments: input.maxDocuments ?? null,
        maxForms: input.maxForms ?? null,
        maxIndicators: input.maxIndicators ?? null,
        maxIntegrations: input.maxIntegrations ?? null,
        notes: input.notes ?? null,
      },
      update: {
        ...(input.internalCode !== undefined ? { internalCode: input.internalCode } : {}),
        ...(input.lifecycleStatus !== undefined ? { lifecycleStatus: input.lifecycleStatus } : {}),
        ...(input.planCode !== undefined ? { planCode: input.planCode } : {}),
        ...(input.commercialOwner !== undefined ? { commercialOwner: input.commercialOwner } : {}),
        ...(input.implementationOwner !== undefined ? { implementationOwner: input.implementationOwner } : {}),
        ...(input.primaryContactName !== undefined ? { primaryContactName: input.primaryContactName } : {}),
        ...(input.primaryContactEmail !== undefined ? { primaryContactEmail: input.primaryContactEmail } : {}),
        ...(input.contractEndsAt !== undefined ? { contractEndsAt: toDate(input.contractEndsAt) } : {}),
        ...(input.storageLimitMb !== undefined ? { storageLimitMb: input.storageLimitMb } : {}),
        ...(input.maxBranches !== undefined ? { maxBranches: input.maxBranches } : {}),
        ...(input.maxDocuments !== undefined ? { maxDocuments: input.maxDocuments } : {}),
        ...(input.maxForms !== undefined ? { maxForms: input.maxForms } : {}),
        ...(input.maxIndicators !== undefined ? { maxIndicators: input.maxIndicators } : {}),
        ...(input.maxIntegrations !== undefined ? { maxIntegrations: input.maxIntegrations } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      },
    });
    if (input.planCode) {
      await this.prisma.platformCompanyPlanOverride.create({
        data: {
          companyId,
          planCode: input.planCode,
          field: 'planCode',
          newValue: input.planCode,
          reason: input.notes ?? null,
          changedBy: user.sub,
          changedByEmail: user.email,
        },
      });
    }
    return profile;
  }

  private async nextCompanyCode() {
    const count = await this.prisma.platformCompanyProfile.count();
    return `G360-${String(count + 1).padStart(4, '0')}`;
  }

  /** Falha cedo (antes de qualquer escrita) quando o plano informado não existe. */
  private async assertValidPlanCode(planCode: string) {
    await this.ensurePlans();
    const plan = await this.prisma.platformPlan.findUnique({ where: { code: planCode }, select: { id: true } });
    if (!plan) throw new BadRequestException(`Plano "${planCode}" não existe.`);
  }

  /** Valida/normaliza slug e customDomain reusando a regra compartilhada. */
  private tenantFields(input: { slug?: string | null; customDomain?: string | null }, currentId?: string) {
    return prepareTenantFields(input, {
      slugTaken: async (slug) =>
        !!(await this.prisma.company.findFirst({
          where: { slug, deletedAt: null, ...(currentId ? { NOT: { id: currentId } } : {}) },
          select: { id: true },
        })),
      customDomainTaken: async (domain) =>
        !!(await this.prisma.company.findFirst({
          where: { customDomain: domain, deletedAt: null, ...(currentId ? { NOT: { id: currentId } } : {}) },
          select: { id: true },
        })),
    });
  }

  private serializeCompany(company: Prisma.CompanyGetPayload<object>) {
    return {
      id: company.id,
      name: company.name,
      tradeName: company.tradeName,
      cnpj: company.cnpj,
      slug: company.slug,
      customDomain: company.customDomain,
      logoUrl: company.logoUrl,
      email: company.email,
      phone: company.phone,
      addressLine: company.addressLine,
      city: company.city,
      state: company.state,
      segment: company.segment,
      maxUsers: company.maxUsers,
      notes: company.notes,
      areaAccessEnabled: company.areaAccessEnabled,
      active: company.active,
      status: company.status,
      createdAt: company.createdAt,
      updatedAt: company.updatedAt,
    };
  }

  private async companiesByPlan(liveIds: string[]) {
    const [rows, plans] = await Promise.all([
      this.prisma.platformCompanyProfile.groupBy({
        by: ['planCode'],
        where: { companyId: { in: liveIds } },
        _count: { _all: true },
        orderBy: { planCode: 'asc' },
      }),
      this.prisma.platformPlan.findMany({ where: { deletedAt: null }, select: { code: true, name: true, monthlyPriceCents: true } }),
    ]);
    const planByCode = new Map(plans.map((plan) => [plan.code, plan]));
    return rows
      .map((row) => ({
        planCode: row.planCode ?? 'SEM_PLANO',
        planName: row.planCode ? planByCode.get(row.planCode)?.name ?? row.planCode : 'Sem plano',
        companies: row._count._all,
        monthlyPriceCents: row.planCode ? planByCode.get(row.planCode)?.monthlyPriceCents ?? 0 : 0,
      }))
      .sort((a, b) => b.companies - a.companies || a.planName.localeCompare(b.planName, 'pt-BR'));
  }

  /**
   * Pendências que pedem ação no portal. A tela mostra só as que têm contagem;
   * cada código abre a seção correspondente.
   */
  private async adminAlerts(now: Date, liveIds: string[]) {
    const nextThirty = new Date(now.getTime() + 30 * DAY_MS);
    const [contracts, exceptionCompanies, suspiciousLogins, noAdmin, suspended, migrations, inbox] = await Promise.all([
      this.prisma.platformCompanyProfile.count({ where: { companyId: { in: liveIds }, contractEndsAt: { gte: now, lte: nextThirty } } }),
      this.prisma.platformCompanyModule.findMany({
        where: { companyId: { in: liveIds }, status: { in: BLOCKED_MODULE_STATUSES } },
        distinct: ['companyId'],
        select: { companyId: true },
      }),
      this.prisma.platformAccessLog.count({ where: { result: 'DENIED', createdAt: { gte: new Date(now.getTime() - DAY_MS) } } }),
      this.companiesWithoutAdmin(liveIds),
      this.prisma.company.count({ where: { deletedAt: null, status: CompanyStatus.SUSPENDED } }),
      this.migrationStatus(),
      this.inboxSummary(),
    ]);
    return [
      { code: 'inbox.unread', label: 'Mensagens do site não lidas', count: inbox.unreadContacts },
      { code: 'tickets.open', label: 'Chamados de suporte em aberto', count: inbox.openTickets },
      { code: 'contracts.expiring', label: 'Contratos vencendo em 30 dias', count: contracts },
      { code: 'companies.no_admin', label: 'Empresas sem administrador ativo', count: noAdmin },
      { code: 'companies.suspended', label: 'Empresas suspensas', count: suspended },
      { code: 'modules.exceptions', label: 'Empresas com abas bloqueadas por exceção', count: exceptionCompanies.length },
      { code: 'security.denied', label: 'Acessos negados ao Portal Admin (24 h)', count: suspiciousLogins },
      { code: 'migrations.failed', label: 'Migrations com falha', count: migrations?.failed ?? 0 },
    ];
  }

  private async companiesWithoutAdmin(liveIds: string[]) {
    if (liveIds.length === 0) return 0;
    const withAdmin = await this.prisma.user.groupBy({
      by: ['companyId'],
      where: { companyId: { in: liveIds }, role: { in: ['SUPER_ADMIN', 'COMPANY_ADMIN'] }, deletedAt: null, active: true },
      _count: { _all: true },
    });
    const ids = new Set(withAdmin.map((item) => item.companyId));
    return liveIds.filter((id) => !ids.has(id)).length;
  }

  private async databaseHealth() {
    const started = Date.now();
    try {
      const tableRows = await this.prisma.$queryRaw<Array<{ count: bigint }>>`
        SELECT COUNT(*)::bigint AS count
        FROM information_schema.tables
        WHERE table_schema = 'public'
      `;
      return {
        status: 'ONLINE',
        provider: 'PostgreSQL',
        environment: process.env.NODE_ENV ?? 'development',
        tables: Number(tableRows[0]?.count ?? 0),
        responseMs: Date.now() - started,
      };
    } catch (err) {
      return {
        status: 'ERROR',
        provider: 'PostgreSQL',
        environment: process.env.NODE_ENV ?? 'development',
        tables: 0,
        responseMs: Date.now() - started,
        message: (err as Error).message.split('\n')[0]?.slice(0, 200),
      };
    }
  }

  private async syncCatalogData() {
    await this.ensureModuleCatalog();
    await this.ensurePlans();
    await this.ensureCompanyModuleAssignments();
    await this.ensureEnvironments();
  }

  private ensureModuleCatalog() {
    this.moduleCatalogReady ??= this.syncModuleCatalog().catch((err) => {
      this.moduleCatalogReady = null;
      throw err;
    });
    return this.moduleCatalogReady;
  }

  private async syncModuleCatalog() {
    for (const module of PLATFORM_MODULES) {
      const data = {
        name: module.name,
        description: module.description,
        category: module.category,
        icon: module.icon,
        route: module.route,
        version: module.version,
        dependencies: JSON.stringify(module.dependencies),
        technicalOwner: module.technicalOwner,
        experimental: module.experimental,
        availability: JSON.stringify(['ESSENCIAL', 'PROFISSIONAL', 'CORPORATIVO', 'ENTERPRISE']),
        documentation: module.route ? `docs:${module.route}` : null,
      };
      await this.prisma.platformModuleCatalog.upsert({
        where: { code: module.code },
        create: {
          code: module.code,
          ...data,
        },
        update: data,
      });
    }
  }

  private async ensureCompanyModuleAssignments() {
    await this.ensureModuleCatalog();
    await this.ensurePlans();
    const [companies, modules, assignments] = await Promise.all([
      this.prisma.company.findMany({ where: { deletedAt: null }, select: { id: true } }),
      this.prisma.platformModuleCatalog.findMany({ select: { code: true } }),
      this.prisma.platformCompanyModule.findMany({ select: { companyId: true, moduleCode: true } }),
    ]);
    const existing = new Set(assignments.map((item) => `${item.companyId}:${item.moduleCode}`));
    const rows: Prisma.PlatformCompanyModuleCreateManyInput[] = [];
    for (const company of companies) {
      for (const module of modules) {
        if (existing.has(`${company.id}:${module.code}`)) continue;
        // Registro novo nasce "seguindo o plano" — o acesso efetivo é resolvido
        // na leitura pelo plano atual da empresa (guard/config), não aqui.
        rows.push({
          companyId: company.id,
          moduleCode: module.code,
          status: 'HERDADO_DO_PLANO',
          inheritedFromPlan: true,
          manuallyOverridden: false,
        });
      }
    }
    if (rows.length > 0) {
      await this.prisma.platformCompanyModule.createMany({ data: rows, skipDuplicates: true });
    }
  }

  private ensurePlans() {
    this.plansReady ??= this.syncDefaultPlans().catch((err) => {
      this.plansReady = null;
      throw err;
    });
    return this.plansReady;
  }

  private async syncDefaultPlans() {
    for (const plan of PLATFORM_PLANS) {
      const created = await this.prisma.platformPlan.upsert({
        where: { code: plan.code },
        create: {
          code: plan.code,
          name: plan.name,
          setupPriceCents: plan.setupPriceCents,
          monthlyPriceCents: plan.monthlyPriceCents,
          defaultUsers: plan.defaultUsers,
          defaultBranches: plan.defaultBranches,
          storageLimitMb: plan.storageLimitMb,
          supportLevel: plan.supportLevel,
          sla: plan.sla,
          trialDays: plan.trialDays,
        },
        update: {},
      });
      if (plan.modules.length > 0) {
        await this.prisma.platformPlanModule.createMany({
          data: plan.modules.map((moduleCode) => ({ planId: created.id, moduleCode, included: true })),
          skipDuplicates: true,
        });
      }
    }
  }

  private async syncPlanModules(planId: string, selectedModuleCodes: string[]) {
    const catalogModules = await this.prisma.platformModuleCatalog.findMany({ select: { code: true } });
    const catalogCodes = new Set(catalogModules.map((module) => module.code));
    const includedCodes = new Set(
      selectedModuleCodes
        .map((code) => code.trim())
        .filter((code) => code && catalogCodes.has(code)),
    );
    for (const core of COMPANY_CORE_MODULES) {
      if (catalogCodes.has(core)) includedCodes.add(core);
    }
    await this.prisma.$transaction([
      this.prisma.platformPlanModule.deleteMany({ where: { planId } }),
      this.prisma.platformPlanModule.createMany({
        data: catalogModules.map((module) => ({
          planId,
          moduleCode: module.code,
          included: includedCodes.has(module.code),
        })),
      }),
    ]);
  }

  private ensureEnvironments() {
    this.environmentsReady ??= this.syncEnvironments().catch((err) => {
      this.environmentsReady = null;
      throw err;
    });
    return this.environmentsReady;
  }

  private async syncEnvironments() {
    const envs = [
      { code: 'development', name: 'Desenvolvimento' },
      { code: 'staging', name: 'Homologação' },
      { code: 'production', name: 'Produção' },
    ];
    const version = process.env.APP_VERSION ?? process.env.npm_package_version ?? null;
    for (const env of envs) {
      await this.prisma.platformEnvironment.upsert({
        where: { code: env.code },
        create: { ...env, currentVersion: version },
        // A versão de produção acompanha o que está rodando (APP_VERSION do deploy).
        update: env.code === 'production' && process.env.NODE_ENV === 'production' && version ? { currentVersion: version } : {},
      });
    }
  }
}

/** Membros da aba ainda ativos no escopo do produto. */
function activeMembers(members: string[]) {
  return members.filter(isProductModuleActive);
}

function toDate(value: unknown): Date | null {
  if (!value || typeof value !== 'string') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function stringOrNull(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  return String(value);
}

function parseCompanyStatus(value?: string | null) {
  if (value === 'SUSPENDED') return CompanyStatus.SUSPENDED;
  if (value === 'INACTIVE') return CompanyStatus.INACTIVE;
  return CompanyStatus.ACTIVE;
}

function numberOrNull(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function numberOrZero(value: unknown): number {
  return numberOrNull(value) ?? 0;
}

function moduleCodeArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String(item)).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}
