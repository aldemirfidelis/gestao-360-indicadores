'use client';

import { useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/select';
import { ConfirmDialog } from '@/components/platform/confirm-dialog';
import { SecondarySection } from '@/components/platform/secondary-section';
import { platformAdminApi } from '@/lib/platform-admin-api';
import { cn } from '@/lib/utils';
import { useAdmin } from '../admin-context';
import { apiErrorMessage, companyDisplayName } from '../admin-format';
import type { BusinessModuleRow, MatrixCompany, MatrixPlan, ModuleCatalog } from '../admin-types';
import { Empty, ErrorBlock, LoadingBlock, PageIntro, Panel, Pill, SearchField } from '../admin-ui';

/**
 * Modo de uma aba para a empresa: segue o plano, ou exceção manual (liberada,
 * somente leitura, bloqueada); "misto" quando os módulos da aba divergem.
 */
type TabMode = 'plan' | 'liberado' | 'leitura' | 'bloqueado' | 'misto';

const MODE_TO_STATUS: Record<Exclude<TabMode, 'misto'>, string> = {
  plan: 'HERDADO_DO_PLANO',
  liberado: 'ATIVO',
  leitura: 'SOMENTE_LEITURA',
  bloqueado: 'BLOQUEADO',
};

function modeOfStatus(status: string): Exclude<TabMode, 'misto'> {
  const normalized = status.toUpperCase();
  if (normalized === 'HERDADO_DO_PLANO') return 'plan';
  if (['SOMENTE_LEITURA', 'READ_ONLY'].includes(normalized)) return 'leitura';
  if (['BLOQUEADO', 'SUSPENSO', 'BLOCKED', 'SUSPENDED', 'INATIVO', 'INACTIVE', 'DESCONTINUADO', 'DISCONTINUED'].includes(normalized)) return 'bloqueado';
  return 'liberado';
}

function deriveMode(company: MatrixCompany, members: string[]): TabMode {
  const modes = new Set(members.map((code) => modeOfStatus(company.modules.find((module) => module.moduleCode === code)?.status ?? 'HERDADO_DO_PLANO')));
  if (modes.size === 0) return 'plan';
  return modes.size === 1 ? [...modes][0] : 'misto';
}

function ModePill({ mode, inPlan }: { mode: TabMode; inPlan: boolean }) {
  if (mode === 'plan') return inPlan ? <Pill tone="green" dot>No plano</Pill> : <Pill tone="gray" dot>Fora do plano</Pill>;
  if (mode === 'liberado') return <Pill tone="yellow" title="Liberada manualmente, fora da regra do plano">Exceção: liberada</Pill>;
  if (mode === 'leitura') return <Pill tone="yellow" title="Somente leitura, fora da regra do plano">Exceção: leitura</Pill>;
  if (mode === 'bloqueado') return <Pill tone="red" title="Bloqueada manualmente, fora da regra do plano">Exceção: bloqueada</Pill>;
  return <Pill tone="red" title="Os módulos internos da aba estão em estados diferentes. Escolha uma opção para unificar.">Misto</Pill>;
}

export function ModulesSection() {
  const queryClient = useQueryClient();
  const { can, setParams } = useAdmin();
  const params = useSearchParams();
  const focusCompany = params.get('company');
  const [onlyExceptions, setOnlyExceptions] = useState(false);
  const [search, setSearch] = useState('');
  const [mobileCompanyId, setMobileCompanyId] = useState('');
  const [realignTarget, setRealignTarget] = useState<MatrixCompany | null>(null);
  const canManage = can('platform.modules.manage');

  const matrix = useQuery({
    queryKey: ['platform-admin', 'module-matrix'],
    queryFn: () => platformAdminApi<{ modules: ModuleCatalog[]; plans: MatrixPlan[]; companies: MatrixCompany[] }>('/module-matrix'),
  });
  const business = useQuery({
    queryKey: ['platform-admin', 'business-modules'],
    queryFn: () => platformAdminApi<BusinessModuleRow[]>('/business-modules'),
    staleTime: 5 * 60_000,
  });
  const update = useMutation({
    mutationFn: ({ companyId, businessCode, status }: { companyId: string; businessCode: string; status: string }) =>
      platformAdminApi(`/companies/${companyId}/business-modules/${businessCode}`, { method: 'PATCH', json: { status, reason: `Aba ${businessCode} → ${status}` } }),
    onSuccess: () => {
      toast.success('Acesso da aba atualizado.');
      void queryClient.invalidateQueries({ queryKey: ['platform-admin', 'module-matrix'] });
      void queryClient.invalidateQueries({ queryKey: ['platform-admin', 'companies'] });
      void queryClient.invalidateQueries({ queryKey: ['platform-admin', 'company'] });
    },
    onError: (error) => toast.error(apiErrorMessage(error, 'Não foi possível atualizar a aba.')),
  });
  const realign = useMutation({
    mutationFn: (company: MatrixCompany) => platformAdminApi(`/companies/${company.id}/modules/apply-plan/${company.planCode}`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('Empresa realinhada ao plano. As exceções manuais foram removidas.');
      void queryClient.invalidateQueries({ queryKey: ['platform-admin'] });
    },
    onError: (error) => toast.error(apiErrorMessage(error, 'Não foi possível realinhar ao plano.')),
  });

  const tabs = useMemo(() => [...(business.data ?? [])].sort((a, b) => a.menuOrder - b.menuOrder), [business.data]);
  const planByCode = useMemo(() => new Map((matrix.data?.plans ?? []).map((plan) => [plan.code, plan])), [matrix.data?.plans]);
  const hasException = (company: MatrixCompany) => tabs.some((tab) => deriveMode(company, tab.members) !== 'plan');
  const companies = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (matrix.data?.companies ?? []).filter((company) =>
      (!focusCompany || company.id === focusCompany) &&
      (!onlyExceptions || tabs.some((tab) => deriveMode(company, tab.members) !== 'plan')) &&
      (!term || companyDisplayName(company).toLowerCase().includes(term)),
    );
  }, [focusCompany, matrix.data?.companies, onlyExceptions, search, tabs]);

  if (matrix.isLoading || business.isLoading) return <><PageIntro section="modules" /><LoadingBlock rows={6} /></>;
  if (matrix.isError || business.isError) {
    return <><PageIntro section="modules" /><ErrorBlock message={apiErrorMessage(matrix.error ?? business.error, 'Não foi possível carregar a matriz.')} onRetry={() => { void matrix.refetch(); void business.refetch(); }} /></>;
  }
  const allCompanies = matrix.data?.companies ?? [];
  const mobileCompany = allCompanies.find((company) => company.id === (mobileCompanyId || focusCompany)) ?? allCompanies[0];

  function control(company: MatrixCompany, tab: BusinessModuleRow) {
    const mode = deriveMode(company, tab.members);
    const inPlan = tab.core || (planByCode.get(company.planCode)?.businessModules.includes(tab.code) ?? false);
    return (
      <div className="flex min-w-0 flex-col items-start gap-1.5">
        <ModePill mode={mode} inPlan={inPlan} />
        <NativeSelect
          aria-label={`Acesso a ${tab.name}`}
          className="h-10 rounded-lg text-xs lg:h-9"
          value={mode === 'misto' ? '' : MODE_TO_STATUS[mode]}
          disabled={!canManage || update.isPending || realign.isPending}
          onChange={(event) => {
            if (event.target.value) update.mutate({ companyId: company.id, businessCode: tab.code, status: event.target.value });
          }}
        >
          {mode === 'misto' && <option value="">Misto · escolha para unificar</option>}
          <option value="HERDADO_DO_PLANO">Seguir o plano ({inPlan ? 'liberada' : 'bloqueada'})</option>
          <option value="ATIVO">Liberar (exceção)</option>
          <option value="SOMENTE_LEITURA">Somente leitura (exceção)</option>
          <option value="BLOQUEADO">Bloquear (exceção)</option>
        </NativeSelect>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageIntro section="modules" />

      <SecondarySection title="Como funciona o acesso às abas">
        <div className="space-y-2 text-sm leading-relaxed text-muted-foreground">
          <p><strong className="text-foreground">1. Plano da empresa:</strong> define as abas liberadas. É escolhido no cadastro da empresa; ao trocá-lo, as abas realinham na hora.</p>
          <p><strong className="text-foreground">2. Exceções desta tela:</strong> liberam uma aba fora do plano, deixam somente leitura ou bloqueiam qualquer aba, inclusive as padrão (Meu Dia, Tarefas, Atendimento, Administração). “Voltar ao plano” remove todas as exceções da empresa.</p>
          <p><strong className="text-foreground">3. Perfil e permissões do usuário:</strong> dentro do que a empresa tem, decidem o que cada pessoa vê. A visibilidade por área limita os dados às áreas de cada um.</p>
          <p className="text-xs">Login, permissões, configurações, auditoria e ajuda nunca são bloqueados: sem eles o cliente não entraria nem poderia ser reconfigurado. Abas de módulos suspensos no produto não aparecem aqui.</p>
        </div>
      </SecondarySection>

      <Panel
        title="Abas por empresa"
        description={focusCompany ? 'Mostrando uma empresa.' : `${allCompanies.length} empresa(s).`}
        actions={focusCompany ? <Button size="sm" variant="outline" onClick={() => setParams({ company: null })}>Ver todas as empresas</Button> : undefined}
        bodyClassName="p-0 sm:p-0"
      >
        <div className="space-y-3 p-3 lg:hidden">
          {mobileCompany ? (
            <>
              <label className="grid gap-1.5 text-xs font-medium">
                Empresa para módulos
                <NativeSelect value={mobileCompany.id} onChange={(event) => setMobileCompanyId(event.target.value)} className="h-11 rounded-xl">
                  {allCompanies.map((company) => <option key={company.id} value={company.id}>{companyDisplayName(company)}</option>)}
                </NativeSelect>
              </label>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">Plano {planByCode.get(mobileCompany.planCode)?.name ?? mobileCompany.planCode}</span>
                {canManage && <Button size="sm" variant="outline" disabled={realign.isPending || !hasException(mobileCompany)} onClick={() => setRealignTarget(mobileCompany)}>Voltar ao plano</Button>}
              </div>
              <ul className="space-y-2.5">
                {tabs.map((tab) => (
                  <li key={tab.code} className="rounded-xl border bg-background/60 p-3">
                    <p className="mb-1.5 break-words text-sm font-semibold">{tab.name}{tab.core && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(padrão)</span>}</p>
                    {control(mobileCompany, tab)}
                  </li>
                ))}
              </ul>
            </>
          ) : <p className="text-sm text-muted-foreground">Nenhuma empresa cadastrada.</p>}
        </div>

        <div className="hidden lg:block">
          <div className="flex flex-wrap items-center gap-3 border-b border-border/70 p-4">
            <SearchField value={search} onChange={setSearch} label="Filtrar empresas da matriz" placeholder="Filtrar empresas" className="w-72" />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-[hsl(var(--primary))]" checked={onlyExceptions} onChange={(event) => setOnlyExceptions(event.target.checked)} />
              Só empresas com exceções
            </label>
          </div>
          {companies.length === 0 ? <div className="p-4"><Empty title="Nenhuma empresa para mostrar" /></div> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr className="border-b border-border/70">
                    <th scope="col" className="sticky left-0 z-10 bg-card px-4 py-3 font-medium">Empresa</th>
                    {tabs.map((tab) => (
                      <th key={tab.code} scope="col" className="min-w-[200px] px-3 py-3 font-medium">
                        {tab.name}{tab.core && <span className="ml-1 font-normal">(padrão)</span>}
                      </th>
                    ))}
                    <th scope="col" className="px-4 py-3"><span className="sr-only">Ações</span></th>
                  </tr>
                </thead>
                <tbody>
                  {companies.map((company) => (
                    <tr key={company.id} className={cn('border-b border-border/60 align-top last:border-0', company.id === focusCompany && 'bg-primary/5')}>
                      <th scope="row" className="sticky left-0 z-10 bg-card px-4 py-3 text-left font-medium">
                        <span className="block max-w-[14rem] break-words">{companyDisplayName(company)}</span>
                        <span className="text-xs font-normal text-muted-foreground">Plano {planByCode.get(company.planCode)?.name ?? company.planCode}</span>
                      </th>
                      {tabs.map((tab) => <td key={tab.code} className="px-3 py-3">{control(company, tab)}</td>)}
                      <td className="px-4 py-3 text-right">
                        {canManage && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="whitespace-nowrap"
                            disabled={!hasException(company) || realign.isPending}
                            title={hasException(company) ? 'Remove as exceções manuais e volta a seguir o plano' : 'Sem exceções: a empresa já segue o plano'}
                            onClick={() => setRealignTarget(company)}
                          >
                            Voltar ao plano
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Panel>

      <CompanyPagesPanel companies={allCompanies} initialCompanyId={focusCompany} canManage={canManage} />

      <Panel title="Abas incluídas em cada plano" description="Referência rápida. Para mudar a composição, edite o plano em Planos.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b border-border/70">
                <th scope="col" className="py-2.5 pr-4 font-medium">Aba</th>
                {(matrix.data?.plans ?? []).map((plan) => <th key={plan.code} scope="col" className="px-3 py-2.5 text-center font-medium">{plan.name}</th>)}
              </tr>
            </thead>
            <tbody>
              {tabs.map((tab) => (
                <tr key={tab.code} className="border-b border-border/60 last:border-0">
                  <th scope="row" className="py-2.5 pr-4 text-left font-medium">{tab.name}{tab.core && <span className="ml-1.5 text-xs font-normal text-muted-foreground">padrão</span>}</th>
                  {(matrix.data?.plans ?? []).map((plan) => {
                    const included = tab.core || plan.businessModules.includes(tab.code);
                    return (
                      <td key={plan.code} className="px-3 py-2.5 text-center">
                        {included ? <Pill tone="green">Incluída</Pill> : <span className="text-muted-foreground" aria-label="Não incluída">—</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <ConfirmDialog
        open={realignTarget !== null}
        onOpenChange={(open) => !open && setRealignTarget(null)}
        title="Voltar ao plano?"
        description={realignTarget ? `Todas as exceções manuais de "${companyDisplayName(realignTarget)}" serão removidas e as abas voltarão a seguir o plano ${planByCode.get(realignTarget.planCode)?.name ?? realignTarget.planCode}.` : undefined}
        confirmLabel="Voltar ao plano"
        onConfirm={async () => {
          if (realignTarget) await realign.mutateAsync(realignTarget).catch(() => undefined);
        }}
      />
    </div>
  );
}

interface CompanyPageRow {
  code: string;
  name: string;
  route: string | null;
  moduleCode: string | null;
  companyStatus: string;
}

/** Telas por empresa: tira UMA tela de UM cliente sem afetar os demais. */
function CompanyPagesPanel({ companies, initialCompanyId, canManage }: { companies: MatrixCompany[]; initialCompanyId: string | null; canManage: boolean }) {
  const queryClient = useQueryClient();
  const [companyId, setCompanyId] = useState('');
  const [search, setSearch] = useState('');
  const selectedId = companyId || initialCompanyId || companies[0]?.id || '';
  const pages = useQuery({
    queryKey: ['platform-admin', 'company-pages', selectedId],
    enabled: Boolean(selectedId),
    queryFn: () => platformAdminApi<{ pages: CompanyPageRow[] }>(`/companies/${selectedId}/pages`),
  });
  const update = useMutation({
    mutationFn: ({ pageCode, status }: { pageCode: string; status: string }) =>
      platformAdminApi(`/companies/${selectedId}/pages/${pageCode}`, { method: 'PATCH', json: { status, reason: `Tela ${pageCode} → ${status}` } }),
    onSuccess: () => {
      toast.success('Acesso à tela atualizado.');
      void queryClient.invalidateQueries({ queryKey: ['platform-admin', 'company-pages', selectedId] });
    },
    onError: (error) => toast.error(apiErrorMessage(error, 'Não foi possível atualizar a tela.')),
  });

  const term = search.trim().toLowerCase();
  const rows = (pages.data?.pages ?? []).filter((page) => !term || [page.name, page.route, page.moduleCode].some((value) => (value ?? '').toLowerCase().includes(term)));
  const blocked = (pages.data?.pages ?? []).filter((page) => page.companyStatus === 'BLOQUEADO').length;

  const control = (page: CompanyPageRow) => (
    <NativeSelect
      className="h-10 rounded-lg text-xs lg:h-9 lg:w-56"
      aria-label={`Acesso à tela ${page.name}`}
      value={page.companyStatus}
      disabled={!canManage || update.isPending}
      onChange={(event) => update.mutate({ pageCode: page.code, status: event.target.value })}
    >
      <option value="HERDADO_DO_MODULO">Seguir a aba</option>
      <option value="ATIVO">Liberar (exceção)</option>
      <option value="BLOQUEADO">Bloquear nesta empresa</option>
    </NativeSelect>
  );

  return (
    <Panel title="Telas bloqueadas por empresa" description="O bloqueio tira a tela do menu e impede abrir o endereço dela. Para bloquear também os dados, use as abas acima.">
      <div className="mb-3 grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]">
        <NativeSelect aria-label="Empresa para telas" className="h-10 rounded-xl" disabled={companies.length === 0 || update.isPending} value={selectedId} onChange={(event) => setCompanyId(event.target.value)}>
          {companies.map((company) => <option key={company.id} value={company.id}>{companyDisplayName(company)}</option>)}
        </NativeSelect>
        <SearchField value={search} onChange={setSearch} label="Buscar telas por empresa" placeholder="Tela, endereço ou módulo" />
        <span className="text-xs text-muted-foreground" aria-live="polite">{blocked > 0 ? `${blocked} tela(s) bloqueada(s)` : 'Nenhuma tela bloqueada'}</span>
      </div>
      {pages.isLoading && <LoadingBlock />}
      {pages.isError && <ErrorBlock message="Não foi possível carregar as telas desta empresa." onRetry={() => void pages.refetch()} />}
      {pages.data && rows.length === 0 && <Empty title="Nenhuma tela encontrada" />}
      {rows.length > 0 && (
        <ul className="divide-y divide-border/70 rounded-xl border lg:max-h-[28rem] lg:overflow-y-auto">
          {rows.map((page) => (
            <li key={page.code} className="flex flex-col gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  {page.name}
                  {page.companyStatus === 'BLOQUEADO' && <Pill tone="red">Bloqueada</Pill>}
                  {page.companyStatus === 'ATIVO' && <Pill tone="yellow">Liberada por exceção</Pill>}
                </p>
                <p className="break-words text-xs text-muted-foreground">{[page.route, page.moduleCode].filter(Boolean).join(' · ')}</p>
              </div>
              {control(page)}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
