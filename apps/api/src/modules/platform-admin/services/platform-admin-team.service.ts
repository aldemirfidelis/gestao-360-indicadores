import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomBytes, randomInt } from 'crypto';
import { PrismaService } from '../../../prisma/prisma.service';
import { PlatformAdminAuditService } from './platform-admin-audit.service';
import { bcryptRounds } from './platform-admin-account.service';
import { PlatformAdminIdentity } from '../platform-admin.types';
import { PLATFORM_WILDCARD } from '../platform-admin.access';

const OWNER_ROLE = 'PLATFORM_OWNER';
const PERMISSION = 'platform.internal_users.manage';

const MEMBER_SELECT = {
  id: true,
  email: true,
  name: true,
  jobTitle: true,
  phone: true,
  status: true,
  mfaEnabled: true,
  passwordResetRequired: true,
  lastLoginAt: true,
  createdAt: true,
  roles: { select: { grantedAt: true, role: { select: { code: true, name: true } } } },
} as const;

interface MemberRow {
  id: string;
  email: string;
  name: string;
  jobTitle: string | null;
  phone: string | null;
  status: string;
  mfaEnabled: boolean;
  passwordResetRequired: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  roles: Array<{ grantedAt: Date; role: { code: string; name: string } }>;
}

/**
 * Equipe interna do Portal Admin Global: quem administra a plataforma, com quais
 * papéis. Regras: somente um Platform Owner concede ou retira o papel Platform
 * Owner, ninguém bloqueia o próprio acesso e sempre resta um Owner ativo.
 */
@Injectable()
export class PlatformAdminTeamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAdminAuditService,
  ) {}

  async list() {
    const now = new Date();
    const [members, sessions] = await Promise.all([
      this.prisma.platformAdminUser.findMany({
        where: { deletedAt: null },
        orderBy: [{ status: 'asc' }, { name: 'asc' }],
        select: MEMBER_SELECT,
      }),
      this.prisma.platformAdminSession.groupBy({
        by: ['userId'],
        where: { revokedAt: null, expiresAt: { gt: now } },
        _count: { _all: true },
      }),
    ]);
    const activeSessions = new Map(sessions.map((row) => [row.userId, row._count._all]));
    return members.map((member) => serializeMember(member, activeSessions.get(member.id) ?? 0));
  }

  async roles() {
    const roles = await this.prisma.platformAdminRole.findMany({
      where: { deletedAt: null },
      orderBy: [{ system: 'desc' }, { name: 'asc' }],
      select: {
        code: true,
        name: true,
        description: true,
        system: true,
        status: true,
        permissions: { select: { permission: { select: { key: true, description: true, group: true } } } },
        _count: { select: { users: true } },
      },
    });
    return roles.map((role) => ({
      code: role.code,
      name: role.name,
      description: role.description,
      system: role.system,
      status: role.status,
      members: role._count.users,
      permissions: role.permissions
        .map((link) => link.permission)
        .sort((a, b) => a.group.localeCompare(b.group, 'pt-BR') || a.key.localeCompare(b.key)),
    }));
  }

  async create(
    actor: PlatformAdminIdentity,
    input: { name: string; email: string; jobTitle?: string | null; phone?: string | null; roleCodes: string[] },
  ) {
    const existing = await this.prisma.platformAdminUser.findUnique({ where: { email: input.email }, select: { id: true } });
    if (existing) throw new ConflictException('Já existe um usuário interno com este e-mail.');
    const roles = await this.resolveRoles(actor, input.roleCodes);
    const temporaryPassword = temporaryPasswordValue();
    const passwordHash = await bcrypt.hash(temporaryPassword, bcryptRounds());

    const created = await this.prisma.platformAdminUser.create({
      data: {
        email: input.email,
        name: input.name,
        jobTitle: input.jobTitle ?? null,
        phone: input.phone ?? null,
        status: 'ACTIVE',
        passwordHash,
        passwordResetRequired: true,
        roles: { create: roles.map((role) => ({ roleId: role.id, grantedBy: actor.email })) },
      },
      select: MEMBER_SELECT,
    });
    await this.audit.record({
      user: actor,
      action: 'INTERNAL_USER_CREATE',
      permissionKey: PERMISSION,
      targetType: 'PlatformAdminUser',
      targetId: created.id,
      targetLabel: created.email,
      afterValue: { email: created.email, name: created.name, roles: roles.map((role) => role.code) },
    });
    return { member: serializeMember(created, 0), temporaryPassword };
  }

  async update(
    actor: PlatformAdminIdentity,
    id: string,
    input: { name?: string; jobTitle?: string | null; phone?: string | null; roleCodes?: string[]; status?: 'ACTIVE' | 'BLOCKED' | 'INACTIVE' },
  ) {
    const target = await this.findMember(id);
    const currentCodes = target.roles.map((link) => link.role.code);
    const nextRoles = input.roleCodes ? await this.resolveRoles(actor, input.roleCodes) : null;
    const isOwnerNow = currentCodes.includes(OWNER_ROLE);
    const staysOwner = nextRoles ? nextRoles.some((role) => role.code === OWNER_ROLE) : isOwnerNow;
    const deactivating = input.status !== undefined && input.status !== 'ACTIVE';

    if (id === actor.sub && deactivating) throw new BadRequestException('Você não pode bloquear o próprio acesso.');
    if (isOwnerNow && (!staysOwner || deactivating) && !isOwner(actor)) {
      throw new ForbiddenException('Somente um Platform Owner altera o acesso de outro Platform Owner.');
    }
    if (isOwnerNow && target.status === 'ACTIVE' && (!staysOwner || deactivating)) {
      await this.assertAnotherActiveOwner(id);
    }

    const data: Prisma.PlatformAdminUserUpdateInput = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.jobTitle !== undefined) data.jobTitle = input.jobTitle;
    if (input.phone !== undefined) data.phone = input.phone;
    if (input.status !== undefined) data.status = input.status;

    await this.prisma.$transaction([
      this.prisma.platformAdminUser.update({ where: { id }, data, select: { id: true } }),
      ...(nextRoles
        ? [
            this.prisma.platformAdminUserRole.deleteMany({ where: { userId: id } }),
            this.prisma.platformAdminUserRole.createMany({
              data: nextRoles.map((role) => ({ userId: id, roleId: role.id, grantedBy: actor.email })),
            }),
          ]
        : []),
      ...(deactivating
        ? [this.prisma.platformAdminSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } })]
        : []),
    ]);

    const updated = await this.findMember(id);
    await this.audit.record({
      user: actor,
      action: deactivating ? 'INTERNAL_USER_BLOCK' : 'INTERNAL_USER_UPDATE',
      permissionKey: PERMISSION,
      targetType: 'PlatformAdminUser',
      targetId: id,
      targetLabel: updated.email,
      beforeValue: { name: target.name, jobTitle: target.jobTitle, status: target.status, roles: currentCodes },
      afterValue: { name: updated.name, jobTitle: updated.jobTitle, status: updated.status, roles: updated.roles.map((link) => link.role.code) },
    });
    return serializeMember(updated, deactivating ? 0 : await this.activeSessionCount(id));
  }

  async resetPassword(actor: PlatformAdminIdentity, id: string) {
    if (id === actor.sub) throw new BadRequestException('Para trocar a sua senha, use Minha conta.');
    const target = await this.findMember(id);
    this.assertCanTouch(actor, target);
    const temporaryPassword = temporaryPasswordValue();
    const passwordHash = await bcrypt.hash(temporaryPassword, bcryptRounds());
    const [, revoked] = await this.prisma.$transaction([
      this.prisma.platformAdminUser.update({ where: { id }, data: { passwordHash, passwordResetRequired: true }, select: { id: true } }),
      this.prisma.platformAdminSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    await this.audit.record({
      user: actor,
      action: 'INTERNAL_USER_PASSWORD_RESET',
      permissionKey: PERMISSION,
      targetType: 'PlatformAdminUser',
      targetId: id,
      targetLabel: target.email,
      afterValue: { sessionsRevoked: revoked.count },
    });
    return { temporaryPassword, sessionsRevoked: revoked.count };
  }

  async revokeSessions(actor: PlatformAdminIdentity, id: string) {
    const target = await this.findMember(id);
    if (id !== actor.sub) this.assertCanTouch(actor, target);
    const result = await this.prisma.platformAdminSession.updateMany({
      where: { userId: id, revokedAt: null, ...(id === actor.sub ? { NOT: { id: actor.sessionId } } : {}) },
      data: { revokedAt: new Date() },
    });
    await this.audit.record({
      user: actor,
      action: 'INTERNAL_USER_SESSIONS_REVOKE',
      permissionKey: PERMISSION,
      targetType: 'PlatformAdminUser',
      targetId: id,
      targetLabel: target.email,
      afterValue: { revoked: result.count },
    });
    return { revoked: result.count };
  }

  private async findMember(id: string): Promise<MemberRow> {
    const member = await this.prisma.platformAdminUser.findFirst({ where: { id, deletedAt: null }, select: MEMBER_SELECT });
    if (!member) throw new NotFoundException('Usuário interno não encontrado.');
    return member;
  }

  private async activeSessionCount(userId: string) {
    return this.prisma.platformAdminSession.count({ where: { userId, revokedAt: null, expiresAt: { gt: new Date() } } });
  }

  private assertCanTouch(actor: PlatformAdminIdentity, target: MemberRow) {
    if (target.roles.some((link) => link.role.code === OWNER_ROLE) && !isOwner(actor)) {
      throw new ForbiddenException('Somente um Platform Owner altera o acesso de outro Platform Owner.');
    }
  }

  private async assertAnotherActiveOwner(exceptId: string) {
    const others = await this.prisma.platformAdminUser.count({
      where: {
        id: { not: exceptId },
        deletedAt: null,
        status: 'ACTIVE',
        roles: { some: { role: { code: OWNER_ROLE } } },
      },
    });
    if (others === 0) throw new ConflictException('O portal precisa manter ao menos um Platform Owner ativo.');
  }

  private async resolveRoles(actor: PlatformAdminIdentity, codes: string[]) {
    const unique = [...new Set(codes.map((code) => code.trim().toUpperCase()))];
    const roles = await this.prisma.platformAdminRole.findMany({
      where: { code: { in: unique }, deletedAt: null, status: 'ACTIVE' },
      select: { id: true, code: true, name: true },
    });
    if (roles.length !== unique.length) throw new BadRequestException('Papel inexistente ou inativo.');
    if (roles.some((role) => role.code === OWNER_ROLE) && !isOwner(actor)) {
      throw new ForbiddenException('Somente um Platform Owner concede o papel Platform Owner.');
    }
    return roles;
  }
}

function isOwner(actor: PlatformAdminIdentity) {
  return actor.roles.includes(OWNER_ROLE) || actor.permissions.includes(PLATFORM_WILDCARD);
}

function serializeMember(member: MemberRow, activeSessions: number) {
  return {
    id: member.id,
    email: member.email,
    name: member.name,
    jobTitle: member.jobTitle,
    phone: member.phone,
    status: member.status,
    mfaEnabled: member.mfaEnabled,
    passwordResetRequired: member.passwordResetRequired,
    lastLoginAt: member.lastLoginAt,
    createdAt: member.createdAt,
    roles: member.roles.map((link) => link.role),
    activeSessions,
  };
}

/** Senha temporária legível (sem 0/O/1/l) com letras e números garantidos. */
export function temporaryPasswordValue() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const all = letters + digits;
  const bytes = randomBytes(12);
  const body = Array.from(bytes, (byte) => all[byte % all.length]).join('');
  return `${letters[randomInt(letters.length)]}${body}${digits[randomInt(digits.length)]}`;
}
