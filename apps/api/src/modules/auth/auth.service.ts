import { PERMISSION_CATALOG } from '../users/permission-catalog';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { randomBytes, createHash } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthPayload } from './auth.types';
import { jwtExpiresIn, requireSecret } from '../../common/env';
import { effectiveCompanyId } from '../../common/effective-company';
import { swallow } from '../../common/logging/swallow';
import { TenantService } from '../public/tenant.service';
import { PUBLIC_DEMO_COMPANY_SLUG, PUBLIC_DEMO_EMAIL, PUBLIC_DEMO_PROFILE, isProductPermissionActive } from '@g360/shared';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly tenants: TenantService,
  ) {}

  /**
   * Resolve o identificador de login em um usuário. O e-mail é a CHAVE interna;
   * CPF e matrícula funcionam como ALIAS (resolvem via o vínculo colaborador→usuário).
   * Alias ambíguo (mesmo CPF/matrícula ligado a usuários de empresas diferentes) NÃO
   * autentica — o titular deve usar o e-mail. Não revela qual caminho falhou.
   */
  private async resolveLoginUser(identifier: string) {
    const loginFields = {
      omit: { passwordHash: false },
      include: { company: { select: { status: true, deletedAt: true } } },
    } as const;
    const id = identifier.trim();
    if (id.includes('@')) {
      return this.prisma.user.findUnique({ where: { email: id.toLowerCase() }, ...loginFields });
    }
    const digits = id.replace(/\D/g, '');
    // CPF (11 dígitos) → usuário vinculado ao prontuário com esse CPF.
    if (digits.length === 11) {
      const profiles = await this.prisma.personnelEmployeeProfile.findMany({
        where: { cpf: digits, userId: { not: null } },
        select: { userId: true },
      });
      const userIds = [...new Set(profiles.map((p) => p.userId).filter((v): v is string => Boolean(v)))];
      if (userIds.length === 1) return this.prisma.user.findFirst({ where: { id: userIds[0] }, ...loginFields });
      if (userIds.length > 1) return null; // ambíguo
    }
    // Matrícula (registrationId) → usuário vinculado ao colaborador ativo.
    const employees = await this.prisma.orgEmployee.findMany({
      where: { registrationId: id, status: 'ACTIVE' },
      select: { personnelProfile: { select: { userId: true } } },
    });
    const regUserIds = [...new Set(employees.map((e) => e.personnelProfile?.userId).filter((v): v is string => Boolean(v)))];
    if (regUserIds.length === 1) return this.prisma.user.findFirst({ where: { id: regUserIds[0] }, ...loginFields });
    return null;
  }

  async login(email: string, password: string, ctx?: { ip?: string; userAgent?: string; tenantHost?: string }) {
    const user = await this.resolveLoginUser(email);
    if (!user || !user.active || user.status !== 'ACTIVE' || user.deletedAt || user.serviceAccount ||
      user.email === PUBLIC_DEMO_EMAIL) {
      throw new UnauthorizedException('Credenciais inválidas');
    }
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) throw new UnauthorizedException('Credenciais inválidas');

    // Empresa suspensa/inativa bloqueia o login (após validar credenciais,
    // para não revelar o status da empresa a quem não tem acesso).
    if (!user.company || user.company.deletedAt || user.company.status !== 'ACTIVE') {
      throw new UnauthorizedException('Empresa suspensa ou inativa. Contate o administrador.');
    }

    // Multi-tenant por host: se o login veio do endereço de uma empresa (subdomínio
    // ou domínio próprio), o usuário precisa pertencer a ela. SUPER_ADMIN é isento
    // (opera a plataforma e pode entrar em qualquer endereço). Defesa em profundidade:
    // não substitui o escopo por companyId, que segue derivado da identidade.
    if (ctx?.tenantHost && user.role !== 'SUPER_ADMIN') {
      const tenant = await this.tenants.resolveByHost(ctx.tenantHost);
      if (tenant && tenant.companyId !== user.companyId) {
        throw new UnauthorizedException('Este usuário não pertence à empresa deste endereço.');
      }
    }

    const companyId = effectiveCompanyId(user);
    const payload: AuthPayload = {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      companyId,
      homeCompanyId: user.companyId,
      impersonating: companyId !== user.companyId,
    };

    const refreshRaw = randomBytes(40).toString('hex');
    const refreshHash = createHash('sha256').update(refreshRaw).digest('hex');
    const ttlDays = parseInt((process.env.JWT_REFRESH_TTL ?? '7d').replace('d', ''), 10) || 7;
    const session = await this.prisma.$transaction(async tx => {
      // Serializa a criação da sessão com a troca de senha ou bloqueio concorrente.
      const authenticated = await tx.user.updateMany({
        where: { id: user.id, passwordHash: user.passwordHash, active: true, status: 'ACTIVE', deletedAt: null, serviceAccount: false },
        data: { lastLoginAt: new Date() },
      });
      if (!authenticated.count) throw new UnauthorizedException('Credenciais inválidas');
      const created = await tx.refreshToken.create({
        data: {
          userId: user.id, tokenHash: refreshHash,
          expiresAt: new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000),
          ip: ctx?.ip, userAgent: ctx?.userAgent,
        },
        select: { id: true },
      });
      await tx.auditLog.create({
        data: {
          companyId: user.companyId, userId: user.id, action: 'LOGIN', entity: 'User',
          entityId: user.id, ip: ctx?.ip, userAgent: ctx?.userAgent,
        },
      });
      return created;
    });
    const accessToken = await this.jwt.signAsync({ ...payload, sessionId: session.id }, {
      secret: requireSecret('JWT_ACCESS_SECRET'),
      expiresIn: jwtExpiresIn(process.env.JWT_ACCESS_TTL ?? '15m'),
    });

    const profile = await this.userProfile(user.id);

    return {
      accessToken,
      refreshToken: refreshRaw,
      user: profile,
    };
  }

  async me(payload: AuthPayload) {
    return this.userProfile(payload.sub);
  }

  async demo(ctx?: { ip?: string; userAgent?: string }) {
    const user = await this.prisma.user.findUnique({
      where: { email: PUBLIC_DEMO_EMAIL },
      include: { accessProfile: true, company: true },
    });
    if (!user || !user.active || user.status !== 'ACTIVE' || user.deletedAt || user.serviceAccount ||
      user.role !== 'COMPANY_ADMIN' || user.activeCompanyId ||
      user.accessProfile?.code !== PUBLIC_DEMO_PROFILE ||
      user.company.slug !== PUBLIC_DEMO_COMPANY_SLUG || user.company.deletedAt || user.company.status !== 'ACTIVE') {
      throw new UnauthorizedException('Demonstração temporariamente indisponível.');
    }
    const payload: AuthPayload = {
      sub: user.id, email: user.email, name: user.name, role: user.role,
      companyId: user.companyId, homeCompanyId: user.companyId,
      accessProfileCode: PUBLIC_DEMO_PROFILE,
    };
    const accessToken = await this.jwt.signAsync(payload, { secret: requireSecret('JWT_ACCESS_SECRET'), expiresIn: '1h' });
    // Sem refresh persistente compartilhado entre visitantes.
    return { accessToken, refreshToken: '', user: await this.userProfile(user.id) };
  }

  async refresh(refreshToken: string) {
    const tokenHash = createHash('sha256').update(refreshToken).digest('hex');
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: { include: { company: { select: { status: true, deletedAt: true } } } } },
    });
    if (!stored || stored.revokedAt || stored.expiresAt <= new Date() || !stored.user.active ||
      stored.user.status !== 'ACTIVE' || stored.user.deletedAt || stored.user.serviceAccount ||
      stored.user.email === PUBLIC_DEMO_EMAIL) {
      throw new UnauthorizedException('Refresh inválido');
    }
    if (
      !stored.user.company ||
      stored.user.company.deletedAt ||
      stored.user.company.status !== 'ACTIVE'
    ) {
      throw new UnauthorizedException('Empresa suspensa ou inativa.');
    }
    const companyId = effectiveCompanyId(stored.user);
    const payload: AuthPayload = {
      sub: stored.user.id,
      sessionId: stored.id,
      email: stored.user.email,
      name: stored.user.name,
      role: stored.user.role,
      companyId,
      homeCompanyId: stored.user.companyId,
      impersonating: companyId !== stored.user.companyId,
    };
    const accessToken = await this.jwt.signAsync(payload, {
      secret: requireSecret('JWT_ACCESS_SECRET'),
      expiresIn: jwtExpiresIn(process.env.JWT_ACCESS_TTL ?? '15m'),
    });
    return { accessToken };
  }

  async logout(refreshToken: string | undefined, ctx: { userId: string; sessionId?: string; companyId?: string; ip?: string; userAgent?: string }) {
    // JWTs da versão anterior usam o refresh enviado pelo cliente.
    const session = ctx.sessionId ? { id: ctx.sessionId } :
      refreshToken ? { tokenHash: createHash('sha256').update(refreshToken).digest('hex') } : null;
    if (session) {
      await this.prisma.refreshToken.updateMany({
        where: { ...session, userId: ctx.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.prisma.auditLog.create({
        data: {
          companyId: ctx.companyId,
          userId: ctx.userId,
          action: 'LOGOUT',
          module: 'auth',
          entity: 'User',
          entityId: ctx.userId,
          result: 'SUCCESS',
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
      });
    }
    return { ok: true };
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    ctx?: { companyId?: string; ip?: string; userAgent?: string },
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, companyId: true, passwordHash: true },
    });
    if (!user) throw new UnauthorizedException('Usuário não encontrado');

    const ok = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!ok) throw new UnauthorizedException('Senha atual inválida');

    const rounds = parseInt(process.env.BCRYPT_ROUNDS ?? '10', 10);
    const passwordHash = await bcrypt.hash(newPassword, rounds);
    await this.prisma.$transaction(async tx => {
      const changed = await tx.user.updateMany({
        where: { id: userId, passwordHash: user.passwordHash },
        data: { passwordHash, passwordResetRequired: false },
      });
      if (!changed.count) throw new UnauthorizedException('Senha atual inválida');
      await tx.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.auditLog.create({
        data: {
          companyId: ctx?.companyId ?? user.companyId,
          userId,
          action: 'CHANGE_PASSWORD',
          module: 'auth',
          entity: 'User',
          entityId: userId,
          result: 'SUCCESS',
          ip: ctx?.ip,
          userAgent: ctx?.userAgent,
        },
      });
    });

    return { ok: true };
  }

  private async userProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        companyId: true,
        activeCompanyId: true,
        avatarUrl: true,
        jobTitle: true,
        permissions: { select: { permission: { select: { key: true } } } },
        accessProfile: {
          select: {
            id: true,
            code: true,
            name: true,
            permissions: { select: { permission: { select: { key: true } } } },
          },
        },
      },
    });
    if (!user) throw new UnauthorizedException('Usuário não encontrado');
    const permissionKeys = new Set<string>();
    user.permissions.forEach((item) => permissionKeys.add(item.permission.key));
    user.accessProfile?.permissions.forEach((item) => permissionKeys.add(item.permission.key));

    const companyId = effectiveCompanyId(user);
    const impersonating = companyId !== user.companyId;
    // Nome da empresa efetiva (para o seletor do topo exibir "Administrando: X").
    const activeCompany = await this.prisma.company
      .findUnique({ where: { id: companyId }, select: { id: true, name: true, tradeName: true } })
      .catch(swallow(null, 'auth.resolveActiveCompany', 'debug'));

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      companyId,
      homeCompanyId: user.companyId,
      impersonating,
      activeCompany: activeCompany
        ? { id: activeCompany.id, name: activeCompany.tradeName || activeCompany.name }
        : null,
      avatarUrl: user.avatarUrl,
      jobTitle: user.jobTitle,
      accessProfile: user.accessProfile ? { id: user.accessProfile.id, code: user.accessProfile.code, name: user.accessProfile.name } : null,
      isDemo: user.accessProfile?.code === PUBLIC_DEMO_PROFILE,
      permissions: Array.from(permissionKeys).filter(key => isProductPermissionActive(key) && (user.accessProfile?.code !== PUBLIC_DEMO_PROFILE || PERMISSION_CATALOG.some(([catalogKey, , , action]) => catalogKey === key && ['view', 'export'].includes(action)))).sort(),
    };
  }
}
