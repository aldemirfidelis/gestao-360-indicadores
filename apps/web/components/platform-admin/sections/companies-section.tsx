'use client';

import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Ellipsis, PackageCheck, Pencil, Plus, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { NativeSelect } from '@/components/ui/select';
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { platformAdminApi } from '@/lib/platform-admin-api';
import { cn } from '@/lib/utils';
import { useAdmin } from '../admin-context';
import {
  apiErrorMessage,
  auditActionLabel,
  companyDisplayName,
  companyStatusLabel,
  formatDate,
  formatDateOnly,
  formatDateTime,
  formatNumber,
  formatRelative,
  lifecycleLabel,
  LIFECYCLE_OPTIONS,
  lifecycleTone,
  planLabel,
  usageLabel,
  userRoleLabel,
  userStatusLabel,
  userStatusTone,
} from '../admin-format';
import type { CompanyDetail, CompanyListResponse, CompanyRow, PlanRow } from '../admin-types';
import { Empty, ErrorBlock, KeyValueList, LoadingBlock, PageIntro, Panel, Pill, SearchField, useDebouncedValue } from '../admin-ui';
import { CompanyFormDialog } from './company-form-dialog';

type StatusTarget = { company: CompanyRow; next: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE' };

const STATUS_ACTION: Record<StatusTarget['next'], string> = { ACTIVE: 'Reativar', SUSPENDED: 'Suspender', INACTIVE: 'Inativar' };
const STATUS_HELP: Record<StatusTarget['next'], string> = {
  ACTIVE: 'Os usuários da empresa voltam a entrar normalmente.',
  SUSPENDED: 'Ninguém da empresa consegue entrar até a reativação. Os dados são preservados.',
  INACTIVE: 'A empresa sai de operação. Os dados são preservados e ela pode ser reativada depois.',
};

export function CompaniesSection() {
  const queryClient = useQueryClient();
  const { can, navigate, setParams, setCompanyId } = useAdmin();
  const params = useSearchParams();
  const lifecycle = params.get('lifecycle') ?? '';
  const plan = params.get('plan') ?? '';
  const detailId = params.get('company');
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim());
  const [form, setForm] = useState<{ mode: 'create' | 'edit'; company?: CompanyRow; profile?: CompanyDetail['profile'] } | null>(null);
  const [statusTarget, setStatusTarget] = useState<StatusTarget | null>(null);

  useEffect(() => {
    if (params.get('new') === '1' && can('platform.companies.create')) {
      setForm({ mode: 'create' });
      setParams({ new: null });
    }
  }, [can, params, setParams]);

  const list = useQuery({
    queryKey: ['platform-admin', 'companies', q, lifecycle, plan],
    queryFn: () => {
      const search = new URLSearchParams({ take: '300' });
      if (q) search.set('q', q);
      if (lifecycle) search.set('lifecycle', lifecycle);
      if (plan) search.set('plan', plan);
      return platformAdminApi<CompanyListResponse>(`/companies?${search.toString()}`);
    },
    placeholderData: (previous) => previous,
  });
  const plans = useQuery({
    queryKey: ['platform-admin', 'plans'],
    queryFn: () => platformAdminApi<PlanRow[]>('/plans'),
    enabled: can('platform.plans.view'),
    staleTime: 5 * 60_000,
  });
  const planName = useMemo(() => new Map((plans.data ?? []).map((row) => [row.code, row.name])), [plans.data]);

  const changeStatus = useMutation({
    mutationFn: ({ id, next, reason }: { id: string; next: string; reason: string }) =>
      platformAdminApi(`/companies/${id}/status`, { method: 'PATCH', json: { status: next, reason: reason.trim() || null } }),
    onSuccess: () => {
      toast.success('Situação da empresa atualizada.');
      void queryClient.invalidateQueries({ queryKey: ['platform-admin'] });
    },
    onError: (error) => toast.error(apiErrorMessage(error, 'Não foi possível alterar a situação.')),
  });

  const rows = list.data?.rows ?? [];
  const canEdit = can('platform.companies.edit');
  const canSuspend = can('platform.companies.suspend');

  function manageUsers(company: CompanyRow) {
    setCompanyId(company.id);
    navigate('users');
  }

  function rowActions(company: CompanyRow) {
    const otherStatuses = (['ACTIVE', 'SUSPENDED', 'INACTIVE'] as const).filter((status) => status !== company.status);
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="size-9 rounded-lg" aria-label={`Mais ações para ${companyDisplayName(company)}`}>
            <Ellipsis className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {canEdit && <DropdownMenuItem onSelect={() => setForm({ mode: 'edit', company })}><Pencil /> Editar cadastro</DropdownMenuItem>}
          {can('platform.users.view') && <DropdownMenuItem onSelect={() => manageUsers(company)}><Users /> Gerenciar usuários</DropdownMenuItem>}
          {can('platform.modules.view') && <DropdownMenuItem onSelect={() => navigate('modules', { company: company.id })}><PackageCheck /> Módulos e telas</DropdownMenuItem>}
          {canSuspend && (
            <>
              <DropdownMenuSeparator />
              {otherStatuses.map((next) => (
                <DropdownMenuItem key={next} destructive={next !== 'ACTIVE'} onSelect={() => setStatusTarget({ company, next })}>
                  {STATUS_ACTION[next]} empresa
                </DropdownMenuItem>
              ))}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <div>
      <PageIntro
        section="companies"
        actions={can('platform.companies.create') ? <Button className="gap-2" onClick={() => setForm({ mode: 'create' })}><Plus aria-hidden="true" className="size-4" /> Nova empresa</Button> : undefined}
      />

      <Panel bodyClassName="p-0 sm:p-0">
        <div className="grid gap-2 border-b border-border/70 p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:p-4">
          <SearchField value={search} onChange={setSearch} label="Buscar empresas" placeholder="Nome, CNPJ, e-mail ou subdomínio" />
          <NativeSelect aria-label="Situação" className="h-10 rounded-xl" value={lifecycle} onChange={(event) => setParams({ lifecycle: event.target.value || null })}>
            <option value="">Todas as situações</option>
            {LIFECYCLE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </NativeSelect>
          <NativeSelect aria-label="Plano" className="h-10 rounded-xl" value={plan} onChange={(event) => setParams({ plan: event.target.value || null })}>
            <option value="">Todos os planos</option>
            {(plans.data ?? []).map((row) => <option key={row.code} value={row.code}>{row.name}</option>)}
          </NativeSelect>
        </div>

        <div className={cn('transition-opacity', list.isFetching && !list.isLoading && 'opacity-70')}>
          {list.isLoading && <LoadingBlock className="p-4" />}
          {list.isError && <div className="p-4"><ErrorBlock message={apiErrorMessage(list.error, 'Não foi possível carregar as empresas.')} onRetry={() => void list.refetch()} /></div>}
          {list.data && rows.length === 0 && (
            <div className="p-4"><Empty title="Nenhuma empresa encontrada" description={q || lifecycle || plan ? 'Ajuste a busca ou os filtros.' : 'Cadastre a primeira empresa cliente.'} /></div>
          )}

          {rows.length > 0 && (
            <>
              <p className="px-4 pt-3 text-xs text-muted-foreground" aria-live="polite">{formatNumber(list.data?.total ?? rows.length)} empresa(s)</p>
              <ul className="space-y-2.5 p-3 lg:hidden">
                {rows.map((company) => (
                  <li key={company.id} className="min-w-0 rounded-xl border bg-background/60 p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="break-words text-sm font-semibold">{companyDisplayName(company)}</h3>
                        <p className="mt-0.5 text-xs text-muted-foreground">{company.cnpj ?? 'Sem CNPJ'}</p>
                      </div>
                      <Pill tone={lifecycleTone(company.profile?.lifecycleStatus ?? company.status)} dot>{lifecycleLabel(company.profile?.lifecycleStatus ?? company.status)}</Pill>
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {planLabel(company.profile?.planCode, planName)} · {formatNumber(company.usage?.users ?? 0)} usuários · {formatNumber(company.usage?.modules ?? 0)} abas
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Button size="sm" variant="outline" className="min-h-10" onClick={() => setParams({ company: company.id }, { push: true })} aria-label={`Ver detalhes de ${companyDisplayName(company)}`}>Ver detalhes</Button>
                      {canEdit && <Button size="sm" variant="ghost" className="min-h-10 gap-1.5" onClick={() => setForm({ mode: 'edit', company })} aria-label={`Editar ${companyDisplayName(company)}`}><Pencil aria-hidden="true" className="size-4" /> Editar</Button>}
                      <span className="ml-auto">{rowActions(company)}</span>
                    </div>
                  </li>
                ))}
              </ul>

              <div className="hidden overflow-x-auto lg:block">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr className="border-b border-border/70">
                      <th scope="col" className="px-4 py-3 font-medium">Empresa</th>
                      <th scope="col" className="px-4 py-3 font-medium">Plano</th>
                      <th scope="col" className="px-4 py-3 font-medium">Situação</th>
                      <th scope="col" className="px-4 py-3 text-right font-medium">Usuários</th>
                      <th scope="col" className="px-4 py-3 text-right font-medium">Abas liberadas</th>
                      <th scope="col" className="px-4 py-3 font-medium">Último acesso</th>
                      <th scope="col" className="px-4 py-3"><span className="sr-only">Ações</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((company) => (
                      <tr key={company.id} className="border-b border-border/60 transition-colors last:border-0 hover:bg-muted/30">
                        <td className="px-4 py-3">
                          <button type="button" className="text-left font-medium hover:text-primary hover:underline" onClick={() => setParams({ company: company.id }, { push: true })}>
                            {companyDisplayName(company)}
                          </button>
                          <div className="text-xs text-muted-foreground">{[company.cnpj, company.profile?.internalCode].filter(Boolean).join(' · ') || company.name}</div>
                        </td>
                        <td className="px-4 py-3">{planLabel(company.profile?.planCode, planName)}</td>
                        <td className="px-4 py-3"><Pill tone={lifecycleTone(company.profile?.lifecycleStatus ?? company.status)} dot>{lifecycleLabel(company.profile?.lifecycleStatus ?? company.status)}</Pill></td>
                        <td className="px-4 py-3 text-right tabular-nums">{formatNumber(company.usage?.users ?? 0)}{company.maxUsers ? <span className="text-muted-foreground"> / {formatNumber(company.maxUsers)}</span> : null}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{formatNumber(company.usage?.modules ?? 0)}</td>
                        <td className="px-4 py-3 text-muted-foreground" title={formatDateTime(company.usage?.lastAccessAt)}>{company.usage?.lastAccessAt ? formatRelative(company.usage.lastAccessAt) : 'Nunca'}</td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button size="sm" variant="outline" onClick={() => setParams({ company: company.id }, { push: true })}>Detalhes</Button>
                            {rowActions(company)}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </Panel>

      <CompanyDetailSheet
        companyId={detailId}
        planName={planName}
        onClose={() => setParams({ company: null })}
        onEdit={(detail) => setForm({ mode: 'edit', company: detail.company, profile: detail.profile })}
        onStatus={(company, next) => setStatusTarget({ company, next })}
        onManageUsers={manageUsers}
      />

      <CompanyFormDialog
        open={form !== null}
        mode={form?.mode ?? 'create'}
        company={form?.company}
        profile={form?.profile ?? form?.company?.profile ?? null}
        plans={plans.data ?? []}
        onClose={() => setForm(null)}
        onSaved={(saved) => {
          setForm(null);
          void queryClient.invalidateQueries({ queryKey: ['platform-admin'] });
          if (saved?.company?.id) setParams({ company: saved.company.id });
        }}
      />

      <StatusDialog
        target={statusTarget}
        busy={changeStatus.isPending}
        onClose={() => setStatusTarget(null)}
        onConfirm={(reason) => {
          if (!statusTarget) return;
          changeStatus.mutate({ id: statusTarget.company.id, next: statusTarget.next, reason }, { onSuccess: () => setStatusTarget(null) });
        }}
      />
    </div>
  );
}

function StatusDialog({ target, busy, onClose, onConfirm }: { target: StatusTarget | null; busy: boolean; onClose: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  useEffect(() => setReason(''), [target]);
  if (!target) return null;
  const action = STATUS_ACTION[target.next];
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{action} empresa</DialogTitle>
          <DialogDescription>{companyDisplayName(target.company)}{target.company.cnpj ? ` · ${target.company.cnpj}` : ''}</DialogDescription>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">{STATUS_HELP[target.next]}</p>
        <label className="grid gap-1.5 text-xs font-medium">
          Motivo (fica na auditoria)
          <Textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Ex.: inadimplência, pedido do cliente, fim do teste" className="rounded-xl" />
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button variant={target.next === 'ACTIVE' ? 'default' : 'destructive'} onClick={() => onConfirm(reason)} disabled={busy}>
            {busy ? 'Salvando…' : action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CompanyDetailSheet({
  companyId,
  planName,
  onClose,
  onEdit,
  onStatus,
  onManageUsers,
}: {
  companyId: string | null;
  planName: Map<string, string>;
  onClose: () => void;
  onEdit: (detail: CompanyDetail) => void;
  onStatus: (company: CompanyRow, next: StatusTarget['next']) => void;
  onManageUsers: (company: CompanyRow) => void;
}) {
  const { can, navigate } = useAdmin();
  const detail = useQuery({
    queryKey: ['platform-admin', 'company', companyId],
    queryFn: () => platformAdminApi<CompanyDetail>(`/companies/${companyId}`),
    enabled: Boolean(companyId),
  });
  const data = detail.data;
  const company = data?.company;
  const lifecycle = data?.profile?.lifecycleStatus ?? company?.status;

  return (
    <Sheet open={Boolean(companyId)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent size="lg" aria-describedby={undefined} className="sm:max-w-2xl">
        <SheetHeader className="pr-14">
          <SheetTitle className="flex flex-wrap items-center gap-2 text-lg">
            <Building2 aria-hidden="true" className="size-5 text-muted-foreground" />
            {company ? companyDisplayName(company) : 'Empresa'}
          </SheetTitle>
          {company && (
            <SheetDescription className="flex flex-wrap items-center gap-2">
              {lifecycle && <Pill tone={lifecycleTone(lifecycle)} dot>{lifecycleLabel(lifecycle)}</Pill>}
              <span>{planLabel(data?.profile?.planCode, planName)}</span>
              {data?.profile?.internalCode && <span>· {data.profile.internalCode}</span>}
            </SheetDescription>
          )}
          {company && (
            <div className="flex flex-wrap gap-2 pt-2">
              {can('platform.companies.edit') && data && <Button size="sm" className="gap-1.5" onClick={() => onEdit(data)}><Pencil aria-hidden="true" className="size-4" /> Editar cadastro</Button>}
              {can('platform.users.view') && <Button size="sm" variant="outline" className="gap-1.5" onClick={() => onManageUsers(company)}><Users aria-hidden="true" className="size-4" /> Usuários</Button>}
              {can('platform.modules.view') && <Button size="sm" variant="outline" className="gap-1.5" onClick={() => navigate('modules', { company: company.id })}><PackageCheck aria-hidden="true" className="size-4" /> Módulos</Button>}
              {can('platform.companies.suspend') && (['ACTIVE', 'SUSPENDED', 'INACTIVE'] as const).filter((status) => status !== company.status).map((next) => (
                <Button key={next} size="sm" variant="ghost" className={cn(next !== 'ACTIVE' && 'text-destructive hover:text-destructive')} onClick={() => onStatus(company, next)}>{STATUS_ACTION[next]}</Button>
              ))}
            </div>
          )}
        </SheetHeader>
        <SheetBody>
          {detail.isLoading && <LoadingBlock rows={6} />}
          {detail.isError && <ErrorBlock message={apiErrorMessage(detail.error, 'Não foi possível carregar a empresa.')} onRetry={() => void detail.refetch()} />}
          {data && company && (
            <Tabs defaultValue="summary">
              <TabsList className="w-full justify-start overflow-x-auto">
                <TabsTrigger value="summary">Resumo</TabsTrigger>
                <TabsTrigger value="usage">Uso</TabsTrigger>
                <TabsTrigger value="modules">Abas</TabsTrigger>
                <TabsTrigger value="users">Usuários</TabsTrigger>
                <TabsTrigger value="history">Histórico</TabsTrigger>
              </TabsList>
              <TabsContent value="summary" className="space-y-5">
                <section>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">Cadastro</h3>
                  <KeyValueList
                    items={[
                      { label: 'Razão social', value: company.name },
                      { label: 'Nome fantasia', value: company.tradeName || '—' },
                      { label: 'CNPJ', value: company.cnpj || '—' },
                      { label: 'Segmento', value: company.segment || '—' },
                      { label: 'E-mail', value: company.email ? <a className="text-primary hover:underline" href={`mailto:${company.email}`}>{company.email}</a> : '—' },
                      { label: 'Telefone', value: company.phone || '—' },
                      { label: 'Endereço', value: [company.addressLine, company.city, company.state].filter(Boolean).join(', ') || '—' },
                    ]}
                  />
                </section>
                <section>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">Contrato e acesso</h3>
                  <KeyValueList
                    items={[
                      { label: 'Situação do acesso', value: companyStatusLabel(company.status) },
                      { label: 'Fim do contrato', value: data.profile?.contractEndsAt ? formatDateOnly(data.profile.contractEndsAt) : 'Não definido' },
                      { label: 'Responsável comercial', value: data.profile?.commercialOwner || '—' },
                      { label: 'Responsável pela implantação', value: data.profile?.implementationOwner || '—' },
                      { label: 'Contato principal', value: [data.profile?.primaryContactName, data.profile?.primaryContactEmail].filter(Boolean).join(' · ') || '—' },
                      { label: 'Limite de usuários', value: company.maxUsers ? formatNumber(company.maxUsers) : 'Sem limite' },
                      { label: 'Subdomínio', value: company.slug ? `${company.slug}.gestao360.org` : '—' },
                      { label: 'Domínio próprio', value: company.customDomain || '—' },
                      { label: 'Visibilidade por área', value: company.areaAccessEnabled === false ? 'Desativada' : 'Ativada' },
                      { label: 'Cliente desde', value: formatDate(company.createdAt) },
                    ]}
                  />
                </section>
                {company.notes && <p className="whitespace-pre-wrap rounded-xl border bg-muted/30 p-3 text-sm leading-relaxed">{company.notes}</p>}
              </TabsContent>
              <TabsContent value="usage">
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {Object.entries(data.usage).map(([key, value]) => (
                    <div key={key} className="rounded-xl border bg-card p-3">
                      <dt className="text-xs text-muted-foreground">{usageLabel(key)}</dt>
                      <dd className="mt-1 text-xl font-semibold">{formatNumber(value)}</dd>
                    </div>
                  ))}
                </dl>
              </TabsContent>
              <TabsContent value="modules">
                <ul className="divide-y divide-border/70 rounded-xl border">
                  {(data.businessModules ?? []).map((tab) => (
                    <li key={tab.code} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm">
                      <span className="min-w-0">{tab.name}{tab.core && <span className="ml-1.5 text-xs text-muted-foreground">(padrão)</span>}</span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {tab.exception && <Pill tone="yellow">Exceção</Pill>}
                        <Pill tone={tab.active ? 'green' : 'gray'} dot>{tab.active ? 'Liberada' : 'Bloqueada'}</Pill>
                      </span>
                    </li>
                  ))}
                </ul>
                {can('platform.modules.view') && <Button variant="link" className="mt-2 px-0" onClick={() => navigate('modules', { company: company.id })}>Ajustar na tela de módulos</Button>}
              </TabsContent>
              <TabsContent value="users">
                {data.users.length === 0 ? <Empty title="Nenhum usuário cadastrado" /> : (
                  <ul className="divide-y divide-border/70 rounded-xl border">
                    {data.users.map((user) => (
                      <li key={user.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-sm">
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{user.name}</span>
                          <span className="block truncate text-xs text-muted-foreground">{user.email} · {userRoleLabel(user.role)}</span>
                        </span>
                        <span className="flex items-center gap-2 text-xs text-muted-foreground">
                          {user.lastLoginAt ? formatRelative(user.lastLoginAt) : 'Nunca entrou'}
                          <Pill tone={userStatusTone(user.status)}>{userStatusLabel(user.status)}</Pill>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </TabsContent>
              <TabsContent value="history" className="space-y-5">
                {(data.statusHistory?.length ?? 0) > 0 && (
                  <section>
                    <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">Mudanças de situação</h3>
                    <ol className="space-y-2">
                      {data.statusHistory!.map((row) => (
                        <li key={row.id} className="rounded-xl border px-3.5 py-2.5 text-sm">
                          <span className="font-medium">{lifecycleLabel(row.previousStatus ?? undefined)} → {lifecycleLabel(row.newStatus)}</span>
                          <span className="block text-xs text-muted-foreground">{formatDateTime(row.createdAt)} · {row.changedByEmail ?? 'Sistema'}{row.reason ? ` · ${row.reason}` : ''}</span>
                        </li>
                      ))}
                    </ol>
                  </section>
                )}
                <section>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">Ações no Portal Admin</h3>
                  {data.logs.length === 0 ? <Empty title="Nenhuma ação registrada" /> : (
                    <ol className="space-y-2">
                      {data.logs.slice(0, 30).map((row) => (
                        <li key={row.id} className="rounded-xl border px-3.5 py-2.5 text-sm">
                          <span className="font-medium">{auditActionLabel(row.action)}</span>
                          {row.targetLabel && <span className="text-muted-foreground"> · {row.targetLabel}</span>}
                          <span className="block text-xs text-muted-foreground">{formatDateTime(row.createdAt)} · {row.userEmail ?? 'Sistema'}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              </TabsContent>
            </Tabs>
          )}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
