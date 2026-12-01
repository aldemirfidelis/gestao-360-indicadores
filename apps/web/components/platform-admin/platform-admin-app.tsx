'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { ConnectivityNotice } from '@/components/pwa/pwa-manager';
import { BrandLogo } from '@/components/brand/brand-logo';
import { ApiError } from '@/lib/api-error';
import {
  clearPlatformAdminTokens,
  getPlatformAdminAccessToken,
  getPlatformAdminRefreshToken,
  platformAdminApi,
} from '@/lib/platform-admin-api';
import { AdminContext, type AdminContextValue, type NavigateParams } from './admin-context';
import { AdminCommandPalette } from './admin-command-palette';
import { CompanySwitcherDialog } from './admin-company-switcher';
import { AdminHeader } from './admin-header';
import { AdminMobileNav, AdminSidebar } from './admin-navigation';
import { PasswordChangeGate } from './admin-password-form';
import { hasPlatformPermission, initialSection, sectionByKey, sectionHref, visibleSections, type SectionKey } from './admin-sections';
import type { CompanyListResponse, InboxSummary, PlatformProfile } from './admin-types';
import { LoadingBlock } from './admin-ui';

const PLATFORM_COMPANY_CONTEXT_KEY = 'g360.platformAdmin.companyId';
const PORTAL_ADMIN_TAB_KEY = 'g360.platformAdmin.portalTab';
const PORTAL_ADMIN_TAB_EVENT = 'platform-admin:portal-tab';
const PLATFORM_NEW_USER_REQUEST_KEY = 'g360.platformAdmin.newUserRequest';
const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? '1.0.0+dev';

/**
 * Raízes de queryKey que dependem da empresa selecionada (cabeçalho
 * `x-platform-company-id`). São descartadas ao trocar de empresa para nunca
 * mostrar, nem por um instante, dados da empresa anterior.
 */
const COMPANY_SCOPED_QUERY_ROOTS = new Set<string>([
  'admin',
  'access-areas',
  'access-modules',
  'access-matrix',
  'access-simulate',
  'access-user-areas',
  'users',
  'users-list',
  'orgnodes',
  'ext-connectors',
  'ext-keys',
  'ext-logs',
  'platform-admin-company-audit',
  'db-admin',
  'prize-connectors',
  'prize-jobs',
  'lgpd',
]);

function SectionLoading() {
  return <LoadingBlock rows={5} label="Carregando seção…" />;
}

const DashboardSection = dynamic(() => import('./sections/dashboard-section').then((m) => m.DashboardSection), { loading: SectionLoading });
const InboxSection = dynamic(() => import('./sections/inbox-section').then((m) => m.InboxSection), { loading: SectionLoading });
const CompaniesSection = dynamic(() => import('./sections/companies-section').then((m) => m.CompaniesSection), { loading: SectionLoading });
const PlansSection = dynamic(() => import('./sections/plans-section').then((m) => m.PlansSection), { loading: SectionLoading });
const ModulesSection = dynamic(() => import('./sections/modules-section').then((m) => m.ModulesSection), { loading: SectionLoading });
const SecuritySection = dynamic(() => import('./sections/security-section').then((m) => m.SecuritySection), { loading: SectionLoading });
const TeamSection = dynamic(() => import('./sections/team-section').then((m) => m.TeamSection), { loading: SectionLoading });
const AccountSection = dynamic(() => import('./sections/account-section').then((m) => m.AccountSection), { loading: SectionLoading });
const SystemSection = dynamic(() => import('./sections/system-section').then((m) => m.SystemSection), { loading: SectionLoading });
const AuditSection = dynamic(() => import('./sections/audit-section').then((m) => m.AuditSection), { loading: SectionLoading });
const CompanyAuditSection = dynamic(() => import('./sections/company-audit-section').then((m) => m.CompanyAuditSection), { loading: SectionLoading });
const EmailSection = dynamic(() => import('./sections/email-section').then((m) => m.EmailSection), { loading: SectionLoading });
const SeoSection = dynamic(() => import('./sections/seo-section').then((m) => m.SeoSection), { loading: SectionLoading });
const DatabaseSection = dynamic(() => import('./sections/database-section').then((m) => m.DatabaseSection), { loading: SectionLoading });
const SiteVisitorsSection = dynamic(() => import('./site-visitors-section').then((m) => m.SiteVisitorsSection), { loading: SectionLoading });
const EmbeddedSection = dynamic(() => import('./sections/embedded-sections').then((m) => m.EmbeddedSection), { loading: SectionLoading });

export function PlatformAdminApp() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const me = useQuery({
    queryKey: ['platform-admin', 'me'],
    queryFn: () => platformAdminApi<PlatformProfile>('/auth/me'),
    retry: false,
  });

  useEffect(() => {
    if (!getPlatformAdminAccessToken()) router.replace('/platform-admin/login');
  }, [router]);

  useEffect(() => {
    if (me.error instanceof ApiError && (me.error.status === 401 || me.error.status === 403)) {
      clearPlatformAdminTokens();
      queryClient.clear();
      router.replace('/platform-admin/login');
    }
  }, [me.error, queryClient, router]);

  const logout = useCallback(async () => {
    const refreshToken = getPlatformAdminRefreshToken();
    await platformAdminApi('/auth/logout', { method: 'POST', json: { refreshToken } }).catch(() => undefined);
    if (refreshToken !== getPlatformAdminRefreshToken()) return;
    clearPlatformAdminTokens();
    queryClient.clear();
    router.replace('/platform-admin/login');
  }, [queryClient, router]);

  // Sem sessão confirmada nada monta: as seções disparariam consultas sem token antes de ir ao login.
  if (me.isError && !(me.error instanceof ApiError && (me.error.status === 401 || me.error.status === 403))) {
    return (
      <main className="grid min-h-dvh place-content-center gap-3 bg-background p-6 text-center">
        <BrandLogo variant="icon" size="sm" className="mx-auto" />
        <p role="alert">Não foi possível carregar o perfil administrativo.</p>
        <Button onClick={() => void me.refetch()} disabled={me.isFetching}>Tentar novamente</Button>
      </main>
    );
  }
  if (me.isLoading || !me.data) {
    return (
      <div role="status" className="grid min-h-dvh place-items-center bg-background px-4 text-center text-sm text-muted-foreground">
        <span className="flex flex-col items-center gap-3">
          <BrandLogo variant="icon" size="sm" className="animate-pulse" />
          Carregando Portal Administrativo Global…
        </span>
      </div>
    );
  }
  if (me.data.passwordResetRequired) {
    return <PasswordChangeGate me={me.data} onDone={() => void me.refetch()} onLogout={() => void logout()} />;
  }
  return <AdminWorkspace me={me.data} logout={logout} />;
}

function AdminWorkspace({ me, logout }: { me: PlatformProfile; logout: () => Promise<void> }) {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const content = useRef<HTMLElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [companyId, setCompanyIdState] = useState('');

  const permissions = me.permissions;
  const can = useCallback((permission: string) => hasPlatformPermission(permissions, permission), [permissions]);
  const needsCompanies = can('platform.companies.view');
  // Seções por empresa dependem de poder listar as empresas para escolher uma.
  const sections = useMemo(
    () => visibleSections(permissions).filter((item) => !item.companyScoped || needsCompanies),
    [needsCompanies, permissions],
  );
  const navSections = useMemo(() => sections.filter((item) => item.group !== null), [sections]);
  const requested = initialSection(searchParams.get('section'), permissions);
  const section: SectionKey = sections.some((item) => item.key === requested) ? requested : navSections[0]?.key ?? 'account';
  const meta = sectionByKey(section);

  const companies = useQuery({
    queryKey: ['platform-admin', 'company-context'],
    queryFn: () => platformAdminApi<CompanyListResponse>('/companies?take=500'),
    enabled: needsCompanies,
    staleTime: 60_000,
  });
  const inbox = useQuery({
    queryKey: ['platform-admin', 'inbox', 'summary'],
    queryFn: () => platformAdminApi<InboxSummary>('/inbox/summary'),
    enabled: can('platform.inbox.view'),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  const companyRows = useMemo(() => {
    const rows = companies.data?.rows ?? [];
    return [...rows].sort((a, b) => (a.tradeName || a.name).localeCompare(b.tradeName || b.name, 'pt-BR'));
  }, [companies.data?.rows]);

  const setCompanyId = useCallback((next: string) => {
    setCompanyIdState(next);
    try {
      window.localStorage.setItem(PLATFORM_COMPANY_CONTEXT_KEY, next);
    } catch {
      // Sem armazenamento local o contexto vale só para esta aba.
    }
    // DESCARTA (não só invalida) o cache com escopo de empresa: uma seção
    // aberta não pode exibir a empresa anterior enquanto recarrega.
    queryClient.removeQueries({ predicate: (query) => COMPANY_SCOPED_QUERY_ROOTS.has(String(query.queryKey[0] ?? '')) });
  }, [queryClient]);

  useEffect(() => {
    if (companyRows.length === 0) return;
    let stored = companyId;
    if (!stored) {
      try {
        stored = window.localStorage.getItem(PLATFORM_COMPANY_CONTEXT_KEY) ?? '';
      } catch {
        stored = '';
      }
    }
    const selected = companyRows.some((company) => company.id === stored) ? stored : companyRows[0].id;
    if (selected !== companyId) setCompanyId(selected);
  }, [companyRows, companyId, setCompanyId]);

  const navigate = useCallback((next: SectionKey, params: NavigateParams = {}) => {
    setMenuOpen(false);
    const url = sectionHref(next, params);
    if (`${window.location.pathname}${window.location.search}` !== url) window.history.pushState(null, '', url);
  }, []);

  const setParams = useCallback((params: NavigateParams, options: { push?: boolean } = {}) => {
    const search = new URLSearchParams(window.location.search);
    for (const [name, value] of Object.entries(params)) {
      if (value) search.set(name, value);
      else search.delete(name);
    }
    const query = search.toString();
    const url = query ? `/platform-admin?${query}` : '/platform-admin';
    if (options.push) window.history.pushState(null, '', url);
    else window.history.replaceState(null, '', url);
  }, []);

  useEffect(() => {
    content.current?.scrollTo({ top: 0 });
  }, [section, companyId]);

  // Ctrl/⌘ + K abre a busca de qualquer lugar do portal.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return;
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen(true);
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  // Telas embutidas do sistema da empresa pedem uma aba do banco por evento.
  useEffect(() => {
    const handleDatabaseTab = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (typeof detail === 'string') navigate('databaseAdmin', { dbTab: detail });
      else if (detail && typeof detail === 'object' && 'tab' in detail) {
        const value = detail as { tab?: unknown; table?: unknown };
        navigate('databaseAdmin', { dbTab: typeof value.tab === 'string' ? value.tab : null, table: typeof value.table === 'string' ? value.table : null });
      }
    };
    window.addEventListener('platform-admin:database-tab', handleDatabaseTab);
    return () => window.removeEventListener('platform-admin:database-tab', handleDatabaseTab);
  }, [navigate]);

  /** Links das telas embutidas (feitas para o sistema da empresa) abrem a seção equivalente aqui. */
  function handleLegacyNavigation(event: MouseEvent<HTMLElement>) {
    const anchor = (event.target as HTMLElement | null)?.closest('a[href]') as HTMLAnchorElement | null;
    if (!anchor || anchor.target === '_blank') return;
    const href = anchor.getAttribute('href');
    if (!href || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('#')) return;
    const url = new URL(anchor.href);
    if (url.origin !== window.location.origin || url.pathname.startsWith('/platform-admin')) return;
    const path = url.pathname;
    let next: SectionKey | null = null;
    let params: NavigateParams = {};
    if (path.startsWith('/settings/database')) {
      const rest = path.replace('/settings/database', '').split('/').filter(Boolean);
      next = 'databaseAdmin';
      params = { dbTab: rest[0] ?? null, table: rest[0] === 'tables' && rest[1] ? decodeURIComponent(rest[1]) : null };
    } else if (path.startsWith('/settings/portal')) next = 'portalAdmin';
    else if (path.startsWith('/settings/visibilidade')) next = 'visibilityAdmin';
    else if (path.startsWith('/settings/integracoes')) next = 'externalIntegrations';
    else if (path.startsWith('/integracoes')) {
      next = 'portalAdmin';
      try {
        window.localStorage.setItem(PORTAL_ADMIN_TAB_KEY, 'integrations');
      } catch {
        // segue sem a aba lembrada
      }
      window.dispatchEvent(new CustomEvent(PORTAL_ADMIN_TAB_EVENT, { detail: 'integrations' }));
    } else if (path.startsWith('/settings/empresas')) next = 'companies';
    else if (path.startsWith('/org')) next = 'orgStructure';
    else if (path.startsWith('/users')) {
      next = 'users';
      if (url.searchParams.get('new') === '1') {
        try {
          window.localStorage.setItem(PLATFORM_NEW_USER_REQUEST_KEY, '1');
        } catch {
          // o formulário abre manualmente
        }
      }
    } else if (path.startsWith('/audit')) next = 'companyAudit';
    else if (path.startsWith('/privacidade')) next = 'privacidade';
    else if (path === '/settings') next = 'generalSettings';
    if (!next || !sections.some((item) => item.key === next)) return;
    event.preventDefault();
    navigate(next, params);
  }

  const company = companyRows.find((row) => row.id === companyId) ?? null;
  const context: AdminContextValue = {
    me,
    can,
    section,
    navigate,
    setParams,
    companies: companyRows,
    companiesLoading: companies.isLoading,
    companyId,
    company,
    setCompanyId,
    openCompanySwitcher: () => setSwitcherOpen(true),
    openCommandPalette: () => setPaletteOpen(true),
    inbox: inbox.data ?? null,
    logout,
  };

  const companyReady = !meta.companyScoped || Boolean(company);

  return (
    <AdminContext.Provider value={context}>
      <div className="enterprise-shell mobile-workspace flex h-dvh overflow-hidden text-foreground">
        <a href="#admin-content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-card focus:p-3">Ir para o conteúdo</a>
        <AdminSidebar sections={navSections} version={APP_VERSION} />
        <div className="flex min-w-0 flex-1 flex-col">
          <AdminHeader />
          <ConnectivityNotice />
          <main
            ref={content}
            id="admin-content"
            tabIndex={-1}
            className="workspace-main min-h-0 min-w-0 flex-1 overflow-y-auto px-3.5 pb-8 pt-5 outline-none sm:px-5 lg:px-7 lg:pt-6"
            onClickCapture={handleLegacyNavigation}
          >
            <div className="mx-auto w-full min-w-0 max-w-[1440px]">
              {!companyReady ? (
                companies.isError ? (
                  <div role="alert" className="flex flex-wrap items-center gap-2 rounded-2xl border bg-card p-4 text-sm">
                    Não foi possível carregar as empresas.
                    <Button size="sm" variant="outline" onClick={() => void companies.refetch()}>Tentar novamente</Button>
                  </div>
                ) : (
                  <p role="status" className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground">
                    {companies.isLoading ? 'Carregando empresas…' : 'Cadastre ou selecione uma empresa para abrir esta seção.'}
                  </p>
                )
              ) : (
                <div key={meta.companyScoped ? `${section}:${companyId}` : section} className="min-w-0">
                  {section === 'dashboard' && <DashboardSection />}
                  {section === 'inbox' && <InboxSection />}
                  {section === 'companies' && <CompaniesSection />}
                  {section === 'plans' && <PlansSection />}
                  {section === 'modules' && <ModulesSection />}
                  {section === 'security' && <SecuritySection />}
                  {section === 'team' && <TeamSection />}
                  {section === 'account' && <AccountSection />}
                  {section === 'system' && <SystemSection />}
                  {section === 'audit' && <AuditSection />}
                  {section === 'companyAudit' && <CompanyAuditSection />}
                  {section === 'email' && <EmailSection />}
                  {section === 'seoPresence' && <SeoSection />}
                  {section === 'siteVisitors' && <SiteVisitorsSection />}
                  {section === 'databaseAdmin' && <DatabaseSection />}
                  {['users', 'orgStructure', 'visibilityAdmin', 'generalSettings', 'externalIntegrations', 'privacidade', 'portalAdmin'].includes(section) && <EmbeddedSection section={section} />}
                </div>
              )}
            </div>
          </main>
          <AdminMobileNav sections={navSections} open={menuOpen} onOpenChange={setMenuOpen} />
        </div>
        <AdminCommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} sections={sections} />
        <CompanySwitcherDialog open={switcherOpen} onOpenChange={setSwitcherOpen} />
      </div>
    </AdminContext.Provider>
  );
}
