import { describe, expect, it } from 'vitest';
import {
  canAccessRoute,
  isActivePath,
  defaultLandingFor,
  visibleAllNavSections,
  visibleNavSections,
  visiblePortalServiceSections,
} from './navigation';

describe('granular navigation', () => {
  it('mostra apenas os menus principais do produto mesmo para super admin', () => {
    const user = { role: 'SUPER_ADMIN', permissions: [] };
    const sections = visibleNavSections(user);
    expect(sections.map(section => section.heading)).toEqual([
      'Meu Dia',
      'Tarefas',
      'Painel Executivo',
      'Árvore Organizacional',
      'Mapa Estratégico',
      'OKRs',
      'Indicadores',
      'Desvios',
      'Plano de Ação',
      'Projetos',
      'Processos',
      'Documentos',
      'Reunião Mensal',
      'Reuniões',
      'Ata da Reunião',
      'Relatórios',
      'Central de Impactos',
    ]);
    expect(canAccessRoute(user, '/central-impactos')).toBe(true);
    expect(canAccessRoute(user, '/reports')).toBe(true);
    expect(sections.every(section => section.flat && section.items.length === 1)).toBe(true);
    expect(canAccessRoute(user, '/documents')).toBe(true);
    expect(canAccessRoute(user, '/risks')).toBe(false);
    expect(canAccessRoute(user, '/servico-pessoal')).toBe(false);
    expect(canAccessRoute(user, '/gestao-premio')).toBe(false);
  });
  it('mostra Documentos no menu só para quem tem doc:view', () => {
    const reader = { role: 'VIEWER', permissions: ['doc:view'] };
    const hrefs = visibleNavSections(reader).flatMap((section) => section.items.map((item) => item.href));
    expect(hrefs).toContain('/documents');
    expect(canAccessRoute(reader, '/documents/abc/leitor')).toBe(true);
    const other = { role: 'VIEWER', permissions: ['indicators:view'] };
    expect(visibleNavSections(other).flatMap((section) => section.items.map((item) => item.href))).not.toContain('/documents');
    expect(canAccessRoute(other, '/documents/abc')).toBe(false);
  });
  it('demonstração pública apresenta Documentos para consulta', () => {
    const visitor = { role: 'COMPANY_ADMIN', isDemo: true, permissions: ['myday:view', 'doc:view', 'doc:download_pdf'] };
    const hrefs = visibleNavSections(visitor).flatMap((section) => section.items.map((item) => item.href));
    expect(hrefs).toContain('/documents');
    expect(canAccessRoute(visitor, '/documents/abc')).toBe(true);
    expect(canAccessRoute(visitor, '/documents/abc/leitor')).toBe(true);
    // Sem doc:view (perfil antigo da demo) o item continua fora do menu.
    const withoutDocs = { ...visitor, permissions: ['myday:view'] };
    expect(visibleNavSections(withoutDocs).flatMap((section) => section.items.map((item) => item.href))).not.toContain('/documents');
  });
  it('visitante demo só encontra os módulos apresentados', () => {
    const user = { role: 'COMPANY_ADMIN', isDemo: true, permissions: ['myday:view', 'indicators:view', 'prize:view', 'settings:manage'] };
    expect(visiblePortalServiceSections(user)).toEqual([]);
    expect(canAccessRoute(user, '/settings')).toBe(false);
    expect(canAccessRoute(user, '/gestao-premio/integracoes')).toBe(false);
    expect(canAccessRoute(user, '/indicators')).toBe(true);
  });
  it('separa Projetos da Ata e exige permissão de projetos para o portfólio e detalhe', () => {
    const viewer = { role: 'VIEWER', permissions: ['projects:view'] };
    const hrefs = visibleNavSections(viewer).flatMap((section) => section.items.map((item) => item.href));
    expect(hrefs).toContain('/projects/cronograma');
    expect(hrefs).toContain('/projects');
    expect(canAccessRoute(viewer, '/projects/cronograma?status=PLANNED')).toBe(true);
    expect(canAccessRoute(viewer, '/projects/abc')).toBe(true);
    const actionsOnly = { role: 'VIEWER', permissions: ['actions:view'] };
    expect(canAccessRoute(actionsOnly, '/projects')).toBe(true);
    expect(canAccessRoute(actionsOnly, '/projects/cronograma')).toBe(false);
    expect(canAccessRoute(actionsOnly, '/projects/abc')).toBe(false);
    expect(canAccessRoute({ ...viewer, isDemo: true }, '/projects/cronograma')).toBe(true);
    expect(isActivePath('/projects/abc', '/projects/cronograma')).toBe(true);
    expect(isActivePath('/projects', '/projects/cronograma')).toBe(false);
    expect(isActivePath('/projects/abc', '/projects', true)).toBe(false);
  });
  it('protege a identidade visual com as permissões de configurações da empresa', () => {
    const route = '/settings/identidade-visual';
    expect(canAccessRoute({ role: 'COMPANY_ADMIN', permissions: ['settings:manage'] }, route)).toBe(true);
    expect(canAccessRoute({ role: 'VIEWER', permissions: ['settings:view'] }, route)).toBe(true);
    expect(canAccessRoute({ role: 'VIEWER', permissions: ['users:view'] }, route)).toBe(false);
    expect(canAccessRoute({ role: 'SUPER_ADMIN', permissions: [] }, route)).toBe(true);
    expect(canAccessRoute({ role: 'COMPANY_ADMIN', isDemo: true, permissions: ['settings:manage'] }, route)).toBe(false);
  });

  it('does not expose Meu Dia or Tarefas without myday:view', () => {
    const user = { role: 'VIEWER', permissions: ['indicators:view'] };
    const hrefs = visibleAllNavSections(user).flatMap((section) =>
      section.items.map((item) => item.href),
    );

    expect(hrefs).toContain('/indicators');
    expect(hrefs).not.toContain('/meu-dia');
    expect(hrefs).not.toContain('/tarefas');
    expect(defaultLandingFor(user)).toBe('/indicators');
  });

  it('does not expose suspended Totem routes', () => {
    const user = { role: 'VIEWER', permissions: ['ponto:kiosk'] };
    const hrefs = visibleAllNavSections(user).flatMap((section) =>
      section.items.map((item) => item.href),
    );

    expect(hrefs).toEqual([]);
    expect(canAccessRoute(user, '/totem')).toBe(false);
    expect(canAccessRoute(user, '/meu-dia')).toBe(false);
    expect(canAccessRoute(user, '/tarefas')).toBe(false);
  });

  it('ignores a saved landing page that the user can no longer access', () => {
    const user = { role: 'VIEWER', permissions: ['help:view'] };

    expect(defaultLandingFor(user, '/meu-dia')).toBe('/central-atendimento');
  });

  it('protects secondary utility routes from a single-module profile', () => {
    const user = { role: 'VIEWER', permissions: ['indicators:view'] };

    expect(canAccessRoute(user, '/scan')).toBe(false);
    expect(canAccessRoute(user, '/perfil/another-user')).toBe(false);
    expect(canAccessRoute(user, '/gestao-premio/integracoes')).toBe(false);
  });

  it('keeps duplicated administrative shortcuts out of the portal services menu', () => {
    const user = {
      role: 'ADMIN',
      permissions: [
        'help:view',
        'settings:manage',
        'users:manage',
        'company-data:view',
        'integrations:view',
        'audit:view',
      ],
    };
    const hrefs = visiblePortalServiceSections(user).flatMap((section) =>
      section.items.map((item) => item.href),
    );

    expect(hrefs).toEqual(['/central-atendimento', '/settings']);
  });
});
