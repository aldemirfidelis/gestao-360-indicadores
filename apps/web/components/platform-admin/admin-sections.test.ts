import { describe, expect, it } from 'vitest';
import { hasPlatformPermission, initialSection, matchesSection, sectionByKey, sectionHref, SECTIONS, visibleSections } from './admin-sections';

describe('seções do Portal Admin', () => {
  it('aplica curingas como a API', () => {
    expect(hasPlatformPermission(['platform.*'], 'platform.companies.view')).toBe(true);
    expect(hasPlatformPermission(['platform.companies.*'], 'platform.companies.edit')).toBe(true);
    expect(hasPlatformPermission(['platform.users.view'], 'platform.companies.view')).toBe(false);
    expect(hasPlatformPermission([], 'platform.dashboard.view')).toBe(false);
    expect(hasPlatformPermission(undefined, 'platform.dashboard.view')).toBe(false);
  });

  it('o dono vê tudo e um papel restrito vê só o que pode abrir', () => {
    expect(visibleSections(['platform.*']).length).toBe(SECTIONS.length);
    const auditor = visibleSections(['platform.dashboard.view', 'platform.audit_logs.view', 'platform.companies.view']).map((section) => section.key);
    expect(auditor).toContain('audit');
    expect(auditor).toContain('companies');
    expect(auditor).not.toContain('team');
    expect(auditor).not.toContain('inbox');
    expect(auditor).toContain('account');
  });

  it('abre a seção pedida quando permitida, aceita endereços antigos e cai na primeira disponível', () => {
    expect(initialSection('companies', ['platform.*'])).toBe('companies');
    expect(initialSection('technical', ['platform.*'])).toBe('system');
    expect(initialSection('governance', ['platform.*'])).toBe('dashboard');
    expect(initialSection('team', ['platform.companies.view'])).toBe('companies');
    expect(initialSection(null, [])).toBe('account');
  });

  it('monta endereços e encontra seções sem acento', () => {
    expect(sectionHref('dashboard')).toBe('/platform-admin');
    expect(sectionHref('inbox', { tab: 'support', ticket: null })).toBe('/platform-admin?section=inbox&tab=support');
    expect(matchesSection(sectionByKey('security'), 'sessoes')).toBe(true);
    expect(matchesSection(sectionByKey('inbox'), 'chamado')).toBe(true);
    expect(matchesSection(sectionByKey('plans'), 'banco')).toBe(false);
  });

  it('seções por empresa estão marcadas e todas têm descrição', () => {
    for (const section of SECTIONS) expect(section.description.length).toBeGreaterThan(10);
    expect(SECTIONS.filter((section) => section.companyScoped).map((section) => section.key)).toEqual([
      'users', 'orgStructure', 'visibilityAdmin', 'generalSettings', 'externalIntegrations', 'privacidade', 'companyAudit', 'databaseAdmin',
    ]);
  });
});
