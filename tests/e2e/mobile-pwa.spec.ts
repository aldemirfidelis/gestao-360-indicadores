import { expect, test, type Page } from '@playwright/test';

const admin = { id: 'admin-ui', name: 'Marina Costa', email: 'admin@example.test', sessionId: 'session-ui', passwordResetRequired: false, roles: [{ code: 'PLATFORM_OWNER', name: 'Platform Owner' }], permissions: ['platform.*'] };
const companies = [
  { id: 'north', name: 'Operações Norte', cnpj: '00.000.001/0001-00', status: 'ACTIVE', usage: { users: 8, modules: 5 } },
  { id: 'south', name: 'Operações Sul e Centro de Distribuição', status: 'ACTIVE', usage: { users: 4, modules: 3 } },
];
const mainUser = { id: 'ui-user', name: 'Marina Costa', email: 'marina@example.test', role: 'SUPER_ADMIN', companyId: 'north', permissions: [] };
const portal = { modules: [], pages: [], navOverrides: [], maintenance: { global: { active: false } }, flags: {}, announcements: [] };

async function setup(page: Page, companySession = false) {
  await page.addInitScript((company) => {
    if (company) localStorage.setItem('g360.accessToken', 'mobile-company-fixture');
    else {
      localStorage.setItem('g360.platformAdmin.accessToken', 'mobile-admin-fixture');
      localStorage.setItem('g360.platformAdmin.refreshToken', 'mobile-admin-refresh');
    }
    localStorage.setItem('g360.novidades.1.0.0', 'mobile-fixture');
  }, companySession);
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/api/, '');
    const scope = route.request().headers()['x-platform-company-id'];
    const data: Record<string, unknown> = {
      '/auth/me': mainUser,
      '/portal/config': portal,
      '/companies/me/branding': {},
      '/my-day': { summary: { pending: 0 }, items: [] },
      '/my-day/items': { rows: [], total: 0 },
      '/platform-admin/auth/me': admin,
      '/platform-admin/companies': { rows: companies, total: companies.length },
      '/platform-admin/companies/north': { company: companies[0], profile: null, usage: {}, users: [], modules: [], logs: [] },
      '/platform-admin/dashboard': { cards: { totalCompanies: 2 }, alerts: [], charts: { modulesMostUsed: [], companiesByPlan: [] }, health: { status: 'OK', responseMs: 3, tables: 1, environment: 'local' }, recentAudit: [] },
      '/platform-admin/users': [{ id: scope ?? 'north', name: scope === 'south' ? 'Ana Souza' : 'Bruno Lima', email: scope === 'south' ? 'ana@example.test' : 'bruno@example.test', role: 'COLLABORATOR', active: true, status: 'ACTIVE', permissions: [] }],
      '/platform-admin/admin/bootstrap': { profiles: [], branches: [] },
      '/platform-admin/module-matrix': { modules: [], plans: [{ code: 'ESSENCIAL', name: 'Essencial', businessModules: [] }], companies: companies.map((company) => ({ ...company, planCode: 'ESSENCIAL', modules: [] })) },
      '/platform-admin/business-modules': [{ code: 'indicators', name: 'Indicadores', core: false, members: ['indicators'], menuOrder: 1 }],
      '/platform-admin/companies/north/pages': {
        company: companies[0],
        pages: [{ code: 'indicators', name: 'Indicadores', route: '/indicators', moduleCode: 'indicators', companyStatus: 'HERDADO_DO_MODULO' }],
      },
      '/platform-admin/inbox/contacts': [{ id: 'contact-fixture', name: 'Fernanda Dias', email: 'fernanda@empresa.example', company: 'Operações Norte', read: true, requestType: 'Comercial', message: 'Gostaria de conhecer o Gestão 360.', createdAt: '2026-11-24T15:00:00Z' }],
      '/platform-admin/inbox/summary': { unreadContacts: 0, openTickets: 0 },
    };
    await route.fulfill({ json: data[path] ?? [] });
  });
}

test('o Chromium lê os dois manifestos e seus atalhos abrem rotas ativas', async ({ page, request, context }) => {
  const browserPage = await context.newCDPSession(page);
  for (const [path, manifestPath, id, startPath] of [
    ['/login', '/icons/manifest.json', '/', '/meu-dia'],
    ['/platform-admin/login', '/icons/manifest-admin.webmanifest', '/platform-admin', '/platform-admin'],
  ]) {
    await page.goto(path);
    const manifestLinks = page.locator('head link[rel=manifest]');
    await expect(manifestLinks).toHaveCount(1);
    await expect(manifestLinks).toHaveAttribute('href', manifestPath);
    const parsed = await browserPage.send('Page.getAppManifest');
    expect(new URL(parsed.url).pathname).toBe(manifestPath);
    expect(parsed.errors).toEqual([]);
    const response = await request.get(manifestPath);
    expect(response.ok()).toBe(true);
    const manifest = await response.json();
    expect(manifest).toMatchObject({ id, display: 'standalone' });
    const urls: string[] = [manifest.start_url, ...manifest.shortcuts.map((shortcut: {url: string}) => shortcut.url)];
    expect(manifest.start_url.split('?')[0]).toBe(startPath);
    for (const url of urls) {
      expect(url.startsWith(manifest.scope)).toBe(true);
      expect((await request.get(url)).ok()).toBe(true);
    }
    for (const icon of manifest.icons) expect((await request.get(icon.src)).ok()).toBe(true);
  }
});

test('a instalação fica sob demanda e chama a API do navegador', async ({ page }) => {
  await page.addInitScript(() => {
    window.addEventListener('beforeinstallprompt', (event) => {
      if (event.isTrusted) event.stopImmediatePropagation();
    }, true);
  });
  await page.goto('/login');
  const install = page.getByRole('button', { name: 'Instalar aplicativo' });
  await expect(install).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.evaluate(() => {
    const event = new Event('beforeinstallprompt', { cancelable: true });
    Object.assign(event, {
      prompt: async () => document.body.setAttribute('data-install-requested', 'yes'),
      userChoice: Promise.resolve({ outcome: 'accepted' }),
    });
    window.dispatchEvent(event);
  });
  await install.click();
  await expect(page.locator('body')).toHaveAttribute('data-install-requested', 'yes');
});

test('o login do Admin Global oferece instruções para iOS e oculta instalação em modo instalado', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'iPhone Safari' });
    window.addEventListener('beforeinstallprompt', (event) => event.stopImmediatePropagation(), true);
  });
  await page.goto('/platform-admin/login');
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeInViewport();
  await page.getByRole('button', { name: 'Mostrar senha' }).click();
  await expect(page.getByLabel('Senha', { exact: true })).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Instalar aplicativo' }).click();
  const guide = page.getByRole('dialog', { name: 'Instalar G360 Admin' });
  await expect(guide.getByText('Adicionar à Tela de Início', { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Instalar Gestão 360' })).toHaveCount(0);
  await context.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Portal Administrativo Global' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Instalar aplicativo' })).toHaveCount(0);
});

test('o perfil no sistema principal mantém o guia de instalação aberto enquanto é usado', async ({ page }) => {
  await setup(page, true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => window.addEventListener('beforeinstallprompt', (event) => event.stopImmediatePropagation(), true));
  await page.goto('/meu-dia');
  const profile = page.getByRole('button', { name: 'Abrir perfil' });
  await profile.click();
  const install = page.getByRole('button', { name: 'Instalar aplicativo' });
  await install.click();
  const guide = page.getByRole('dialog', { name: 'Instalar Gestão 360' });
  await guide.getByText('Adicionar à tela inicial', { exact: true }).click();
  await expect(guide).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(guide).toBeHidden();
  await expect(profile).toHaveAttribute('aria-expanded', 'true');
  await expect(install).toBeFocused();
});

test('o menu móvel do Admin funciona e a empresa selecionada controla os dados de usuários', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await setup(page);
  await page.goto('/platform-admin');
  const shortcuts = page.getByRole('navigation', { name: 'Atalhos do Admin Global' });
  const menu = shortcuts.getByRole('button', { name: 'Abrir menu do Admin Global' });
  await expect(shortcuts.getByRole('button', { name: 'Painel' })).toHaveAttribute('aria-current', 'page');
  await menu.click();
  const drawer = page.getByRole('dialog', { name: 'Navegação do Admin Global' });
  await expect(drawer.getByRole('button', { name: 'Banco de dados' })).toBeVisible();
  await drawer.getByRole('button', { name: 'Módulos e telas' }).click();
  await expect(drawer).toBeHidden();
  await page.getByRole('combobox', { name: 'Empresa para módulos' }).selectOption('south');
  await expect(page.getByRole('combobox', { name: 'Acesso a Indicadores' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Acesso à tela Indicadores' })).toBeVisible();
  await shortcuts.getByRole('button', { name: 'Usuários' }).click();
  await expect(page.getByText('bruno@example.test').filter({ visible: true })).toBeVisible();
  await page.getByRole('button', { name: /Trocar empresa/ }).click();
  const switcher = page.getByRole('dialog', { name: 'Trocar empresa' });
  await switcher.getByRole('button', { name: /Operações Sul e Centro de Distribuição/ }).click();
  await expect(switcher).toBeHidden();
  await expect(page.getByText('ana@example.test').filter({ visible: true })).toBeVisible();
  await expect(page.getByText('bruno@example.test')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('empresas têm cartões e detalhes navegáveis no celular', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  await page.goto('/platform-admin?section=companies');
  await page.getByRole('button', { name: 'Ver detalhes de Operações Norte' }).click();
  const detail = page.getByRole('dialog', { name: 'Operações Norte' });
  await expect(detail).toBeVisible();
  await expect.poll(() => detail.evaluate((element) => Math.round(element.getBoundingClientRect().width))).toBe(390);
  await detail.getByRole('button', { name: 'Suspender', exact: true }).click();
  const confirmation = page.getByRole('dialog', { name: 'Suspender empresa' });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole('button', { name: 'Cancelar' }).click();
  await expect(confirmation).toBeHidden();
  await detail.getByRole('button', { name: 'Fechar' }).click();
  await expect(detail).toBeHidden();
  await expect(page.getByRole('button', { name: 'Ver detalhes de Operações Norte' })).toBeVisible();
});

test('a caixa de entrada no celular abre a mensagem e permite voltar à lista', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await setup(page);
  await page.goto('/platform-admin?section=inbox');
  await expect(page.getByRole('heading', { name: 'Contatos do site' })).toBeVisible();
  await page.getByRole('button', { name: /Fernanda Dias/ }).click();
  await expect(page.getByRole('heading', { name: 'Contatos do site' })).toBeHidden();
  await expect(page.getByRole('heading', { name: /Fernanda Dias/ })).toBeInViewport();
  await expect(page.getByRole('link', { name: 'fernanda@empresa.example' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Responder por e-mail/ })).toHaveAttribute('href', /^mailto:fernanda@empresa\.example/);
  await page.getByRole('button', { name: 'Voltar às mensagens' }).click();
  await expect(page.getByRole('button', { name: /Fernanda Dias/ })).toBeVisible();
});

test('a perda de conexão é informada no app e a navegação offline tem uma saída', async ({ page, context }) => {
  await setup(page, true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/meu-dia?source=pwa');
  await expect(page.getByRole('heading', { name: 'Prioridades do dia' })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await context.setOffline(true);
  await expect(page.getByRole('status').filter({ hasText: 'Sem conexão.' })).toBeVisible();
  const offline = await page.goto('/login?offline-check=1');
  expect(offline?.status()).toBe(503);
  expect(offline?.headers()['cache-control']).toBe('no-store');
  await expect(page.getByRole('heading', { name: 'Sem conexão' })).toBeVisible();
  await context.setOffline(false);
  await page.getByRole('link', { name: 'Tentar novamente' }).click();
  await expect(page.getByRole('heading', { name: 'Entrar na plataforma' })).toBeVisible();
});
