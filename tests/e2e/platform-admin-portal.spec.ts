import { expect, test, type Page, type Request } from '@playwright/test';

/** Portal Admin Global com a API simulada: navegação, permissões, senha temporária e fluxos principais. */

const owner = {
  id: 'owner-1',
  name: 'Aldo Teixeira',
  email: 'aldo@example.test',
  sessionId: 'session-owner',
  passwordResetRequired: false,
  roles: [{ code: 'PLATFORM_OWNER', name: 'Platform Owner' }],
  permissions: ['platform.*'],
};

const companies = [
  { id: 'north', name: 'Operações Norte Ltda', tradeName: 'Operações Norte', cnpj: '11.222.333/0001-81', status: 'ACTIVE', createdAt: '2026-01-10T12:00:00Z', profile: { lifecycleStatus: 'ACTIVE', planCode: 'PROFISSIONAL', internalCode: 'G360-0001' }, usage: { users: 12, modules: 3, lastAccessAt: '2026-11-30T18:00:00Z' } },
  { id: 'south', name: 'Distribuidora Sul SA', tradeName: null, cnpj: null, status: 'ACTIVE', createdAt: '2026-05-10T12:00:00Z', profile: { lifecycleStatus: 'IMPLEMENTATION', planCode: 'ESSENCIAL', internalCode: 'G360-0002' }, usage: { users: 3, modules: 1, lastAccessAt: null } },
];

const dashboard = {
  generatedAt: '2026-12-01T12:00:00Z',
  cards: { totalCompanies: 2, activeCompanies: 2, implementationCompanies: 1, trialCompanies: 0, totalUsers: 15, activeUsers7d: 9, activeUsers30d: 13, onlineUsers: 2, accessesToday: 7, accessesMonth: 140, recentErrors: 0, unreadContacts: 2, openTickets: 1 },
  alerts: [
    { code: 'inbox.unread', label: 'Mensagens do site não lidas', count: 2 },
    { code: 'tickets.open', label: 'Chamados de suporte em aberto', count: 1 },
    { code: 'security.denied', label: 'Acessos negados ao Portal Admin (24 h)', count: 0 },
  ],
  charts: {
    companiesByPlan: [{ planCode: 'PROFISSIONAL', planName: 'Profissional', companies: 1 }, { planCode: 'ESSENCIAL', planName: 'Essencial', companies: 1 }],
    loginsByDay: Array.from({ length: 14 }, (_, index) => ({ day: `2026-11-${String(18 + index).padStart(2, '0')}`.replace('2026-11-31', '2026-12-01'), logins: index % 4 === 0 ? 0 : index + 2 })),
    topCompanies: [{ companyId: 'north', name: 'Operações Norte', logins: 120 }, { companyId: 'south', name: 'Distribuidora Sul SA', logins: 20 }],
  },
  health: { status: 'ONLINE', environment: 'production', tables: 300, responseMs: 4, version: '1.0.0+abc12345', uptimeSeconds: 90_000, databaseSizeBytes: 220_000_000, connections: 9, memoryRssBytes: 320_000_000, migrations: { applied: 160, failed: 0, lastName: '20261130120000_connected_360', lastAt: '2026-12-01T00:27:00Z' } },
  recentAudit: [{ id: 'a1', userEmail: 'aldo@example.test', action: 'COMPANY_UPDATE', targetLabel: 'Operações Norte Ltda', result: 'SUCCESS', createdAt: '2026-12-01T11:50:00Z' }],
};

interface MockOptions {
  me?: Record<string, unknown>;
  meAfterPasswordChange?: Record<string, unknown>;
}

async function setup(page: Page, options: MockOptions = {}) {
  const calls: Array<{ method: string; path: string; body: unknown }> = [];
  let me = options.me ?? owner;
  await page.addInitScript(() => {
    localStorage.setItem('g360.platformAdmin.accessToken', 'admin-fixture');
    localStorage.setItem('g360.platformAdmin.refreshToken', 'admin-refresh');
    localStorage.setItem('g360.novidades.1.0.0', 'fixture');
  });
  await page.route('**/api/**', async (route) => {
    const request: Request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api/, '');
    const method = request.method();
    let body: unknown = null;
    try {
      body = request.postDataJSON();
    } catch {
      body = request.postData();
    }
    calls.push({ method, path, body });
    const json = (data: unknown, status = 200) => route.fulfill({ status, json: data });

    if (path === '/platform-admin/auth/me') return json(me);
    if (path === '/platform-admin/auth/change-password' && method === 'POST') {
      me = options.meAfterPasswordChange ?? { ...me, passwordResetRequired: false };
      return json({ ok: true, otherSessionsRevoked: 0 });
    }
    if (path === '/platform-admin/auth/sessions') return json([{ id: 'session-owner', ip: '10.0.0.1', userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36', createdAt: '2026-12-01T10:00:00Z', lastSeenAt: '2026-12-01T11:59:00Z', expiresAt: '2026-12-08T10:00:00Z', current: true }]);
    if (path === '/platform-admin/dashboard') return json(dashboard);
    if (path === '/platform-admin/inbox/summary') return json({ unreadContacts: 2, openTickets: 1 });
    if (path === '/platform-admin/companies' && method === 'GET') return json({ rows: companies, total: companies.length });
    if (path === '/platform-admin/companies' && method === 'POST') return json({ company: { ...companies[0], id: 'new-co', name: (body as { name: string }).name }, profile: null, usage: {}, users: [], logs: [] }, 201);
    if (path.startsWith('/platform-admin/companies/') && method === 'GET') {
      const company = companies.find((item) => item.id === path.split('/')[3]) ?? companies[0];
      return json({ company, profile: company.profile, usage: { users: 12, indicators: 40, actions: 8 }, users: [{ id: 'u1', name: 'Bruno Lima', email: 'bruno@example.test', role: 'COMPANY_ADMIN', status: 'ACTIVE', active: true, lastLoginAt: '2026-11-30T12:00:00Z' }], businessModules: [{ code: 'gestao-a-vista', name: 'Gestão à Vista', core: false, active: true, exception: false }], logs: [], statusHistory: [] });
    }
    if (path === '/platform-admin/plans') return json([{ id: 'p1', code: 'ESSENCIAL', name: 'Essencial', monthlyPriceCents: 99000, setupPriceCents: 0, defaultUsers: 25, storageLimitMb: 10240, supportLevel: 'Padrão', trialDays: 14, modules: [] }]);
    if (path === '/platform-admin/team' && method === 'GET') return json([{ id: 'owner-1', name: 'Aldo Teixeira', email: 'aldo@example.test', status: 'ACTIVE', mfaEnabled: false, passwordResetRequired: false, lastLoginAt: '2026-12-01T10:00:00Z', createdAt: '2026-01-01T00:00:00Z', roles: [{ code: 'PLATFORM_OWNER', name: 'Platform Owner' }], activeSessions: 1 }]);
    if (path === '/platform-admin/team/roles') return json([{ code: 'PLATFORM_OWNER', name: 'Platform Owner', description: 'Acesso máximo.', system: true, status: 'ACTIVE', members: 1, permissions: [{ key: 'platform.*', description: 'Acesso total', group: 'Sistema' }] }, { code: 'TECHNICAL_SUPPORT', name: 'Suporte Técnico', description: 'Atende chamados.', system: true, status: 'ACTIVE', members: 0, permissions: [{ key: 'platform.inbox.manage', description: 'Responder chamados', group: 'Caixa de Entrada' }] }]);
    if (path === '/platform-admin/team' && method === 'POST') {
      const input = body as { name: string; email: string };
      return json({ member: { id: 'm2', name: input.name, email: input.email, status: 'ACTIVE', roles: [], activeSessions: 0 }, temporaryPassword: 'Xk7pQ2mN9vR4tA' }, 201);
    }
    if (path === '/platform-admin/sessions') return json({ companySessions: [{ id: '5b3e0e6e-9a1f-4c36-9df4-2f0bf3a7a111', createdAt: '2026-12-01T09:00:00Z', expiresAt: '2026-12-08T09:00:00Z', ip: '200.1.2.3', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Version/18.1 Mobile/15E148 Safari/604.1', user: { id: 'u1', name: 'Bruno Lima', email: 'bruno@example.test', role: 'COMPANY_ADMIN', company: { id: 'north', name: 'Operações Norte Ltda', tradeName: 'Operações Norte' } } }], adminSessions: [], deniedLast24h: 1, activeSupport: 0 });
    if (path.startsWith('/platform-admin/sessions/company/') && method === 'POST') return json({ ok: true });
    if (path === '/platform-admin/inbox/contacts') return json([{ id: 'c1', name: 'Fernanda Dias', email: 'fernanda@empresa.example', phone: '(64) 99999-0000', company: 'Indústria Alfa', role: 'Gerente', read: false, requestType: 'Demonstração', message: 'Quero ver o Gestão 360 funcionando.', createdAt: '2026-12-01T11:00:00Z' }]);
    if (path.startsWith('/platform-admin/inbox/contacts/') && method === 'PATCH') return json({ ok: true });
    if (path === '/platform-admin/inbox/support-tickets') return json([]);
    if (path === '/platform-admin/audit') return json({ rows: dashboard.recentAudit, total: 1 });
    return json([]);
  });
  return calls;
}

test.describe('Portal Admin Global', () => {
  test('o painel mostra indicadores reais e leva às pendências', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await setup(page);
    await page.goto('/platform-admin');
    await expect(page.getByRole('heading', { level: 1, name: /Aldo/ })).toBeVisible();
    await expect(page.getByText('Empresas ativas')).toBeVisible();
    await expect(page.getByText('1.0.0+abc12345')).toBeVisible();
    await expect(page.getByRole('table', { name: /Entradas por dia/ })).toBeAttached();
    await expect(page.getByRole('button', { name: /Acessos negados/ })).toHaveCount(0);
    await page.getByRole('button', { name: /Mensagens do site não lidas/ }).click();
    await expect(page).toHaveURL(/section=inbox/);
    await expect(page.getByRole('button', { name: /Não lidas/ })).toHaveAttribute('aria-pressed', 'true');
    await page.goBack();
    await expect(page.getByText('Empresas ativas')).toBeVisible();
  });

  test('a busca rápida abre seções e empresas pelo teclado', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await setup(page);
    await page.goto('/platform-admin');
    await expect(page.getByText('Empresas ativas')).toBeVisible();
    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog', { name: 'Buscar no Admin Global' });
    await expect(palette).toBeVisible();
    await page.keyboard.type('equipe');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Equipe interna' })).toBeVisible();
    await page.keyboard.press('Control+k');
    await page.keyboard.type('norte');
    await expect(page.getByRole('option', { name: /Operações Norte/ })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Operações Norte' })).toBeVisible();
  });

  test('cada papel vê só as seções que pode abrir', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await setup(page, { me: { ...owner, roles: [{ code: 'PLATFORM_AUDITOR', name: 'Auditor' }], permissions: ['platform.dashboard.view', 'platform.companies.view', 'platform.audit_logs.view'] } });
    await page.goto('/platform-admin?section=team');
    const nav = page.getByRole('navigation', { name: 'Seções do Admin Global' });
    await expect(nav.getByRole('button', { name: 'Empresas' })).toBeVisible();
    await expect(nav.getByRole('button', { name: 'Equipe interna' })).toHaveCount(0);
    await expect(nav.getByRole('button', { name: /Caixa de entrada/ })).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: /Aldo/ })).toBeVisible();
  });

  test('senha temporária exige a troca antes de abrir o portal', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const calls = await setup(page, { me: { ...owner, passwordResetRequired: true } });
    await page.goto('/platform-admin');
    await expect(page.getByRole('heading', { name: 'Defina a sua senha' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Atalhos do Admin Global' })).toHaveCount(0);
    await page.getByLabel('Senha temporária', { exact: true }).fill('Temp-1234567');
    await page.getByLabel('Nova senha', { exact: true }).fill('curta');
    await expect(page.getByRole('button', { name: 'Salvar nova senha' })).toBeDisabled();
    await page.getByLabel('Nova senha', { exact: true }).fill('Cerrado-Goiano-2027');
    await page.getByLabel('Repita a nova senha', { exact: true }).fill('Cerrado-Goiano-2027');
    await page.getByRole('button', { name: 'Salvar nova senha' }).click();
    await expect(page.getByRole('heading', { level: 1, name: /Aldo/ })).toBeVisible();
    expect(calls.find((call) => call.path === '/platform-admin/auth/change-password')?.body).toEqual({ currentPassword: 'Temp-1234567', newPassword: 'Cerrado-Goiano-2027' });
  });

  test('convidar membro mostra a senha temporária uma única vez', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const calls = await setup(page);
    await page.goto('/platform-admin?section=team');
    await page.getByRole('button', { name: 'Convidar membro' }).click();
    const dialog = page.getByRole('dialog', { name: 'Convidar membro da equipe' });
    await dialog.getByLabel('Nome').fill('Carla Souza');
    await dialog.getByLabel('E-mail').fill('carla@example.test');
    await dialog.getByRole('button', { name: 'Convidar' }).click();
    const secret = page.getByRole('dialog', { name: 'Membro convidado' });
    await expect(secret.getByText('Xk7pQ2mN9vR4tA')).toBeVisible();
    expect(calls.find((call) => call.path === '/platform-admin/team' && call.method === 'POST')?.body).toMatchObject({ name: 'Carla Souza', email: 'carla@example.test', roleCodes: ['TECHNICAL_SUPPORT'] });
    await secret.getByRole('button', { name: 'Concluir' }).click();
    await expect(secret).toBeHidden();
  });

  test('nova empresa valida o formulário e envia o contrato', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const calls = await setup(page);
    await page.goto('/platform-admin?section=companies');
    await page.getByRole('button', { name: 'Nova empresa' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nova empresa' });
    await dialog.getByRole('button', { name: 'Cadastrar empresa' }).click();
    await expect(dialog.getByText('Informe a razão social.')).toBeVisible();
    await dialog.getByLabel('Razão social').fill('Indústria Alfa Ltda');
    await dialog.getByLabel('CNPJ').fill('11222333000181');
    await expect(dialog.getByLabel('CNPJ')).toHaveValue('11.222.333/0001-81');
    await dialog.getByLabel('Fim do contrato').fill('2027-06-30');
    await dialog.getByRole('button', { name: 'Cadastrar empresa' }).click();
    await expect(dialog).toBeHidden();
    expect(calls.find((call) => call.path === '/platform-admin/companies' && call.method === 'POST')?.body).toMatchObject({ name: 'Indústria Alfa Ltda', cnpj: '11.222.333/0001-81', contractEndsAt: '2027-06-30', planCode: 'ESSENCIAL', lifecycleStatus: 'IMPLEMENTATION' });
  });

  test('sessões das empresas podem ser encerradas por dispositivo', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const calls = await setup(page);
    await page.goto('/platform-admin?section=security');
    await expect(page.getByText('Safari no iPhone', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Encerrar', exact: true }).click();
    await page.getByRole('dialog', { name: 'Encerrar sessão?' }).getByRole('button', { name: 'Encerrar' }).click();
    await expect.poll(() => calls.some((call) => call.method === 'POST' && call.path === '/platform-admin/sessions/company/5b3e0e6e-9a1f-4c36-9df4-2f0bf3a7a111/revoke')).toBe(true);
  });

  test('o tema escuro troca as superfícies do portal', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await setup(page);
    await page.goto('/platform-admin');
    await expect(page.getByText('Empresas ativas')).toBeVisible();
    await page.getByRole('button', { name: 'Usar tema escuro' }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    const background = await page.getByText('Saúde da plataforma').evaluate((element) => getComputedStyle(element.closest('section')!).backgroundColor);
    expect(background).not.toBe('rgb(255, 255, 255)');
  });

  test('só o conteúdo rola: o menu continua até o fim da tela', async ({ page }) => {
    await setup(page);
    for (const viewport of [{ width: 1920, height: 880 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      await page.goto('/platform-admin');
      await expect(page.getByText('Saúde da plataforma')).toBeVisible();
      await expect(page.getByRole('table', { name: /Entradas por dia/ })).toBeAttached();
      const main = page.locator('#admin-content');
      expect(await main.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
      // Leva o conteúdo e a página até o fim: a página em si não pode se mover.
      await main.evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      expect(await page.evaluate(() => [window.scrollY, document.documentElement.scrollHeight])).toEqual([0, viewport.height]);
      const edge = viewport.width >= 1024
        ? page.locator('aside').filter({ has: page.getByRole('navigation', { name: 'Seções do Admin Global' }) })
        : page.getByRole('navigation', { name: 'Atalhos do Admin Global' });
      const box = await edge.boundingBox();
      expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBe(viewport.height);
    }
  });

  test('no celular a navegação e as telas cabem na largura', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await setup(page);
    for (const section of ['', '?section=companies', '?section=inbox', '?section=security', '?section=team', '?section=account', '?section=plans']) {
      await page.goto(`/platform-admin${section}`);
      await expect(page.getByRole('navigation', { name: 'Atalhos do Admin Global' })).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    }
  });
});
