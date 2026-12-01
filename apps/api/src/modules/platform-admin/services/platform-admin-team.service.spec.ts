import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PlatformAdminTeamService, temporaryPasswordValue } from './platform-admin-team.service';
import { PlatformAdminAccountService } from './platform-admin-account.service';
import type { PlatformAdminIdentity } from '../platform-admin.types';

process.env.BCRYPT_ROUNDS = '4';

const owner: PlatformAdminIdentity = {
  sub: 'owner-1',
  email: 'owner@g360.test',
  name: 'Owner',
  sessionId: 'session-owner',
  roles: ['PLATFORM_OWNER'],
  permissions: ['platform.*'],
  kind: 'platform-admin',
};

const superAdmin: PlatformAdminIdentity = {
  ...owner,
  sub: 'super-1',
  email: 'super@g360.test',
  sessionId: 'session-super',
  roles: ['SUPER_ADMIN'],
  permissions: ['platform.internal_users.manage'],
};

function member(id: string, roles: string[], status = 'ACTIVE') {
  return {
    id,
    email: `${id}@g360.test`,
    name: id,
    jobTitle: null,
    phone: null,
    status,
    mfaEnabled: false,
    passwordResetRequired: false,
    lastLoginAt: null,
    createdAt: new Date('2026-11-01T00:00:00Z'),
    roles: roles.map((code) => ({ grantedAt: new Date(), role: { code, name: code } })),
  };
}

function setup(members: Record<string, ReturnType<typeof member>>, otherOwners = 0) {
  const prisma = {
    platformAdminUser: {
      findUnique: vi.fn(async ({ where }: { where: { email?: string } }) => Object.values(members).find((item) => item.email === where.email) ?? null),
      findFirst: vi.fn(async ({ where }: { where: { id: string } }) => members[where.id] ?? null),
      create: vi.fn(async ({ data }: { data: { email: string; name: string } }) => ({ ...member('new-1', ['SUPER_ADMIN']), email: data.email, name: data.name })),
      update: vi.fn(async () => ({ id: 'x' })),
      count: vi.fn(async () => otherOwners),
    },
    platformAdminRole: {
      findMany: vi.fn(async ({ where }: { where: { code: { in: string[] } } }) =>
        where.code.in.filter((code) => ['PLATFORM_OWNER', 'SUPER_ADMIN', 'TECHNICAL_SUPPORT'].includes(code)).map((code) => ({ id: `role-${code}`, code, name: code })),
      ),
    },
    platformAdminUserRole: { deleteMany: vi.fn(async () => ({ count: 1 })), createMany: vi.fn(async () => ({ count: 1 })) },
    platformAdminSession: {
      updateMany: vi.fn(async () => ({ count: 2 })),
      count: vi.fn(async () => 0),
      groupBy: vi.fn(async () => []),
    },
    $transaction: vi.fn(async (operations: unknown[]) => Promise.all(operations)),
  };
  const audit = { record: vi.fn(async () => 'audit-1') };
  return { prisma, audit, service: new PlatformAdminTeamService(prisma as never, audit as never) };
}

describe('Equipe interna do Portal Admin', () => {
  it('gera senha temporária legível com letras e números', () => {
    for (let i = 0; i < 50; i += 1) {
      const value = temporaryPasswordValue();
      expect(value).toHaveLength(14);
      expect(value).toMatch(/[A-Za-z]/);
      expect(value).toMatch(/\d/);
      expect(value).not.toMatch(/[0O1lI]/);
    }
  });

  it('convida com senha temporária e troca obrigatória no primeiro acesso', async () => {
    const { prisma, service, audit } = setup({});
    const result = await service.create(owner, { name: 'Nova Pessoa', email: 'nova@g360.test', roleCodes: ['TECHNICAL_SUPPORT'] });
    const data = (prisma.platformAdminUser.create.mock.calls[0][0] as unknown as { data: { passwordHash: string; passwordResetRequired: boolean } }).data;
    expect(data.passwordResetRequired).toBe(true);
    expect(await bcrypt.compare(result.temporaryPassword, data.passwordHash)).toBe(true);
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'INTERNAL_USER_CREATE' }));
  });

  it('recusa e-mail repetido, papel inexistente e Owner concedido por quem não é Owner', async () => {
    const { service } = setup({ taken: member('taken', ['SUPER_ADMIN']) });
    await expect(service.create(owner, { name: 'X', email: 'taken@g360.test', roleCodes: ['SUPER_ADMIN'] })).rejects.toBeInstanceOf(ConflictException);
    await expect(service.create(owner, { name: 'X', email: 'x@g360.test', roleCodes: ['NOPE'] })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.create(superAdmin, { name: 'X', email: 'y@g360.test', roleCodes: ['PLATFORM_OWNER'] })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('ninguém bloqueia o próprio acesso e o último Owner ativo é mantido', async () => {
    const { service } = setup({ 'owner-1': member('owner-1', ['PLATFORM_OWNER']), 'owner-2': member('owner-2', ['PLATFORM_OWNER']) }, 0);
    await expect(service.update(owner, 'owner-1', { status: 'BLOCKED' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.update(owner, 'owner-2', { status: 'BLOCKED' })).rejects.toBeInstanceOf(ConflictException);
    await expect(service.update(owner, 'owner-2', { roleCodes: ['SUPER_ADMIN'] })).rejects.toBeInstanceOf(ConflictException);
  });

  it('só um Owner altera outro Owner; bloquear encerra as sessões', async () => {
    const { service, prisma } = setup({ 'owner-2': member('owner-2', ['PLATFORM_OWNER']), 'tech-1': member('tech-1', ['TECHNICAL_SUPPORT']) }, 1);
    await expect(service.update(superAdmin, 'owner-2', { status: 'BLOCKED' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.resetPassword(superAdmin, 'owner-2')).rejects.toBeInstanceOf(ForbiddenException);
    await service.update(superAdmin, 'tech-1', { status: 'BLOCKED' });
    expect(prisma.platformAdminSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'tech-1', revokedAt: null } }));
  });

  it('redefinir senha gera nova senha temporária e derruba as sessões; a própria senha vai por Minha conta', async () => {
    const { service, prisma } = setup({ 'tech-1': member('tech-1', ['TECHNICAL_SUPPORT']) }, 1);
    const result = await service.resetPassword(owner, 'tech-1');
    expect(result.temporaryPassword).toHaveLength(14);
    expect(result.sessionsRevoked).toBe(2);
    expect(prisma.platformAdminUser.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ passwordResetRequired: true }) }));
    await expect(service.resetPassword(owner, 'owner-1')).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('Minha conta do Portal Admin', () => {
  let hash: string;
  beforeEach(async () => {
    hash = await bcrypt.hash('SenhaAtual2026', 4);
  });

  function account(status = 'ACTIVE') {
    const prisma = {
      platformAdminUser: {
        findUnique: vi.fn(async () => ({ id: 'owner-1', email: 'aldo@g360.test', status, deletedAt: null, passwordHash: hash })),
        update: vi.fn(async () => ({ id: 'owner-1' })),
      },
      platformAdminSession: { updateMany: vi.fn(async () => ({ count: 3 })) },
      platformAccessLog: { create: vi.fn(async () => ({})) },
      $transaction: vi.fn(async (operations: unknown[]) => Promise.all(operations)),
    };
    const audit = { record: vi.fn(async () => 'audit-1') };
    return { prisma, audit, service: new PlatformAdminAccountService(prisma as never, audit as never) };
  }

  it('recusa senha atual errada, repetida ou com o e-mail', async () => {
    const { service, prisma } = account();
    await expect(service.changePassword(owner, { currentPassword: 'errada', newPassword: 'NovaSenha2026' })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.platformAccessLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ result: 'DENIED' }) }));
    await expect(service.changePassword(owner, { currentPassword: 'SenhaAtual2026', newPassword: 'SenhaAtual2026' })).rejects.toThrow('diferente');
    await expect(service.changePassword(owner, { currentPassword: 'SenhaAtual2026', newPassword: 'aldo-2026-seguro' })).rejects.toThrow('e-mail');
  });

  it('troca a senha, libera o acesso e encerra as outras sessões', async () => {
    const { service, prisma, audit } = account();
    const result = await service.changePassword(owner, { currentPassword: 'SenhaAtual2026', newPassword: 'Planalto-Central-77' });
    expect(result).toEqual({ ok: true, otherSessionsRevoked: 3 });
    const update = (prisma.platformAdminUser.update.mock.calls[0] as unknown[])[0] as { data: { passwordHash: string; passwordResetRequired: boolean } };
    expect(update.data.passwordResetRequired).toBe(false);
    expect(await bcrypt.compare('Planalto-Central-77', update.data.passwordHash)).toBe(true);
    expect(prisma.platformAdminSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'owner-1', revokedAt: null, NOT: { id: 'session-owner' } },
    }));
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'ACCOUNT_PASSWORD_CHANGE' }));
  });
});
