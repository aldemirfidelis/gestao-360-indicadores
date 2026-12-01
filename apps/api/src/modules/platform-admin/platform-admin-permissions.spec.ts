import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';
import { PLATFORM_PERMISSIONS, PLATFORM_ROLES } from './platform-admin.catalog';
import { PLATFORM_PERMISSIONS_KEY } from './decorators/platform-permissions.decorator';
import { PlatformAdminController } from './platform-admin.controller';
import {
  PlatformAdminLegacyAccessController,
  PlatformAdminLegacyCompanyAuditController,
  PlatformAdminLegacyDatabaseController,
  PlatformAdminLegacyExternalIntegrationsController,
  PlatformAdminLegacyHelpController,
  PlatformAdminLegacyLgpdController,
  PlatformAdminLegacyOrgNodesController,
  PlatformAdminLegacyPortalController,
  PlatformAdminLegacyPrizeEligibleController,
  PlatformAdminLegacySettingsController,
} from './platform-admin-legacy.controller';

const CONTROLLERS = [
  PlatformAdminController,
  PlatformAdminLegacySettingsController,
  PlatformAdminLegacyAccessController,
  PlatformAdminLegacyOrgNodesController,
  PlatformAdminLegacyCompanyAuditController,
  PlatformAdminLegacyExternalIntegrationsController,
  PlatformAdminLegacyPrizeEligibleController,
  PlatformAdminLegacyLgpdController,
  PlatformAdminLegacyHelpController,
  PlatformAdminLegacyDatabaseController,
  PlatformAdminLegacyPortalController,
];

/** Rotas POST que só leem ou validam (não gravam dados). */
const READ_ONLY_POSTS = new Set([
  'auth/login',
  'auth/refresh',
  'auth/logout',
  'query/validate',
  'query/explain',
  'import/preview',
  'structure/preview',
  'diagnostics/run',
  'export',
]);

/** Rotas desativadas no escopo por empresa: sempre respondem 403 e nunca gravam. */
const DISABLED_STUBS = new Set(['query/favorites', 'query/favorites/:id']);

/** Rotas abertas a qualquer usuário interno autenticado (a própria conta). */
const SELF_SERVICE = new Set(['auth/me', 'auth/change-password', 'auth/sessions', 'auth/sessions/revoke-others', 'auth/sessions/:id/revoke']);

function routes() {
  return CONTROLLERS.flatMap((controller) => {
    const classPermissions = (Reflect.getMetadata(PLATFORM_PERMISSIONS_KEY, controller) as string[] | undefined) ?? undefined;
    return Object.getOwnPropertyNames(controller.prototype)
      .filter((name) => name !== 'constructor')
      .map((name) => {
        // Lê o descritor: getters (ex.: serviço suspenso do Prêmio) não podem ser executados aqui.
        const handler = Object.getOwnPropertyDescriptor(controller.prototype, name)?.value;
        if (typeof handler !== 'function') return null;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
        if (method === undefined) return null;
        const path = String(Reflect.getMetadata(PATH_METADATA, handler) ?? '');
        const own = Reflect.getMetadata(PLATFORM_PERMISSIONS_KEY, handler) as string[] | undefined;
        return { controller: controller.name, name, method, path, permissions: own ?? classPermissions };
      })
      .filter((route): route is NonNullable<typeof route> => route !== null);
  });
}

describe('permissões do Portal Admin Global', () => {
  it('toda permissão usada nos papéis existe no catálogo', () => {
    const keys = new Set(PLATFORM_PERMISSIONS.map(([key]) => key));
    for (const role of PLATFORM_ROLES) {
      for (const permission of role.permissions) expect(keys.has(permission), `${role.code}: ${permission}`).toBe(true);
    }
  });

  it('o auditor somente leitura não lê dados pessoais nem grava nada', () => {
    const auditor = PLATFORM_ROLES.find((role) => role.code === 'PLATFORM_AUDITOR')!;
    expect(auditor.permissions).not.toContain('platform.inbox.view');
    expect(auditor.permissions).not.toContain('platform.site_analytics.view');
    expect(auditor.permissions.every((key) => /\.(view|read|health)$/.test(key))).toBe(true);
  });

  it('suporte técnico e comercial atendem a Caixa de Entrada', () => {
    for (const code of ['TECHNICAL_SUPPORT', 'COMMERCIAL_FINANCE']) {
      const role = PLATFORM_ROLES.find((item) => item.code === code)!;
      expect(role.permissions).toEqual(expect.arrayContaining(['platform.inbox.view', 'platform.inbox.manage']));
    }
  });

  it('nenhuma rota de gravação fica aberta a qualquer usuário interno nem a permissões de leitura', () => {
    const writes = routes().filter((route) =>
      [RequestMethod.POST, RequestMethod.PUT, RequestMethod.PATCH, RequestMethod.DELETE].includes(route.method) &&
      !READ_ONLY_POSTS.has(route.path) &&
      !DISABLED_STUBS.has(route.path) &&
      !SELF_SERVICE.has(route.path),
    );
    expect(writes.length).toBeGreaterThan(60);
    const offenders = writes.filter((route) => !route.permissions?.length || route.permissions.every((key) => /\.(view|read|health)$/.test(key)));
    expect(offenders.map((route) => `${route.controller}.${route.name} ${route.path}`)).toEqual([]);
  });

  it('a Caixa de Entrada separa leitura de atendimento', () => {
    const inbox = routes().filter((route) => route.path.startsWith('inbox/'));
    for (const route of inbox) {
      const expected = route.method === RequestMethod.GET ? 'platform.inbox.view' : 'platform.inbox.manage';
      expect(route.permissions, `${route.name}`).toEqual([expected]);
    }
  });
});
