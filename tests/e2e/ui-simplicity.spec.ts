import { expect, test, type Page } from '@playwright/test';

// Revisão de apresentação isolada: todas as respostas vêm destas fixtures,
// inclusive autenticação. Nenhuma consulta ou gravação chega ao banco.
const user = { id: 'ui-user', name: 'Usuário de exemplo', email: 'ui@example.test', role: 'SUPER_ADMIN', companyId: 'ui-company', permissions: [] };
const process = {
  id: 'ui-process', number: 1, code: 'PROC-01', name: 'Atendimento ao cliente', type: 'CORE', status: 'ACTIVE', version: '1',
  objective: 'Atender com qualidade.', description: null, orgNode: null, indicator: null, owner: user,
  orgNodeId: null, indicatorId: null, ownerUserId: user.id, areaId: null,
  suppliers: 'Cliente', inputs: 'Solicitação', outputs: 'Atendimento concluído', customers: 'Solicitante',
  stepsCount: 1, steps: [{ id: 'ui-step', order: 1, name: 'Receber solicitação', responsible: user.name, description: null }],
};
const fixtures: Record<string, unknown> = {
  '/auth/me': user,
  '/portal/config': { modules: [], pages: [], navOverrides: [], maintenance: { global: { active: false, allowSuperAdmin: true } }, flags: {}, announcements: [] },
  '/companies/me/branding': {},
  '/notifications': [], '/notifications/unread-count': { count: 0 }, '/notifications/count': { count: 0 },
  '/strategy/options': { users: [user], orgNodes: [], indicators: [] },
  '/processes': [process], '/processes/options': { orgNodes: [], users: [user], indicators: [] },
  '/processes/summary': { total: 1, active: 1, underReview: 0, withoutSteps: 0, mappedSteps: 1 },
  '/processes/governance/dashboard': {
    total: 1, documented: 1, pendingReview: 4, overdueReview: 0, withoutOwner: 0, activitiesWithoutOwner: 0,
    outsideTarget: 0, openDeviations: 0, improvementProjects: 1,
    attention: [{ id: process.id, name: process.name, reasons: ['Em revisão', 'Projeto de melhoria'] }],
  },
  '/processes/governance/pmo': { available: false, canCreate: false },
  '/projects': [], '/projects/options': { people: [user], indicators: [], categories: [] },
  '/projects/portfolio': { totalProjects: 0, activeProjects: 0, avgProgress: 0, tasksOverdue: 0, milestonesOverdue: 0, openRisks: 0, openIssues: 0, activeBudget: 0, actualCost: 0, criticalProjects: [] },
  '/projects/portfolio/execution': { curve: { hasSchedule: false, progress: null, points: [] }, tasks: [], milestones: [], totals: {} },
};

async function prepare(page: Page, demo = false, seenRelease = true) {
  await page.addInitScript((seen) => {
    localStorage.setItem('g360.accessToken', 'synthetic-ui-review');
    if (seen) localStorage.setItem('g360.novidades.1.0.0', 'fixture');
  }, seenRelease);
  await page.route('**/api/**', async (route) => {
    const key = new URL(route.request().url()).pathname.replace(/^\/api/, '');
    const body = key === '/auth/me' ? { ...user, isDemo: demo } : fixtures[key] ?? [];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
}

test('as novidades da versão aparecem uma vez por navegador', async ({ page }) => {
  await prepare(page, false, false);
  await page.goto('/processes');
  const release = page.getByRole('dialog', { name: 'Gestão 360 agora conecta tudo' });
  await expect(release).toBeVisible();
  await release.getByRole('button', { name: 'Começar' }).click();
  await expect(release).toBeHidden();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('g360.novidades.1.0.0'))).toBeTruthy();
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Processos', exact: true })).toBeEnabled();
  await expect(release).toBeHidden();
});

test('uma pendência de impacto pode ser resolvida e consultada no histórico', async ({ page }) => {
  await prepare(page);
  const item = {
    id: 'review-impact', status: 'PENDING', sourceType: 'INDICATOR', sourceTypeLabel: 'Indicador',
    sourceId: 'ui-indicator', sourceHref: '/indicators/ui-indicator', operationLabel: 'Atualização',
    changeSummary: 'Meta de atendimento revisada', affectedType: 'PROCESS', affectedTypeLabel: 'Processo',
    affectedId: process.id, affectedName: process.name, affectedHref: '/processes/ui-process',
    criticality: 'HIGH', criticalityLabel: 'Alta', responsible: user.name, createdBy: user.name,
    createdAt: '2026-11-28T15:30:00Z', canResolve: true, reason: 'Revisão da regra de cálculo',
  };
  let note: string | undefined;
  await page.route('**/api/vision360/pending-impacts?*', route => {
    const status = new URL(route.request().url()).searchParams.get('status');
    const list = note
      ? (status === 'PENDING' ? [] : [{ ...item, status: 'RESOLVED', canResolve: false, resolutionNote: note }])
      : (status === 'RESOLVED' ? [] : [item]);
    return route.fulfill({ json: list });
  });
  await page.route('**/api/vision360/impact-items/review-impact/resolve', route => {
    expect(route.request().method()).toBe('PATCH');
    note = route.request().postDataJSON().note;
    return route.fulfill({ json: { id: item.id, status: 'RESOLVED' } });
  });
  await page.goto('/central-impactos?item=review-impact');
  await expect(page.getByRole('main').getByText(process.name, { exact: true })).toBeVisible();
  const context = page.getByText('Revisão da regra de cálculo');
  await expect(context).toBeHidden();
  await page.getByText('Detalhes da mudança', { exact: true }).click();
  await expect(context).toBeVisible();
  await page.getByRole('button', { name: 'Marcar como resolvida' }).click();
  const dialog = page.getByRole('dialog', { name: 'Resolver pendência' });
  await dialog.getByRole('textbox').fill('O processo foi conferido.');
  await dialog.getByRole('button', { name: 'Confirmar resolução' }).click();
  await expect(page.getByRole('main').getByText('Nada pendente por aqui.')).toBeVisible();
  await page.getByRole('button', { name: 'Resolvidas', exact: true }).click();
  await expect(page.getByRole('main').getByText('O processo foi conferido.')).toBeVisible();
});

test('menu e notificações cabem na tela estreita e preservam a navegação', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await prepare(page);
  await page.goto('/processes');
  const menu = page.getByRole('button', { name: 'Abrir menu' });
  await menu.click();
  const drawer = page.getByRole('dialog', { name: 'Menu do Gestão 360' });
  await expect(drawer.getByText('Área de trabalho', { exact: true })).toBeVisible();
  await expect(drawer.getByRole('link', { name: 'Processos', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();

  const notifications = page.getByRole('button', { name: 'Notificações' });
  await notifications.click();
  const title = page.getByText('Notificações', { exact: true }).filter({ visible: true });
  await expect(title).toBeVisible();
  const bounds = await title.boundingBox();
  expect(bounds?.x).toBeGreaterThanOrEqual(0);
  await page.keyboard.press('Escape');
  await expect(notifications).toBeFocused();
  const help = await page.getByRole('button', { name: 'Abrir assistente de ajuda' }).boundingBox();
  const shortcuts = await page.getByRole('navigation', { name: 'Atalhos de navegação' }).boundingBox();
  expect(help && shortcuts && help.y + help.height).toBeLessThanOrEqual(shortcuts!.y);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('filtros secundários dos planos ficam sob demanda e mantêm o filtro do link', async ({ page }) => {
  await prepare(page);
  await page.route('**/api/actions/options', route => route.fulfill({ json: { indicators: [], orgNodes: [{ id: 'area-ui', name: 'Operações' }], okrObjectives: [], effectivenessStatuses: [] } }));
  await page.route('**/api/actions?*', route => route.fulfill({ json: [] }));
  await page.goto('/actions?ownerNodeId=area-ui');
  const filters = page.getByRole('button', { name: 'Filtros (1)' });
  await expect(filters).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('searchbox', { name: 'Buscar planos' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Área', exact: true })).toBeHidden();
  await filters.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('combobox', { name: 'Área', exact: true })).toHaveValue('area-ui');
  await expect(filters).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Limpar', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Área', exact: true })).toHaveValue('');
  await expect(page.getByText('Nenhum plano de ação', { exact: true })).toBeVisible();
});

test('Meu Dia deixa à vista as prioridades e permite consultar o resumo quando necessário', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await prepare(page);
  const item = {
    id: 'todo-1', itemType: 'TASK', title: 'Revisar indicadores de atendimento', summary: 'Meta mensal da operação',
    priority: 'HIGH', status: 'PENDING', sourceModule: 'tasks', sourceEntityType: 'TASK', sourceEntityId: 'todo-1',
    requiresDecision: false, overdueDays: 0,
  };
  await page.route('**/api/my-day', route => route.fulfill({ json: { summary: { pending: 1 }, items: [item], isManager: false } }));
  await page.route('**/api/my-day/items?*', route => route.fulfill({ json: { rows: [], total: 0 } }));
  await page.route('**/api/my-day/assistant', route => route.fulfill({ json: { enabled: true, disclaimer: '', summary: 'Revise a meta de abril.', recommendations: [] } }));
  await page.goto('/meu-dia');
  await expect(page.getByRole('heading', { name: 'Prioridades do dia' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Revisar indicadores de atendimento/ })).toBeInViewport();
  const assistant = page.getByText('Revise a meta de abril.');
  await expect(assistant).toBeHidden();
  await page.getByText('Resumo assistido', { exact: true }).click();
  await expect(assistant).toBeVisible();
});

test('o acervo mantém a busca visível e permite filtrar documentos pela área', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await prepare(page);
  const area = { id: 'area-ged', name: 'Controle de qualidade', type: 'AREA' };
  await page.route('**/api/documents/options', route => route.fulfill({ json: { permissions: { manage: false }, allOrgNodes: [area], typeConfigs: [] } }));
  await page.route('**/api/documents/overview', route => route.fulfill({ json: { total: 0, published: 0, expired: 0, review: 0, expiringSoon: [], mine: { reads: 0, steps: 0, changeRequests: 0 } } }));
  await page.route('**/api/documents/search?*', route => route.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 25, query: '' } }));
  await page.goto('/documents');
  await expect(page.getByRole('searchbox', { name: 'Buscar documentos' })).toBeVisible();
  const areaFilter = page.getByRole('combobox', { name: 'Área', exact: true });
  await expect(areaFilter).toBeHidden();
  await page.getByRole('button', { name: 'Filtros', exact: true }).click();
  const filtered = page.waitForRequest(request => new URL(request.url()).searchParams.get('orgNodeId') === area.id);
  await areaFilter.selectOption(area.id);
  await filtered;
  await expect(page.getByRole('button', { name: 'Filtros (1)' })).toBeVisible();
});

test('o Painel Executivo troca entre resultado mensal e acumulado com uma única seleção', async ({ page }) => {
  await prepare(page);
  const area = { id: 'area-painel', name: 'Produção', parentId: null, type: 'AREA' };
  await page.route('**/api/dashboard/areas', route => route.fulfill({ json: [area] }));
  await page.route('**/api/dashboard/area-indicators?*', route => route.fulfill({ json: [] }));
  await page.route('**/api/dashboard/area-360?*', route => route.fulfill({ json: {
    area, periodRef: '2026-11', strategy: { total: 0 }, okrs: { total: 0 },
    feeding: { total: 0, fed: 0, pending: 0 }, actions: { open: 0, overdue: 0, effectivenessPending: 0 },
    deviations: { open: 0, critical: 0, withoutPlan: 0 }, treatments: { open: 0, awaitingAnalysis: 0 },
    projects: { active: 0, late: 0 }, documents: null, processes: null, meetings: { next7Days: 0 },
  } }));
  await page.goto('/visualization');
  await expect(page.getByRole('combobox', { name: 'Área', exact: true })).toHaveValue(area.id);
  await expect(page.getByRole('radio', { name: 'Mensal' })).toBeChecked();
  const cumulative = page.waitForRequest(request => new URL(request.url()).searchParams.get('mode') === 'cumulative');
  await page.getByText('Acumulado', { exact: true }).click();
  await cumulative;
  await expect(page.getByRole('radio', { name: 'Acumulado' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Mensal' })).not.toBeChecked();
});

test('a tela de tarefas mantém suas visualizações acessíveis no celular', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await prepare(page);
  await page.route('**/api/tasks/board*', route => route.fulfill({ json: {
    board: { id: 'board-ui', key: 'primary', name: 'Equipe', columns: [] }, tasks: [],
    summary: { total: 0, mine: 0, automatic: 0, overdue: 0, executing: 0, review: 0, done: 0, progress: 0 },
  } }));
  await page.route('**/api/tasks/context', route => route.fulfill({ json: { users: [], areas: [], projects: [] } }));
  await page.goto('/tarefas');
  await expect(page.getByRole('heading', { name: 'Tarefas', exact: true })).toBeVisible();
  const view = page.getByRole('combobox', { name: 'Visualização das tarefas' });
  await expect(view).toHaveValue('kanban');
  await view.selectOption('list');
  await expect(view).toHaveValue('list');
  await expect(page).toHaveURL(/view=list/);
});

test('o mapa estratégico renderiza o objetivo e aproxima o diagrama', async ({ page }) => {
  await prepare(page);
  const perspective = { id: 'ui-perspective', kind: 'CUSTOM', name: 'Atendimento', color: '#2563eb', position: 0, active: true };
  await page.route('**/api/strategy/maps/ui-map', route => route.fulfill({ json: {
    id: 'ui-map', name: 'Mapa do atendimento', description: null, active: true,
    startsAt: '2026-01-01', endsAt: '2026-12-31', perspectives: [perspective], versions: [],
    objectives: [{
      id: 'ui-objective', mapId: 'ui-map', perspectiveId: perspective.id, perspective,
      name: 'Agilizar o atendimento', description: null, responsible: null, responsibleUserId: null, ownerNodeId: null,
      status: 'ON_TRACK', active: true, aggregateLight: 'GREEN', aggregateAttainment: null,
      weight: 1, priority: 1, position: 0, positionX: 0, positionY: 0, indicators: [],
      actionCount: 0, treatmentCount: 0, deviationCount: 0, orgNodeLinks: [], outRelations: [], inRelations: [],
    }],
  } }));
  await page.goto('/strategy/ui-map');
  const canvas = page.locator('.react-flow');
  await expect(canvas.getByText('Agilizar o atendimento', { exact: true })).toBeVisible();
  const viewport = canvas.locator('.react-flow__viewport');
  const initial = await viewport.evaluate(el => getComputedStyle(el).transform);
  await canvas.getByRole('button', { name: /zoom in/i }).click();
  await expect.poll(() => viewport.evaluate(el => getComputedStyle(el).transform)).not.toBe(initial);
});

test('uma indisponibilidade temporária do perfil permite retomar a sessão', async ({ page }) => {
  await prepare(page);
  let available = false;
  await page.route('**/api/auth/me', route =>
    route.fulfill(available ? { status: 200, json: user } : { status: 503, json: {} }));
  await page.goto('/processes');
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Não foi possível carregar seu perfil.');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('g360.accessToken'))).toBe('synthetic-ui-review');
  available = true;
  await page.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(page.getByRole('main')).toContainText('Atendimento ao cliente');
});

for (const width of [1440, 390]) {
  test.describe(`Interface sem repetição em ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('navegação e busca aceitam teclado e recuperam uma consulta após falha', async ({ page }) => {
      await prepare(page);
      let searchAvailable = false;
      await page.route('**/api/search?*', route => route.fulfill({
        status: searchAvailable ? 200 : 503,
        json: searchAvailable ? [{ id: 'busca-1', type: 'PROCESS', label: 'Atendimento encontrado', description: 'Processo', href: '/processes' }] : {},
      }));
      await page.goto('/processes');
      const skip = page.getByRole('link', { name: 'Ir para o conteúdo' });
      await skip.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('main')).toBeFocused();
      if (width > 1024) {
        const nav = page.getByRole('navigation', { name: 'Navegação principal' });
        await page.getByRole('button', { name: 'Recolher menu' }).click();
        await expect(nav.getByRole('link', { name: 'Processos', exact: true })).toHaveAttribute('aria-current', 'page');
      }
      await page.keyboard.press('Control+k');
      const search = page.getByRole('searchbox', { name: 'Busca global' });
      await expect(search).toBeFocused();
      await search.fill('atendimento');
      const searchBar = page.getByRole('banner').filter({ has: search });
      await expect(searchBar.getByRole('alert')).toContainText('Não foi possível concluir a busca.');
      await expect(page.getByText('Nada encontrado.')).toHaveCount(0);
      searchAvailable = true;
      await page.getByRole('button', { name: 'Tentar novamente' }).click();
      const result = page.getByRole('link', { name: /Atendimento encontrado/ });
      await expect(result).toBeInViewport();
      await page.keyboard.press('Tab');
      await expect(result).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(search).toBeFocused();
      await expect(result).toBeHidden();
    });

    test('Processos prioriza a lista e mantém os detalhes acessíveis pelo teclado', async ({ page }) => {
      await prepare(page);
      await page.goto('/processes');
      await expect(page.getByRole('tab', { name: 'Processos', exact: true })).toHaveAttribute('data-state', 'active');
      await expect(page.getByRole('heading', { name: 'Governança de processos', exact: true })).toHaveCount(0);
      await expect(page.getByText('Fornecedores', { exact: true })).toBeHidden();
      const expand = page.getByRole('button', { name: /PROC-01/ });
      await expand.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByText('Fornecedores', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Editar', exact: true })).toBeVisible();
      const size = await page.locator('main').evaluate(el => ({ width: el.clientWidth, scroll: el.scrollWidth }));
      expect(size.scroll).toBeLessThanOrEqual(size.width + 1);
      await page.getByRole('button', { name: 'Filtros', exact: true }).click();
      await page.getByLabel('Status', { exact: true }).selectOption('ACTIVE');
      await page.getByRole('button', { name: 'Filtros (1)', exact: true }).click();
      await expect(page.getByLabel('Status', { exact: true })).toBeHidden();
      await page.getByRole('button', { name: 'Filtros (1)', exact: true }).click();
      await expect(page.getByLabel('Status', { exact: true })).toHaveValue('ACTIVE');
      await page.getByRole('button', { name: 'Limpar filtros', exact: true }).click();
      await expect(page.getByLabel('Status', { exact: true })).toHaveValue('');
    });

    test('Governança diferencia revisão cadastral de artefatos e omite atalhos para a própria página', async ({ page }) => {
      await prepare(page);
      await page.goto('/processes');
      await page.getByRole('tab', { name: 'Governança', exact: true }).click();
      await expect(page.getByText('Artefatos em revisão', { exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Abrir processos', exact: true })).toHaveCount(0);
      await expect(page.getByText('Atividades sem responsável', { exact: true })).toHaveCount(0);
      await page.getByText('Outros dados de governança', { exact: true }).click();
      await expect(page.getByText('Atividades sem responsável', { exact: true })).toBeVisible();
    });

    test('Portfólio abre nos projetos com uma única ação de criação', async ({ page }) => {
      await prepare(page);
      await page.goto('/projects/cronograma');
      await expect(page.getByRole('tab', { name: 'Projetos', exact: true })).toHaveAttribute('data-state', 'active');
      await expect(page.getByRole('heading', { name: 'Curva S do portfólio', exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Novo projeto', exact: true })).toHaveCount(1);
      await page.getByRole('tab', { name: 'Cronograma', exact: true }).click();
      await expect(page.getByRole('tabpanel')).toBeVisible();
    });

    test('Demonstração mantém consulta e expansão sem ações de edição', async ({ page }) => {
      await prepare(page, true);
      await page.goto('/processes?focus=ui-process');
      await expect(page.getByText('Fornecedores', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Editar', exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Novo processo', exact: true })).toHaveCount(0);
    });
  });
}
