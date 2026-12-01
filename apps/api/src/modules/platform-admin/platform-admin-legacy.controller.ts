import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Header, Inject, NotFoundException, Optional, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { Request } from 'express';
import { Prisma, UserRoleEnum } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthPayload } from '../auth/auth.types';
import { Public } from '../auth/public.decorator';
import { AdminService } from '../admin/admin.service';
import { AccessAdminService } from '../access/access-admin.service';
import { OverviewService } from '../database-admin/services/overview.service';
import { SchemaInspectionService } from '../database-admin/services/schema-inspection.service';
import { BackupService } from '../database-admin/services/backup.service';
import { RecordManagementService } from '../database-admin/services/record-management.service';
import { QueryExecutionService } from '../database-admin/services/query-execution.service';
import { StructureService } from '../database-admin/services/structure.service';
import { ExportService, ExportFormat } from '../database-admin/services/export.service';
import { ImportService, ImportFormat, ImportStrategy } from '../database-admin/services/import.service';
import { DbAdminAuditService } from '../database-admin/services/db-admin-audit.service';
import { PostgreSQLAdapter } from '../database-admin/adapters/postgresql.adapter';
import { getTableCatalogEntry } from '../database-admin/table-catalog';
import { quoteIdent } from '../database-admin/util/identifier.util';
import { DB_ADMIN_LIMITS } from '../database-admin/database-admin.constants';
import type { FilterCondition } from '../database-admin/util/where-builder';
import { HelpService } from '../help/help.service';
import { ExternalIntegrationService } from '../integrations/external-integration.service';
import { OrgNodesService } from '../orgnodes/orgnodes.service';
import { PortalOverviewService } from '../portal-admin/services/portal-overview.service';
import { RegistryService } from '../portal-admin/services/registry.service';
import { FeatureFlagService } from '../portal-admin/services/feature-flag.service';
import { PortalAuditService } from '../portal-admin/services/portal-audit.service';
import { NavigationService } from '../portal-admin/services/navigation.service';
import { ScopeService } from '../portal-admin/services/scope.service';
import { MaintenanceService } from '../portal-admin/services/maintenance.service';
import { ParameterService } from '../portal-admin/services/parameter.service';
import { IntegrationService } from '../portal-admin/services/integration.service';
import { AnnouncementService } from '../portal-admin/services/announcement.service';
import { SnapshotService } from '../portal-admin/services/snapshot.service';
import { PortalDiagnosticsService } from '../portal-admin/services/portal-diagnostics.service';
import { PermissionViewService } from '../portal-admin/services/permission-view.service';
import { PrizeConnectorsService, UpsertConnectorDto } from '../prize/prize-connectors.service';
import { LgpdService } from '../lgpd/lgpd.service';
import { UpsertDataIncidentDto, UpsertProcessingRecordDto, UpsertSubprocessorDto } from '../lgpd/lgpd.dto';
import { PlatformAdminRequired } from './decorators/platform-permissions.decorator';
import { CurrentPlatformAdmin } from './decorators/current-platform-admin.decorator';
import { PlatformAdminIdentity } from './platform-admin.types';

function asAuthPayload(user: PlatformAdminIdentity, companyId = ''): AuthPayload {
  // `platformAdmin` avisa a auditoria de domínio que o autor não é usuário da
  // empresa (gravar sem o vínculo e guardar quem foi).
  const payload: AuthPayload & { platformAdmin: true } = {
    sub: user.sub,
    email: user.email,
    name: user.name,
    role: UserRoleEnum.SUPER_ADMIN,
    companyId,
    homeCompanyId: companyId,
    platformAdmin: true,
  };
  return payload;
}

function requestMeta(req: Request) {
  return { ip: req.ip ?? null, userAgent: req.headers['user-agent'] ?? null };
}

function requestedCompanyId(req?: Request) {
  const raw = req?.headers['x-platform-company-id'];
  if (Array.isArray(raw)) return raw[0];
  return raw ? String(raw) : null;
}

async function resolveCompanyId(prisma: PrismaService, req?: Request, preferredCompanyId?: string | null) {
  const requested = preferredCompanyId || requestedCompanyId(req);
  if (requested) {
    const found = await prisma.company.findFirst({ where: { id: String(requested), deletedAt: null }, select: { id: true } });
    if (found) return found.id;
  }
  const first = await prisma.company.findFirst({ where: { deletedAt: null }, orderBy: { name: 'asc' }, select: { id: true } });
  return first?.id ?? '';
}

async function asScopedAuth(prisma: PrismaService, user: PlatformAdminIdentity, req?: Request, preferredCompanyId?: string | null) {
  return asAuthPayload(user, await resolveCompanyId(prisma, req, preferredCompanyId));
}

/**
 * Gravações não podem cair na "primeira empresa" quando o contexto se perde:
 * exigem a empresa selecionada no Portal Admin (cabeçalho) ou um id explícito.
 */
async function resolveStrictCompanyId(prisma: PrismaService, req?: Request, preferredCompanyId?: string | null) {
  const requested = preferredCompanyId || requestedCompanyId(req);
  if (!requested) throw new BadRequestException('Selecione uma empresa no Portal Admin antes de alterar dados.');
  const found = await prisma.company.findFirst({ where: { id: String(requested), deletedAt: null }, select: { id: true } });
  if (!found) throw new BadRequestException('Empresa selecionada não encontrada.');
  return found.id;
}

async function asStrictScopedAuth(prisma: PrismaService, user: PlatformAdminIdentity, req?: Request, preferredCompanyId?: string | null) {
  return asAuthPayload(user, await resolveStrictCompanyId(prisma, req, preferredCompanyId));
}

const COMPANY_READ = 'platform.companies.view';
const COMPANY_WRITE = 'platform.companies.edit';
const USERS_READ = 'platform.users.view';
const USERS_WRITE = 'platform.users.manage';
const INTEGRATIONS = 'platform.integrations.manage';
const PORTAL_READ = 'platform.modules.view';
const PORTAL_WRITE = 'platform.portal.manage';

async function asRequiredDatabaseAuth(prisma: PrismaService, user: PlatformAdminIdentity, req: Request) {
  const companyId = requestedCompanyId(req);
  if (!companyId) throw new BadRequestException('Selecione uma empresa antes de acessar o banco de dados.');
  const company = await prisma.company.findFirst({ where: { id: companyId, deletedAt: null }, select: { id: true } });
  if (!company) throw new BadRequestException('Empresa selecionada não encontrada.');
  return asAuthPayload(user, company.id);
}

function companyAuditWhere(
  companyId: string,
  filters: { entity?: string; action?: string; module?: string; userId?: string; q?: string; from?: string; to?: string },
): Prisma.AuditLogWhereInput {
  return {
    companyId,
    ...(filters.entity ? { entity: filters.entity } : {}),
    ...(filters.action ? { action: filters.action } : {}),
    ...(filters.module ? { module: filters.module } : {}),
    ...(filters.userId ? { userId: filters.userId } : {}),
    ...(filters.from || filters.to
      ? {
          createdAt: {
            ...(filters.from ? { gte: new Date(filters.from) } : {}),
            ...(filters.to ? { lte: new Date(filters.to) } : {}),
          },
        }
      : {}),
    ...(filters.q
      ? {
          OR: [
            { entity: { contains: filters.q, mode: Prisma.QueryMode.insensitive } },
            { module: { contains: filters.q, mode: Prisma.QueryMode.insensitive } },
            { action: { contains: filters.q, mode: Prisma.QueryMode.insensitive } },
            { recordLabel: { contains: filters.q, mode: Prisma.QueryMode.insensitive } },
            { payload: { contains: filters.q, mode: Prisma.QueryMode.insensitive } },
            { beforeValue: { contains: filters.q, mode: Prisma.QueryMode.insensitive } },
            { afterValue: { contains: filters.q, mode: Prisma.QueryMode.insensitive } },
          ],
        }
      : {}),
  };
}

function csvAuditValue(value: string) {
  return `"${String(value).replace(/"/g, '""')}"`;
}

@Public()
@Controller('platform-admin/admin')
@PlatformAdminRequired(COMPANY_READ)
export class PlatformAdminLegacySettingsController {
  constructor(
    private readonly admin: AdminService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('bootstrap')
  async bootstrap(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    return this.admin.bootstrap(await this.auth(user, req));
  }

  @Get('permissions')
  permissions() {
    return this.admin.listPermissions();
  }

  @Post('companies')
  @PlatformAdminRequired('platform.companies.create')
  async createCompany(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Body() body: any) {
    return this.admin.createCompany(await this.auth(user, req, body?.companyId), body);
  }

  @Patch('companies/:id')
  @PlatformAdminRequired(COMPANY_WRITE)
  async updateCompany(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string, @Body() body: any) {
    return this.admin.updateCompany(await this.strictAuth(user, req, id), id, body);
  }

  @Delete('companies/:id')
  @PlatformAdminRequired('platform.companies.suspend')
  async removeCompany(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string) {
    return this.admin.removeCompany(await this.strictAuth(user, req, id), id);
  }

  @Post('branches')
  @PlatformAdminRequired(COMPANY_WRITE)
  async createBranch(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Body() body: any) {
    return this.admin.createBranch(await this.strictAuth(user, req, body?.companyId), body);
  }

  @Patch('branches/:id')
  @PlatformAdminRequired(COMPANY_WRITE)
  async updateBranch(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string, @Body() body: any) {
    return this.admin.updateBranch(await this.strictAuth(user, req), id, body);
  }

  @Delete('branches/:id')
  @PlatformAdminRequired(COMPANY_WRITE)
  async removeBranch(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string) {
    return this.admin.removeBranch(await this.strictAuth(user, req), id);
  }

  @Post('parameters/categories')
  @PlatformAdminRequired(COMPANY_WRITE)
  async createCategory(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Body() body: any) {
    return this.admin.createCategory(await this.strictAuth(user, req), body);
  }

  @Patch('parameters/categories/:id')
  @PlatformAdminRequired(COMPANY_WRITE)
  async updateCategory(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string, @Body() body: any) {
    return this.admin.updateCategory(await this.strictAuth(user, req), id, body);
  }

  @Delete('parameters/categories/:id')
  @PlatformAdminRequired(COMPANY_WRITE)
  async removeCategory(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string) {
    return this.admin.removeCategory(await this.strictAuth(user, req), id);
  }

  @Post('parameters/items')
  @PlatformAdminRequired(COMPANY_WRITE)
  async createItem(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Body() body: any) {
    return this.admin.createItem(await this.strictAuth(user, req), body);
  }

  @Patch('parameters/items/:id')
  @PlatformAdminRequired(COMPANY_WRITE)
  async updateItem(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string, @Body() body: any) {
    return this.admin.updateItem(await this.strictAuth(user, req), id, body);
  }

  @Delete('parameters/items/:id')
  @PlatformAdminRequired(COMPANY_WRITE)
  async removeItem(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string) {
    return this.admin.removeItem(await this.strictAuth(user, req), id);
  }

  @Post('security/profiles')
  @PlatformAdminRequired(USERS_WRITE)
  async createProfile(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Body() body: any) {
    return this.admin.createProfile(await this.strictAuth(user, req, body?.companyId), body);
  }

  @Patch('security/profiles/:id')
  @PlatformAdminRequired(USERS_WRITE)
  async updateProfile(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string, @Body() body: any) {
    return this.admin.updateProfile(await this.strictAuth(user, req), id, body);
  }

  @Patch('security/profiles/:id/permissions')
  @PlatformAdminRequired(USERS_WRITE)
  async setProfilePermissions(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string, @Body() body: { permissionKeys: string[] }) {
    return this.admin.setProfilePermissions(await this.strictAuth(user, req), id, body?.permissionKeys ?? []);
  }

  @Delete('security/profiles/:id')
  @PlatformAdminRequired(USERS_WRITE)
  async removeProfile(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string) {
    return this.admin.removeProfile(await this.strictAuth(user, req), id);
  }

  @Put('system/settings')
  @PlatformAdminRequired(COMPANY_WRITE)
  async upsertSetting(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Body() body: any) {
    return this.admin.upsertSetting(await this.strictAuth(user, req, body?.companyId), body);
  }

  private auth(user: PlatformAdminIdentity, req?: Request, preferredCompanyId?: string | null) {
    return asScopedAuth(this.prisma, user, req, preferredCompanyId);
  }

  private strictAuth(user: PlatformAdminIdentity, req?: Request, preferredCompanyId?: string | null) {
    return asStrictScopedAuth(this.prisma, user, req, preferredCompanyId);
  }
}

@Public()
@Controller('platform-admin/access')
@PlatformAdminRequired(USERS_READ)
export class PlatformAdminLegacyAccessController {
  constructor(
    private readonly access: AccessAdminService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('modules')
  modules() {
    return this.access.modules();
  }

  @Get('areas')
  async areas(@Req() req: Request) {
    return this.access.areas(await resolveCompanyId(this.prisma, req));
  }

  @Get('users/:userId/areas')
  async userAreas(@Req() req: Request, @Param('userId') userId: string) {
    return this.access.userAreas(await resolveCompanyId(this.prisma, req), userId);
  }

  @Post('users/:userId/areas')
  @PlatformAdminRequired(USERS_WRITE)
  async addAssignment(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('userId') userId: string, @Body() body: any) {
    const auth = await asStrictScopedAuth(this.prisma, user, req);
    return this.access.addAssignment(auth, auth.companyId, userId, body);
  }

  @Delete('users/:userId/areas/:orgNodeId')
  @PlatformAdminRequired(USERS_WRITE)
  async removeAssignment(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('userId') userId: string, @Param('orgNodeId') orgNodeId: string) {
    const auth = await asStrictScopedAuth(this.prisma, user, req);
    return this.access.removeAssignment(auth, auth.companyId, userId, orgNodeId);
  }

  @Patch('users/:userId/primary-area')
  @PlatformAdminRequired(USERS_WRITE)
  async setPrimaryArea(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('userId') userId: string, @Body() body: { orgNodeId: string }) {
    const auth = await asStrictScopedAuth(this.prisma, user, req);
    return this.access.setPrimaryArea(auth, auth.companyId, userId, body?.orgNodeId);
  }

  @Get('matrix')
  async matrix(@Req() req: Request) {
    return this.access.matrix(await resolveCompanyId(this.prisma, req));
  }

  @Post('matrix')
  @PlatformAdminRequired(USERS_WRITE)
  async upsertRule(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Body() body: any) {
    const auth = await asStrictScopedAuth(this.prisma, user, req);
    return this.access.upsertRule(auth, auth.companyId, body);
  }

  @Delete('matrix/:id')
  @PlatformAdminRequired(USERS_WRITE)
  async removeRule(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string) {
    const auth = await asStrictScopedAuth(this.prisma, user, req);
    return this.access.removeRule(auth, auth.companyId, id);
  }

  @Get('exceptions')
  async exceptions(@Req() req: Request, @Query('userId') userId?: string) {
    return this.access.exceptions(await resolveCompanyId(this.prisma, req), userId || undefined);
  }

  @Post('exceptions')
  @PlatformAdminRequired(USERS_WRITE)
  async createException(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Body() body: any) {
    const auth = await asStrictScopedAuth(this.prisma, user, req);
    return this.access.createException(auth, auth.companyId, body);
  }

  @Delete('exceptions/:id')
  @PlatformAdminRequired(USERS_WRITE)
  async removeException(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string) {
    const auth = await asStrictScopedAuth(this.prisma, user, req);
    return this.access.removeException(auth, auth.companyId, id);
  }

  @Get('simulate/:userId')
  async simulate(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('userId') userId: string) {
    // Simula só usuários da empresa selecionada, como no sistema da empresa.
    return this.access.simulate(userId, await asStrictScopedAuth(this.prisma, user, req));
  }
}

@Public()
@Controller('platform-admin/orgnodes')
@PlatformAdminRequired(COMPANY_READ)
export class PlatformAdminLegacyOrgNodesController {
  constructor(
    private readonly orgNodes: OrgNodesService,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  async list(@Req() req: Request) {
    return this.orgNodes.listFlat(await resolveCompanyId(this.prisma, req));
  }

  @Get('tree')
  async tree(@Req() req: Request) {
    return this.orgNodes.tree(await resolveCompanyId(this.prisma, req));
  }

  @Post()
  @PlatformAdminRequired(COMPANY_WRITE)
  async create(@Req() req: Request, @Body() body: any) {
    const companyId = await resolveStrictCompanyId(this.prisma, req, body?.companyId);
    return this.orgNodes.create(body, companyId);
  }

  @Patch(':id')
  @PlatformAdminRequired(COMPANY_WRITE)
  async update(@Req() req: Request, @Param('id') id: string, @Body() body: any) {
    return this.orgNodes.update(id, body, await resolveStrictCompanyId(this.prisma, req));
  }

  @Patch(':id/move')
  @PlatformAdminRequired(COMPANY_WRITE)
  async move(@Req() req: Request, @Param('id') id: string, @Body() body: { parentId?: string | null }) {
    return this.orgNodes.move(id, await resolveStrictCompanyId(this.prisma, req), body?.parentId ?? null);
  }

  @Delete(':id')
  @PlatformAdminRequired(COMPANY_WRITE)
  async remove(@Req() req: Request, @Param('id') id: string) {
    return this.orgNodes.remove(id, await resolveStrictCompanyId(this.prisma, req));
  }
}

@Public()
@Controller('platform-admin/company-audit')
@PlatformAdminRequired('platform.audit_logs.view')
export class PlatformAdminLegacyCompanyAuditController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(
    @Req() req: Request,
    @Query('entity') entity?: string,
    @Query('action') action?: string,
    @Query('module') module?: string,
    @Query('userId') userId?: string,
    @Query('q') q?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('limit') limit?: string,
  ) {
    return this.prisma.auditLog.findMany({
      where: companyAuditWhere(await resolveCompanyId(this.prisma, req), { entity, action, module, userId, q, from, to }),
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: 'desc' },
      take: limit ? parseInt(limit, 10) : 500,
    });
  }

  @Get('exports/csv')
  @Header('content-type', 'text/csv; charset=utf-8')
  @Header('content-disposition', 'attachment; filename="auditoria-empresa.csv"')
  async exportCsv(@Req() req: Request, @Query('limit') limit?: string) {
    const rows = await this.prisma.auditLog.findMany({
      where: { companyId: await resolveCompanyId(this.prisma, req) },
      include: { user: { select: { name: true, email: true } } },
      orderBy: { createdAt: 'desc' },
      take: limit ? parseInt(limit, 10) : 1000,
    });
    const header = ['data_hora', 'usuario', 'email', 'acao', 'modulo', 'entidade', 'registro', 'resultado', 'ip'];
    return [
      header.join(';'),
      ...rows.map((row) =>
        [
          row.createdAt.toISOString(),
          row.user?.name ?? '',
          row.user?.email ?? '',
          row.action,
          row.module ?? '',
          row.entity,
          row.entityId ?? '',
          row.result ?? '',
          row.ip ?? '',
        ].map(csvAuditValue).join(';'),
      ),
    ].join('\n');
  }
}

@Public()
@Controller('platform-admin/integrations/external')
@PlatformAdminRequired(INTEGRATIONS)
export class PlatformAdminLegacyExternalIntegrationsController {
  constructor(
    private readonly integrations: ExternalIntegrationService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('keys')
  async listApiKeys(@Req() req: Request) {
    return this.integrations.listApiKeys(await resolveCompanyId(this.prisma, req));
  }

  @Post('keys')
  async createApiKey(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Body() body: any) {
    return this.integrations.createApiKey(await asStrictScopedAuth(this.prisma, user, req), body);
  }

  @Delete('keys/:id')
  async revokeApiKey(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string) {
    return this.integrations.revokeApiKey(await asStrictScopedAuth(this.prisma, user, req), id);
  }

  @Get()
  async list(@Req() req: Request) {
    return this.integrations.listConnectors(await resolveCompanyId(this.prisma, req));
  }

  @Post()
  async create(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Body() body: any) {
    return this.integrations.createConnector(await asStrictScopedAuth(this.prisma, user, req), body);
  }

  @Get(':id')
  async get(@Req() req: Request, @Param('id') id: string) {
    return this.integrations.getConnector(await resolveCompanyId(this.prisma, req), id);
  }

  @Patch(':id')
  async update(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string, @Body() body: any) {
    return this.integrations.updateConnector(await asStrictScopedAuth(this.prisma, user, req), id, body);
  }

  @Delete(':id')
  async remove(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string) {
    return this.integrations.removeConnector(await asStrictScopedAuth(this.prisma, user, req), id);
  }

  @Post(':id/test')
  async test(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string) {
    return this.integrations.testConnector(await asStrictScopedAuth(this.prisma, user, req), id);
  }

  @Post(':id/run')
  async run(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string, @Body() body: { operation: string }) {
    return this.integrations.runConnector(await asStrictScopedAuth(this.prisma, user, req), id, body?.operation);
  }

  @Get(':id/logs')
  async logs(@Req() req: Request, @Param('id') id: string) {
    return this.integrations.listLogs(await resolveCompanyId(this.prisma, req), id);
  }
}

@Public()
@Controller('platform-admin/prize/eligible')
@PlatformAdminRequired(INTEGRATIONS)
export class PlatformAdminLegacyPrizeEligibleController {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject('parked.prize.connectors') private readonly connectorsService?: PrizeConnectorsService,
  ) {}

  /** Gestão de Prêmio suspensa: o escopo do produto já devolve 404 nestas rotas. */
  private get connectors(): PrizeConnectorsService {
    if (!this.connectorsService) throw new NotFoundException('Módulo aguardando reativação.');
    return this.connectorsService;
  }

  @Get('connectors')
  async listConnectors(@Req() req: Request) {
    return this.connectors.list(await resolveCompanyId(this.prisma, req));
  }

  @Post('connectors')
  async createConnector(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Body() body: UpsertConnectorDto) {
    return this.connectors.upsert(await asStrictScopedAuth(this.prisma, user, req), null, body);
  }

  @Patch('connectors/:id')
  async updateConnector(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string, @Body() body: UpsertConnectorDto) {
    return this.connectors.upsert(await asStrictScopedAuth(this.prisma, user, req), id, body);
  }

  @Delete('connectors/:id')
  async removeConnector(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string) {
    return this.connectors.remove(await asStrictScopedAuth(this.prisma, user, req), id);
  }

  @Post('connectors/:id/test')
  async testConnector(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string) {
    return this.connectors.test(await asStrictScopedAuth(this.prisma, user, req), id);
  }

  @Get('jobs')
  async jobs(@Req() req: Request, @Query('kind') kind?: string, @Query('competenceId') competenceId?: string) {
    return this.connectors.listJobs(await resolveCompanyId(this.prisma, req), kind, competenceId);
  }
}

@Public()
@Controller('platform-admin/lgpd')
@PlatformAdminRequired(COMPANY_READ)
export class PlatformAdminLegacyLgpdController {
  constructor(
    private readonly lgpd: LgpdService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('overview')
  async overview(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    return this.lgpd.overview(await asScopedAuth(this.prisma, user, req));
  }

  @Get('processing-records')
  async listRecords(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    return this.lgpd.listProcessingRecords(await asScopedAuth(this.prisma, user, req));
  }

  @Post('processing-records')
  @PlatformAdminRequired(COMPANY_WRITE)
  async createRecord(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Body() dto: UpsertProcessingRecordDto) {
    return this.lgpd.createProcessingRecord(await asStrictScopedAuth(this.prisma, user, req), dto);
  }

  @Patch('processing-records/:id')
  @PlatformAdminRequired(COMPANY_WRITE)
  async updateRecord(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string, @Body() dto: UpsertProcessingRecordDto) {
    return this.lgpd.updateProcessingRecord(await asStrictScopedAuth(this.prisma, user, req), id, dto);
  }

  @Delete('processing-records/:id')
  @PlatformAdminRequired(COMPANY_WRITE)
  async removeRecord(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string) {
    return this.lgpd.removeProcessingRecord(await asStrictScopedAuth(this.prisma, user, req), id);
  }

  @Get('subprocessors')
  async listSubprocessors(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    return this.lgpd.listSubprocessors(await asScopedAuth(this.prisma, user, req));
  }

  @Post('subprocessors')
  @PlatformAdminRequired(COMPANY_WRITE)
  async createSubprocessor(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Body() dto: UpsertSubprocessorDto) {
    return this.lgpd.createSubprocessor(await asStrictScopedAuth(this.prisma, user, req), dto);
  }

  @Patch('subprocessors/:id')
  @PlatformAdminRequired(COMPANY_WRITE)
  async updateSubprocessor(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string, @Body() dto: UpsertSubprocessorDto) {
    return this.lgpd.updateSubprocessor(await asStrictScopedAuth(this.prisma, user, req), id, dto);
  }

  @Delete('subprocessors/:id')
  @PlatformAdminRequired(COMPANY_WRITE)
  async removeSubprocessor(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string) {
    return this.lgpd.removeSubprocessor(await asStrictScopedAuth(this.prisma, user, req), id);
  }

  @Get('incidents')
  async listIncidents(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    return this.lgpd.listIncidents(await asScopedAuth(this.prisma, user, req));
  }

  @Post('incidents')
  @PlatformAdminRequired(COMPANY_WRITE)
  async createIncident(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Body() dto: UpsertDataIncidentDto) {
    return this.lgpd.createIncident(await asStrictScopedAuth(this.prisma, user, req), dto);
  }

  @Patch('incidents/:id')
  @PlatformAdminRequired(COMPANY_WRITE)
  async updateIncident(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string, @Body() dto: UpsertDataIncidentDto) {
    return this.lgpd.updateIncident(await asStrictScopedAuth(this.prisma, user, req), id, dto);
  }

  @Delete('incidents/:id')
  @PlatformAdminRequired(COMPANY_WRITE)
  async removeIncident(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string) {
    return this.lgpd.removeIncident(await asStrictScopedAuth(this.prisma, user, req), id);
  }
}

@Public()
@Controller('platform-admin/admin/help')
@PlatformAdminRequired(PORTAL_READ)
export class PlatformAdminLegacyHelpController {
  constructor(
    private readonly help: HelpService,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  content() {
    return this.help.adminContent();
  }

  @Post('categories')
  @PlatformAdminRequired(PORTAL_WRITE)
  async upsertCategory(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Body() body: Record<string, unknown>) {
    return this.help.upsertCategory(body, await asScopedAuth(this.prisma, user, req));
  }

  @Put('categories/:id')
  @PlatformAdminRequired(PORTAL_WRITE)
  async updateCategory(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.help.upsertCategory({ ...body, id }, await asScopedAuth(this.prisma, user, req));
  }

  @Post('articles')
  @PlatformAdminRequired(PORTAL_WRITE)
  async upsertArticle(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Body() body: Record<string, unknown>) {
    return this.help.upsertArticle(body, await asScopedAuth(this.prisma, user, req));
  }

  @Put('articles/:id')
  @PlatformAdminRequired(PORTAL_WRITE)
  async updateArticle(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.help.upsertArticle({ ...body, id }, await asScopedAuth(this.prisma, user, req));
  }

  @Post('articles/:id/status')
  @PlatformAdminRequired(PORTAL_WRITE)
  async setStatus(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Param('id') id: string, @Body() body: { status?: string }) {
    return this.help.setArticleStatus(id, body?.status ?? 'PUBLISHED', await asScopedAuth(this.prisma, user, req));
  }
}

@Public()
@Controller('platform-admin/admin/database')
@PlatformAdminRequired('platform.database.read')
export class PlatformAdminLegacyDatabaseController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly overview: OverviewService,
    private readonly schema: SchemaInspectionService,
    private readonly backup: BackupService,
    private readonly records: RecordManagementService,
    private readonly query: QueryExecutionService,
    private readonly structure: StructureService,
    private readonly exporter: ExportService,
    private readonly importer: ImportService,
    private readonly audit: DbAdminAuditService,
    private readonly pg: PostgreSQLAdapter,
  ) {}

  @Get('overview')
  async getOverview(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    const auth = await asRequiredDatabaseAuth(this.prisma, user, req);
    return this.overview.getOverview(auth.companyId);
  }

  @Get('tables')
  async listTables(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    const auth = await asRequiredDatabaseAuth(this.prisma, user, req);
    return this.schema.listCompanyScopedTables(auth.companyId);
  }

  @Get('tables/:table/schema')
  async getTableSchema(@Param('table') table: string, @CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    await asRequiredDatabaseAuth(this.prisma, user, req);
    await this.schema.assertCompanyScopedTable(table);
    const [columns, constraints, indexes] = await Promise.all([
      this.schema.getColumns(table),
      this.schema.getConstraints(table),
      this.schema.getIndexes(table),
    ]);
    return { table, catalog: getTableCatalogEntry(table), columns, constraints, indexes };
  }

  @Get('schema')
  async getSchema(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    const auth = await asRequiredDatabaseAuth(this.prisma, user, req);
    const [tables, relationships] = await Promise.all([
      this.schema.listCompanyScopedTables(auth.companyId),
      this.schema.getCompanyScopedRelationships(),
    ]);
    return { tables, relationships };
  }

  @Get('relationships')
  async getRelationships(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    await asRequiredDatabaseAuth(this.prisma, user, req);
    return this.schema.getCompanyScopedRelationships();
  }

  @Get('indexes')
  async getIndexes(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Query('table') table?: string) {
    await asRequiredDatabaseAuth(this.prisma, user, req);
    return this.schema.getCompanyScopedIndexes(table || undefined);
  }

  @Get('diagnostics')
  @PlatformAdminRequired('platform.database.health')
  getDiagnostics() {
    throw new ForbiddenException('Diagnóstico global indisponível no escopo empresarial.');
  }

  @Post('diagnostics/run')
  @PlatformAdminRequired('platform.database.health')
  runDiagnostics() {
    throw new ForbiddenException('Diagnóstico global indisponível no escopo empresarial.');
  }

  @Get('settings')
  getSettings() {
    throw new ForbiddenException('Configurações globais indisponíveis no escopo empresarial.');
  }

  @Put('settings')
  @PlatformAdminRequired('platform.environments.manage')
  setSettings(@Body() body: { key: string; value: string }, @CurrentPlatformAdmin() user: PlatformAdminIdentity) {
    void body;
    void user;
    throw new ForbiddenException('Configurações globais indisponíveis no escopo empresarial.');
  }

  @Get('audit')
  async listAudit(
    @CurrentPlatformAdmin() user: PlatformAdminIdentity,
    @Req() req: Request,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('userId') userId?: string,
    @Query('submenu') submenu?: string,
    @Query('action') action?: string,
    @Query('result') result?: string,
    @Query('targetTable') targetTable?: string,
    @Query('q') q?: string,
    @Query('skip') skip?: string,
    @Query('take') take?: string,
  ) {
    const auth = await asRequiredDatabaseAuth(this.prisma, user, req);
    return this.audit.list({ companyId: auth.companyId, from, to, userId, submenu, action, result, targetTable, q, skip: skip ? parseInt(skip, 10) : undefined, take: take ? parseInt(take, 10) : undefined });
  }

  @Post('query/validate')
  validateQuery(@Body() body: { sql: string }) {
    return this.query.validate(body?.sql ?? '');
  }

  @Post('query/execute')
  @PlatformAdminRequired('platform.database.restore_request')
  executeQuery(@Body() body: { sql: string; mode?: 'safe' | 'advanced'; confirmationPhrase?: string }, @CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    void body;
    void user;
    void req;
    throw new ForbiddenException('Editor SQL livre desativado para garantir o escopo por empresa.');
  }

  @Post('query/explain')
  explainQuery(@Body() body: { sql: string }) {
    void body;
    throw new ForbiddenException('Editor SQL livre desativado para garantir o escopo por empresa.');
  }

  @Get('query/history')
  queryHistory(@CurrentPlatformAdmin() user: PlatformAdminIdentity) {
    void user;
    throw new ForbiddenException('Histórico SQL indisponível no escopo empresarial.');
  }

  @Get('query/favorites')
  queryFavorites(@CurrentPlatformAdmin() user: PlatformAdminIdentity) {
    void user;
    throw new ForbiddenException('Consultas SQL indisponíveis no escopo empresarial.');
  }

  @Post('query/favorites')
  @PlatformAdminRequired('platform.database.read')
  saveQueryFavorite(@Body() body: { name: string; sql: string }, @CurrentPlatformAdmin() user: PlatformAdminIdentity) {
    void body;
    void user;
    throw new ForbiddenException('Consultas SQL indisponíveis no escopo empresarial.');
  }

  @Delete('query/favorites/:id')
  @PlatformAdminRequired('platform.database.read')
  deleteQueryFavorite(@Param('id') id: string, @CurrentPlatformAdmin() user: PlatformAdminIdentity) {
    void id;
    void user;
    throw new ForbiddenException('Consultas SQL indisponíveis no escopo empresarial.');
  }

  @Post('structure/preview')
  previewStructure(@Body() body: { operation: string; params: Record<string, unknown> }) {
    return this.structure.plan(body?.operation, body?.params ?? {});
  }

  @Post('structure/execute')
  @PlatformAdminRequired('platform.database.restore_request')
  executeStructure(@Body() body: { operation: string; params: Record<string, unknown>; confirmationPhrase?: string }, @CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    void body;
    void user;
    void req;
    throw new ForbiddenException('Alterações estruturais desativadas no escopo empresarial.');
  }

  @Get('tables/:table/rows')
  async listRows(@Param('table') table: string, @CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request, @Query('page') page?: string, @Query('pageSize') pageSize?: string, @Query('sort') sort?: string, @Query('dir') dir?: string, @Query('search') search?: string, @Query('filters') filters?: string) {
    let parsedFilters: FilterCondition[] = [];
    if (filters) {
      try {
        const arr = JSON.parse(filters);
        if (Array.isArray(arr)) parsedFilters = arr;
      } catch {
        parsedFilters = [];
      }
    }
    const auth = await asRequiredDatabaseAuth(this.prisma, user, req);
    return this.records.getRows(table, {
      page: page ? parseInt(page, 10) : undefined,
      pageSize: pageSize ? parseInt(pageSize, 10) : undefined,
      sort,
      dir: dir === 'desc' ? 'desc' : 'asc',
      search,
      filters: parsedFilters,
    }, auth.companyId);
  }

  @Post('tables/:table/rows')
  @PlatformAdminRequired('platform.database.restore_request')
  async createRow(@Param('table') table: string, @Body() body: { values: Record<string, unknown> }, @CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    return this.records.insert(table, body?.values ?? {}, await asRequiredDatabaseAuth(this.prisma, user, req), requestMeta(req));
  }

  @Patch('tables/:table/rows')
  @PlatformAdminRequired('platform.database.restore_request')
  async updateRow(@Param('table') table: string, @Body() body: { key: Record<string, unknown>; values: Record<string, unknown> }, @CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    return this.records.update(table, body?.key ?? {}, body?.values ?? {}, await asRequiredDatabaseAuth(this.prisma, user, req), requestMeta(req));
  }

  @Post('tables/:table/rows/delete')
  @PlatformAdminRequired('platform.database.restore_request')
  async deleteRows(@Param('table') table: string, @Body() body: { keys: Record<string, unknown>[] }, @CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    return this.records.deleteRows(table, body?.keys ?? [], await asRequiredDatabaseAuth(this.prisma, user, req), requestMeta(req));
  }

  @Post('export')
  @PlatformAdminRequired('platform.database.read')
  async exportData(@Body() body: { table?: string; sql?: string; format: ExportFormat }, @CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    const auth = await asRequiredDatabaseAuth(this.prisma, user, req);
    if (body?.sql) return this.exporter.exportQuery(body.sql, body.format, auth, requestMeta(req));
    return this.exporter.exportTable(String(body?.table), body?.format ?? 'csv', auth, requestMeta(req));
  }

  @Post('import/preview')
  async previewImport(@Body() body: { table: string; format: ImportFormat; content: string }, @CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    const auth = await asRequiredDatabaseAuth(this.prisma, user, req);
    return this.importer.preview(body?.table, body?.format ?? 'csv', body?.content ?? '', auth.companyId);
  }

  @Post('import/commit')
  @PlatformAdminRequired('platform.database.restore_request')
  async commitImport(@Body() body: { table: string; format: ImportFormat; content: string; mapping?: Record<string, string>; strategy: ImportStrategy; keyColumns?: string[] }, @CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    return this.importer.commit(body?.table, body?.format ?? 'csv', body?.content ?? '', body?.mapping ?? {}, body?.strategy ?? 'insert', body?.keyColumns ?? [], await asRequiredDatabaseAuth(this.prisma, user, req), requestMeta(req));
  }

  @Get('backups')
  @PlatformAdminRequired('platform.database.backup')
  async listBackups(@CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    const auth = await asRequiredDatabaseAuth(this.prisma, user, req);
    return this.backup.list(auth.companyId);
  }

  @Post('backups')
  @PlatformAdminRequired('platform.database.backup')
  async createBackup(@Body() body: { table: string; reason?: string }, @CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    const auth = await asRequiredDatabaseAuth(this.prisma, user, req);
    await this.schema.assertCompanyScopedTable(String(body?.table));
    const res = await this.pg.runReadOnly(
      `SELECT * FROM ${quoteIdent(body.table, 'tabela')} WHERE "companyId" = $1 LIMIT ${DB_ADMIN_LIMITS.maxSnapshotRows}`,
      { params: [auth.companyId] },
    );
    return this.backup.snapshot({
      companyId: auth.companyId,
      table: body.table,
      rows: res.rows,
      type: 'MANUAL_LOGICAL',
      reason: body?.reason ?? 'Backup manual',
      userId: user.sub,
      userEmail: user.email,
      important: true,
    });
  }

  @Get('backups/:id/download')
  @PlatformAdminRequired('platform.database.backup')
  async downloadBackup(@Param('id') id: string, @CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    const auth = await asRequiredDatabaseAuth(this.prisma, user, req);
    const file = await this.backup.getFile(id, auth.companyId);
    if (!file) throw new BadRequestException('Backup indisponível ou arquivo ausente.');
    return file;
  }

  @Post('backups/:id/verify')
  @PlatformAdminRequired('platform.database.backup')
  async verifyBackup(@Param('id') id: string, @CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    const auth = await asRequiredDatabaseAuth(this.prisma, user, req);
    return this.backup.verify(id, auth.companyId);
  }

  @Post('backups/:id/important')
  @PlatformAdminRequired('platform.database.backup')
  async importantBackup(@Param('id') id: string, @Body() body: { important: boolean }, @CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    const auth = await asRequiredDatabaseAuth(this.prisma, user, req);
    return this.backup.setImportant(id, auth.companyId, Boolean(body?.important));
  }

  @Delete('backups/:id')
  @PlatformAdminRequired('platform.database.backup')
  async removeBackup(@Param('id') id: string, @CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    const auth = await asRequiredDatabaseAuth(this.prisma, user, req);
    return this.backup.remove(id, auth.companyId);
  }

  @Post('backups/:id/restore')
  @PlatformAdminRequired('platform.database.restore_request')
  async restoreBackup(@Param('id') id: string, @Body() body: { confirmationPhrase?: string }, @CurrentPlatformAdmin() user: PlatformAdminIdentity, @Req() req: Request) {
    if (body?.confirmationPhrase !== 'CONFIRMAR ALTERAÇÃO CRÍTICA') {
      throw new BadRequestException('Restauração exige a frase de confirmação: "CONFIRMAR ALTERAÇÃO CRÍTICA".');
    }
    const auth = await asRequiredDatabaseAuth(this.prisma, user, req);
    const file = await this.backup.getFile(id, auth.companyId);
    if (!file) throw new BadRequestException('Backup indisponível.');
    const payload = JSON.parse(file.content) as { table: string; rows: Record<string, unknown>[] };
    if (!payload?.table || !Array.isArray(payload.rows)) throw new BadRequestException('Snapshot inválido.');
    const report = await this.importer.commit(payload.table, 'json', JSON.stringify(payload.rows), {}, 'ignoreDuplicates', [], auth, requestMeta(req));
    return { restoredInto: payload.table, ...report };
  }
}

/**
 * Central do Portal: leitura com o catálogo de módulos; qualquer alteração
 * (módulos, páginas, menus, escopo, manutenção, avisos, snapshots) exige
 * `platform.portal.manage`.
 */
@Public()
@Controller('platform-admin/admin/portal')
@PlatformAdminRequired(PORTAL_READ)
export class PlatformAdminLegacyPortalController {
  constructor(
    private readonly overview: PortalOverviewService,
    private readonly registry: RegistryService,
    private readonly flags: FeatureFlagService,
    private readonly audit: PortalAuditService,
    private readonly navigation: NavigationService,
    private readonly scope: ScopeService,
    private readonly maintenance: MaintenanceService,
    private readonly parameters: ParameterService,
    private readonly integrations: IntegrationService,
    private readonly announcements: AnnouncementService,
    private readonly snapshots: SnapshotService,
    private readonly diagnostics: PortalDiagnosticsService,
    private readonly permissions: PermissionViewService,
  ) {}

  @Get('overview') getOverview() { return this.overview.getOverview(); }
  @Post('registry/sync') @PlatformAdminRequired(PORTAL_WRITE) sync(@CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.registry.sync(asAuthPayload(user)); }
  @Get('modules') listModules() { return this.registry.listModules(); }
  @Put('modules/:code') @PlatformAdminRequired(PORTAL_WRITE) updateModule(@Param('code') code: string, @Body() body: Record<string, unknown>, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.registry.updateModule(code, body ?? {}, asAuthPayload(user)); }
  @Post('modules/:code/status') @PlatformAdminRequired(PORTAL_WRITE) setModuleStatus(@Param('code') code: string, @Body() body: { status: string; confirmationPhrase?: string; reason?: string }, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.registry.setModuleStatus(code, body?.status, { confirmationPhrase: body?.confirmationPhrase, reason: body?.reason }, asAuthPayload(user)); }
  @Post('modules/:code/enable') @PlatformAdminRequired(PORTAL_WRITE) enableModule(@Param('code') code: string, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.registry.setModuleStatus(code, 'ACTIVE', {}, asAuthPayload(user)); }
  @Post('modules/:code/disable') @PlatformAdminRequired(PORTAL_WRITE) disableModule(@Param('code') code: string, @Body() body: { confirmationPhrase?: string; reason?: string }, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.registry.setModuleStatus(code, 'INACTIVE', { confirmationPhrase: body?.confirmationPhrase, reason: body?.reason }, asAuthPayload(user)); }
  @Post('modules/:code/maintenance') @PlatformAdminRequired(PORTAL_WRITE) maintenanceModule(@Param('code') code: string, @Body() body: { confirmationPhrase?: string; reason?: string }, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.registry.setModuleStatus(code, 'MAINTENANCE', { confirmationPhrase: body?.confirmationPhrase, reason: body?.reason }, asAuthPayload(user)); }
  @Get('pages') listPages() { return this.registry.listPages(); }
  @Post('pages/:code/status') @PlatformAdminRequired(PORTAL_WRITE) setPageStatus(@Param('code') code: string, @Body() body: { status: string; confirmationPhrase?: string; reason?: string }, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.registry.setPageStatus(code, body?.status, { confirmationPhrase: body?.confirmationPhrase, reason: body?.reason }, asAuthPayload(user)); }
  @Put('pages/:code') @PlatformAdminRequired(PORTAL_WRITE) updatePage(@Param('code') code: string, @Body() body: Record<string, unknown>, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.registry.updatePage(code, body ?? {}, asAuthPayload(user)); }
  @Get('features') listFeatures() { return this.registry.listFeatures(); }
  @Post('features/:code/status') @PlatformAdminRequired(PORTAL_WRITE) setFeatureStatus(@Param('code') code: string, @Body() body: { status: string }, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.registry.setFeatureStatus(code, body?.status, asAuthPayload(user)); }
  @Put('features/:code') @PlatformAdminRequired(PORTAL_WRITE) updateFeature(@Param('code') code: string, @Body() body: Record<string, unknown>, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.registry.updateFeature(code, body ?? {}, asAuthPayload(user)); }
  @Get('flags') listFlags() { return this.flags.list(); }
  @Put('flags') @PlatformAdminRequired(PORTAL_WRITE) upsertFlag(@Body() body: Record<string, unknown>, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.flags.upsert(body as Parameters<FeatureFlagService['upsert']>[0], asAuthPayload(user)); }
  @Delete('flags/:key') @PlatformAdminRequired(PORTAL_WRITE) deleteFlag(@Param('key') key: string, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.flags.remove(key, asAuthPayload(user)); }
  @Get('audit') auditLogs(@Query('from') from?: string, @Query('to') to?: string, @Query('tab') tab?: string, @Query('action') action?: string, @Query('result') result?: string, @Query('q') q?: string, @Query('skip') skip?: string, @Query('take') take?: string) { return this.audit.list({ from, to, tab, action, result, q, skip: skip ? parseInt(skip, 10) : undefined, take: take ? parseInt(take, 10) : undefined }); }
  @Get('navigation') navList() { return this.navigation.list(); }
  @Put('navigation') @PlatformAdminRequired(PORTAL_WRITE) navUpsert(@Body() body: { itemKey: string; kind?: string; hidden?: boolean; order?: number | null; labelOverride?: string | null; iconOverride?: string | null; groupOverride?: string | null }, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.navigation.upsert(body.itemKey, body, asAuthPayload(user)); }
  @Post('navigation/reorder') @PlatformAdminRequired(PORTAL_WRITE) navReorder(@Body() body: { items: { itemKey: string; order: number }[] }, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.navigation.reorder(body?.items ?? [], asAuthPayload(user)); }
  @Delete('navigation/:itemKey') @PlatformAdminRequired(PORTAL_WRITE) navRemove(@Param('itemKey') key: string, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.navigation.remove(decodeURIComponent(key), asAuthPayload(user)); }
  @Get('scope') scopeList(@Query('targetType') targetType?: string, @Query('targetCode') targetCode?: string) { return this.scope.list(targetType, targetCode); }
  @Get('scope/options') scopeOptions() { return this.scope.options(); }
  @Post('scope') @PlatformAdminRequired(PORTAL_WRITE) scopeCreate(@Body() body: { targetType: string; targetCode: string; scopeType: string; scopeId: string; effect?: string }, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.scope.create(body, asAuthPayload(user)); }
  @Delete('scope/:id') @PlatformAdminRequired(PORTAL_WRITE) scopeRemove(@Param('id') id: string, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.scope.remove(id, asAuthPayload(user)); }
  @Get('maintenance') maintList() { return this.maintenance.list(); }
  @Post('maintenance') @PlatformAdminRequired(PORTAL_WRITE) maintCreate(@Body() body: Record<string, unknown>, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.maintenance.create(body, asAuthPayload(user)); }
  @Put('maintenance/:id') @PlatformAdminRequired(PORTAL_WRITE) maintUpdate(@Param('id') id: string, @Body() body: Record<string, unknown>, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.maintenance.update(id, body, asAuthPayload(user)); }
  @Delete('maintenance/:id') @PlatformAdminRequired(PORTAL_WRITE) maintCancel(@Param('id') id: string, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.maintenance.cancel(id, asAuthPayload(user)); }
  @Get('parameters') paramList() { return this.parameters.list(); }
  @Put('parameters') @PlatformAdminRequired(PORTAL_WRITE) paramSet(@Body() body: { key: string; value: string; valueType?: string }, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.parameters.set(body?.key, body?.value ?? '', body?.valueType ?? null, asAuthPayload(user)); }
  @Get('integrations') intList() { return this.integrations.list(); }
  @Post('integrations/:code/test') @PlatformAdminRequired(PORTAL_WRITE) intTest(@Param('code') code: string, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.integrations.test(code, asAuthPayload(user)); }
  @Post('integrations/:code/status') @PlatformAdminRequired(PORTAL_WRITE) intStatus(@Param('code') code: string, @Body() body: { status: 'enabled' | 'disabled' }, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.integrations.setStatus(code, body?.status === 'disabled' ? 'disabled' : 'enabled', asAuthPayload(user)); }
  @Get('announcements') annList() { return this.announcements.list(); }
  @Post('announcements') @PlatformAdminRequired(PORTAL_WRITE) annCreate(@Body() body: Record<string, unknown>, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.announcements.create(body, asAuthPayload(user)); }
  @Put('announcements/:id') @PlatformAdminRequired(PORTAL_WRITE) annUpdate(@Param('id') id: string, @Body() body: Record<string, unknown>, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.announcements.update(id, body, asAuthPayload(user)); }
  @Delete('announcements/:id') @PlatformAdminRequired(PORTAL_WRITE) annRemove(@Param('id') id: string, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.announcements.remove(id, asAuthPayload(user)); }
  @Get('snapshots') snapList() { return this.snapshots.list(); }
  @Post('snapshots') @PlatformAdminRequired(PORTAL_WRITE) snapCreate(@Body() body: { label?: string; reason?: string }, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.snapshots.create(body?.label ?? '', body?.reason ?? null, 'MANUAL', asAuthPayload(user)); }
  @Get('snapshots/:id/diff') snapDiff(@Param('id') id: string) { return this.snapshots.diff(id); }
  @Post('snapshots/:id/restore') @PlatformAdminRequired(PORTAL_WRITE) snapRestore(@Param('id') id: string, @Body() body: { confirmationPhrase?: string }, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.snapshots.restore(id, body?.confirmationPhrase, asAuthPayload(user)); }
  @Delete('snapshots/:id') @PlatformAdminRequired(PORTAL_WRITE) snapRemove(@Param('id') id: string, @CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.snapshots.remove(id, asAuthPayload(user)); }
  @Get('diagnostics') diagGet(@CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.diagnostics.run(asAuthPayload(user)); }
  @Post('diagnostics/run') diagRun(@CurrentPlatformAdmin() user: PlatformAdminIdentity) { return this.diagnostics.run(asAuthPayload(user)); }
  @Get('permissions') perms() { return this.permissions.overview(); }
}
