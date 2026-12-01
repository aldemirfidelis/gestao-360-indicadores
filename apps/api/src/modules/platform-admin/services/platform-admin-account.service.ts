import { BadRequestException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../../../prisma/prisma.service';
import { swallow } from '../../../common/logging/swallow';
import { PlatformAdminAuditService } from './platform-admin-audit.service';
import { PlatformAdminIdentity } from '../platform-admin.types';

interface RequestContext {
  ip?: string | null;
  userAgent?: string | null;
}

/**
 * "Minha conta" do Portal Admin Global: troca da própria senha e controle das
 * próprias sessões. Trocar a senha encerra as demais sessões e libera o acesso
 * de quem entrou com senha temporária.
 */
@Injectable()
export class PlatformAdminAccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAdminAuditService,
  ) {}

  async changePassword(user: PlatformAdminIdentity, input: { currentPassword: string; newPassword: string }, ctx: RequestContext = {}) {
    // O hash fica fora das consultas por padrão (omit global); aqui ele é pedido explicitamente.
    const account = await this.prisma.platformAdminUser.findUnique({
      where: { id: user.sub },
      select: { id: true, email: true, status: true, deletedAt: true, passwordHash: true },
    });
    if (!account || account.deletedAt || account.status !== 'ACTIVE') throw new UnauthorizedException('Usuário interno inativo.');

    if (!(await bcrypt.compare(input.currentPassword, account.passwordHash))) {
      await this.accessLog(account.id, account.email, 'DENIED', 'Senha atual incorreta na troca de senha.', ctx);
      throw new BadRequestException('A senha atual não confere.');
    }
    if (await bcrypt.compare(input.newPassword, account.passwordHash)) {
      throw new BadRequestException('A nova senha precisa ser diferente da atual.');
    }
    const localPart = account.email.split('@')[0]?.toLowerCase() ?? '';
    if (localPart.length >= 4 && input.newPassword.toLowerCase().includes(localPart)) {
      throw new BadRequestException('A nova senha não pode conter o seu e-mail.');
    }

    const passwordHash = await bcrypt.hash(input.newPassword, bcryptRounds());
    const [, revoked] = await this.prisma.$transaction([
      this.prisma.platformAdminUser.update({
        where: { id: account.id },
        data: { passwordHash, passwordResetRequired: false },
        select: { id: true },
      }),
      this.prisma.platformAdminSession.updateMany({
        where: { userId: account.id, revokedAt: null, NOT: { id: user.sessionId } },
        data: { revokedAt: new Date() },
      }),
    ]);

    await this.accessLog(account.id, account.email, 'SUCCESS', null, ctx);
    await this.audit.record({
      user,
      action: 'ACCOUNT_PASSWORD_CHANGE',
      targetType: 'PlatformAdminUser',
      targetId: account.id,
      targetLabel: account.email,
      afterValue: { otherSessionsRevoked: revoked.count },
      ip: ctx.ip ?? null,
      userAgent: ctx.userAgent ?? null,
    });
    return { ok: true, otherSessionsRevoked: revoked.count };
  }

  async sessions(user: PlatformAdminIdentity) {
    const rows = await this.prisma.platformAdminSession.findMany({
      where: { userId: user.sub, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, ip: true, userAgent: true, createdAt: true, lastSeenAt: true, expiresAt: true },
    });
    return rows.map((row) => ({ ...row, current: row.id === user.sessionId }));
  }

  async revokeSession(user: PlatformAdminIdentity, id: string) {
    const session = await this.prisma.platformAdminSession.findFirst({
      where: { id, userId: user.sub },
      select: { id: true, revokedAt: true },
    });
    if (!session) throw new NotFoundException('Sessão não encontrada.');
    if (!session.revokedAt) {
      await this.prisma.platformAdminSession.update({ where: { id }, data: { revokedAt: new Date() }, select: { id: true } });
      await this.audit.record({ user, action: 'ACCOUNT_SESSION_REVOKE', targetType: 'PlatformAdminSession', targetId: id, targetLabel: user.email });
    }
    return { ok: true, current: id === user.sessionId };
  }

  async revokeOtherSessions(user: PlatformAdminIdentity) {
    const result = await this.prisma.platformAdminSession.updateMany({
      where: { userId: user.sub, revokedAt: null, NOT: { id: user.sessionId } },
      data: { revokedAt: new Date() },
    });
    if (result.count > 0) {
      await this.audit.record({
        user,
        action: 'ACCOUNT_SESSIONS_REVOKE_OTHERS',
        targetType: 'PlatformAdminSession',
        targetLabel: user.email,
        afterValue: { revoked: result.count },
      });
    }
    return { revoked: result.count };
  }

  private async accessLog(userId: string, userEmail: string, result: 'SUCCESS' | 'DENIED', message: string | null, ctx: RequestContext) {
    await this.prisma.platformAccessLog
      .create({
        data: { userId, userEmail, action: 'PASSWORD_CHANGE', result, message, ip: ctx.ip ?? null, userAgent: ctx.userAgent ?? null },
      })
      .catch(swallow(undefined, 'platformAdmin.account.accessLog', 'debug'));
  }
}

export function bcryptRounds() {
  return parseInt(process.env.BCRYPT_ROUNDS ?? '10', 10) || 10;
}
