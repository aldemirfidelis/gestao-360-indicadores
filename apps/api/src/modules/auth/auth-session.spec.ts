import { createHash } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import { PUBLIC_DEMO_PROFILE } from '@g360/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service';
import type { AuthPayload } from './auth.types';
import { JwtStrategy } from './jwt.strategy';

const payload: AuthPayload = {
  sub: 'account', email: 'account@example.test', name: 'Pessoa', role: 'COLLABORATOR', companyId: 'company',
};
const user = {
  id: payload.sub, role: payload.role, companyId: payload.companyId, activeCompanyId: null,
  active: true, status: 'ACTIVE', deletedAt: null, serviceAccount: false, accessProfile: null,
  company: { status: 'ACTIVE', deletedAt: null, slug: 'example' }, refreshTokens: [],
};

describe('sessão da empresa', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('exige uma sessão vigente dos JWTs vinculados, mantendo suporte temporário a JWTs antigos', async () => {
    vi.stubEnv('JWT_ACCESS_SECRET', 'test-session-secret-with-at-least-32-characters');
    const findUnique = vi.fn().mockResolvedValue(user);
    const strategy = new JwtStrategy({ user: { findUnique } } as never);

    await expect(strategy.validate(payload)).resolves.toMatchObject({ sub: payload.sub });
    await expect(strategy.validate({ ...payload, sessionId: 'revoked' })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(findUnique.mock.lastCall?.[0].select.refreshTokens.where).toMatchObject({
      id: 'revoked', revokedAt: null, expiresAt: { gt: expect.any(Date) },
    });

    findUnique.mockResolvedValue({ ...user, refreshTokens: [{ id: 'active' }] });
    await expect(strategy.validate({ ...payload, sessionId: 'active' })).resolves.toMatchObject({ sub: payload.sub });
  });

  it('encerra o JWT público se o perfil reservado for alterado', async () => {
    vi.stubEnv('JWT_ACCESS_SECRET', 'test-session-secret-with-at-least-32-characters');
    const strategy = new JwtStrategy({ user: { findUnique: vi.fn().mockResolvedValue(user) } } as never);
    await expect(strategy.validate({ ...payload, accessProfileCode: PUBLIC_DEMO_PROFILE })).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('revoga apenas a sessão vinculada ou o refresh antigo do próprio usuário', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const create = vi.fn().mockResolvedValue({});
    const service = new AuthService({ refreshToken: { updateMany }, auditLog: { create } } as never, {} as never, {} as never);
    const raw = 'refresh-legado';
    const context = { userId: payload.sub, companyId: payload.companyId };

    await service.logout(raw, { ...context, sessionId: 'current-session' });
    await service.logout(raw, context);
    expect(updateMany).toHaveBeenNthCalledWith(1, {
      where: { id: 'current-session', userId: payload.sub, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(updateMany).toHaveBeenNthCalledWith(2, {
      where: { tokenHash: createHash('sha256').update(raw).digest('hex'), userId: payload.sub, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });
});
