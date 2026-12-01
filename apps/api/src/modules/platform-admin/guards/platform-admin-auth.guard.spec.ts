import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { PlatformAdminAuthGuard } from './platform-admin-auth.guard';
import { AllowPendingPasswordChange, PlatformAdminRequired } from '../decorators/platform-permissions.decorator';

process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test-secret-for-platform-admin-guard-0123456789';

class RoutesFixture {
  @PlatformAdminRequired()
  @AllowPendingPasswordChange()
  profile() {}

  @PlatformAdminRequired('platform.companies.view')
  companies() {}
}

function contextFor(handler: () => void) {
  const request = { headers: { authorization: 'Bearer token-fixture' }, originalUrl: '/api/platform-admin/x', ip: '127.0.0.1' } as Record<string, unknown>;
  return {
    request,
    context: {
      getHandler: () => handler,
      getClass: () => RoutesFixture,
      switchToHttp: () => ({ getRequest: () => request }),
    } as never,
  };
}

function guardFor(passwordResetRequired: boolean) {
  const jwt = { verifyAsync: vi.fn(async () => ({ sub: 'u1', email: 'u1@g360.test', name: 'U1', sessionId: 's1', kind: 'platform-admin' })) };
  const prisma = {
    platformAdminSession: {
      findUnique: vi.fn(async () => ({
        id: 's1',
        revokedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
        user: {
          id: 'u1',
          email: 'u1@g360.test',
          name: 'U1',
          deletedAt: null,
          status: 'ACTIVE',
          passwordResetRequired,
          roles: [{ role: { code: 'PLATFORM_OWNER', permissions: [{ permission: { key: 'platform.*' } }] } }],
        },
      })),
      update: vi.fn(() => ({ catch: () => undefined })),
    },
    platformAccessLog: { create: vi.fn(() => ({ catch: () => undefined })) },
  };
  return new PlatformAdminAuthGuard(jwt as never, prisma as never, new Reflector());
}

describe('PlatformAdminAuthGuard com senha temporária', () => {
  it('libera perfil e troca de senha, mas bloqueia o restante até a troca', async () => {
    const guard = guardFor(true);
    await expect(guard.canActivate(contextFor(RoutesFixture.prototype.profile).context)).resolves.toBe(true);
    const blocked = guard.canActivate(contextFor(RoutesFixture.prototype.companies).context);
    await expect(blocked).rejects.toBeInstanceOf(ForbiddenException);
    await expect(blocked).rejects.toMatchObject({ response: { code: 'PASSWORD_CHANGE_REQUIRED' } });
  });

  it('com a senha definida, a permissão decide normalmente', async () => {
    const guard = guardFor(false);
    const { context, request } = contextFor(RoutesFixture.prototype.companies);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.platformAdmin).toMatchObject({ sub: 'u1', permissions: ['platform.*'] });
  });
});
