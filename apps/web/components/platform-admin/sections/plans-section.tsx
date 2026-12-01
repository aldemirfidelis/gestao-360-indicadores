'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { platformAdminApi } from '@/lib/platform-admin-api';
import { cn } from '@/lib/utils';
import { useAdmin } from '../admin-context';
import { apiErrorMessage, centsFromInput, formatMoney, formatNumber, formatStorageMb, moneyInputFromCents } from '../admin-format';
import type { BusinessModuleRow, CompanyListResponse, PlanRow } from '../admin-types';
import { Empty, ErrorBlock, FieldBlock, LoadingBlock, PageIntro, Pill } from '../admin-ui';

interface PlanFormState {
  code: string;
  name: string;
  description: string;
  monthly: string;
  setup: string;
  defaultUsers: string;
  defaultBranches: string;
  storageGb: string;
  supportLevel: string;
  sla: string;
  trialDays: string;
  tabs: string[];
}

const EMPTY: PlanFormState = { code: '', name: '', description: '', monthly: '0,00', setup: '0,00', defaultUsers: '', defaultBranches: '', storageGb: '', supportLevel: '', sla: '', trialDays: '', tabs: [] };

/** Aba inclusa = todos os módulos da aba estão no plano (mesma régua da API). */
function includedTabs(plan: PlanRow, tabs: BusinessModuleRow[]) {
  const included = new Set(plan.modules.filter((module) => module.included).map((module) => module.moduleCode));
  return tabs.filter((tab) => !tab.core && tab.members.length > 0 && tab.members.every((member) => included.has(member))).map((tab) => tab.code);
}

export function PlansSection() {
  const queryClient = useQueryClient();
  const { can, navigate } = useAdmin();
  const [editing, setEditing] = useState<PlanRow | 'new' | null>(null);
  const plans = useQuery({ queryKey: ['platform-admin', 'plans'], queryFn: () => platformAdminApi<PlanRow[]>('/plans') });
  const tabs = useQuery({ queryKey: ['platform-admin', 'business-modules'], queryFn: () => platformAdminApi<BusinessModuleRow[]>('/business-modules'), staleTime: 5 * 60_000 });
  const companies = useQuery({
    queryKey: ['platform-admin', 'company-context'],
    queryFn: () => platformAdminApi<CompanyListResponse>('/companies?take=500'),
    enabled: can('platform.companies.view'),
    staleTime: 60_000,
  });
  const companiesByPlan = useMemo(() => {
    const map = new Map<string, number>();
    for (const company of companies.data?.rows ?? []) {
      const code = company.profile?.planCode ?? 'ESSENCIAL';
      map.set(code, (map.get(code) ?? 0) + 1);
    }
    return map;
  }, [companies.data?.rows]);
  const businessTabs = useMemo(() => [...(tabs.data ?? [])].sort((a, b) => a.menuOrder - b.menuOrder), [tabs.data]);
  const canManage = can('platform.plans.manage');

  return (
    <div>
      <PageIntro section="plans" actions={canManage ? <Button className="gap-2" onClick={() => setEditing('new')}><Plus aria-hidden="true" className="size-4" /> Novo plano</Button> : undefined} />
      {(plans.isLoading || tabs.isLoading) && <LoadingBlock rows={4} />}
      {plans.isError && <ErrorBlock message={apiErrorMessage(plans.error, 'Não foi possível carregar os planos.')} onRetry={() => void plans.refetch()} />}
      {plans.data && plans.data.length === 0 && <Empty title="Nenhum plano cadastrado" />}
      {plans.data && tabs.data && (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {plans.data.map((plan) => {
            const planTabs = includedTabs(plan, businessTabs);
            const names = businessTabs.filter((tab) => planTabs.includes(tab.code)).map((tab) => tab.name);
            const inUse = companiesByPlan.get(plan.code) ?? 0;
            return (
              <article key={plan.code} className="flex min-w-0 flex-col rounded-2xl border bg-card p-5 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-lg font-semibold">{plan.name}</h2>
                    <p className="text-xs text-muted-foreground">{plan.code}</p>
                  </div>
                  <Pill tone={inUse > 0 ? 'blue' : 'gray'}>{inUse === 1 ? '1 empresa' : `${formatNumber(inUse)} empresas`}</Pill>
                </div>
                <p className="mt-4 text-3xl font-semibold tracking-tight">{formatMoney(plan.monthlyPriceCents)}<span className="text-sm font-normal text-muted-foreground">/mês</span></p>
                {Boolean(plan.setupPriceCents) && <p className="text-xs text-muted-foreground">Implantação {formatMoney(plan.setupPriceCents)}</p>}
                {plan.description && <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{plan.description}</p>}
                <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                  <div><dt className="text-xs text-muted-foreground">Usuários</dt><dd className="font-medium">{plan.defaultUsers ? formatNumber(plan.defaultUsers) : 'Ilimitado'}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">Armazenamento</dt><dd className="font-medium">{formatStorageMb(plan.storageLimitMb)}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">Suporte</dt><dd className="font-medium">{plan.supportLevel || '—'}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">Teste grátis</dt><dd className="font-medium">{plan.trialDays ? `${plan.trialDays} dias` : '—'}</dd></div>
                </dl>
                <div className="mt-4">
                  <p className="mb-1.5 text-xs font-medium text-muted-foreground">Abas além das padrão</p>
                  {names.length === 0 ? <p className="text-sm text-muted-foreground">Só as abas padrão.</p> : (
                    <ul className="flex flex-wrap gap-1.5">
                      {names.map((name) => <li key={name}><Pill tone="green">{name}</Pill></li>)}
                    </ul>
                  )}
                </div>
                <div className="mt-auto flex flex-wrap gap-2 pt-5">
                  {canManage && <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setEditing(plan)}><Pencil aria-hidden="true" className="size-4" /> Editar plano</Button>}
                  {inUse > 0 && can('platform.companies.view') && <Button size="sm" variant="ghost" onClick={() => navigate('companies', { plan: plan.code })}>Ver empresas</Button>}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <PlanDialog
        plan={editing === 'new' ? null : editing}
        open={editing !== null}
        tabs={businessTabs}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          void queryClient.invalidateQueries({ queryKey: ['platform-admin'] });
        }}
      />
    </div>
  );
}

function PlanDialog({ plan, open, tabs, onClose, onSaved }: { plan: PlanRow | null; open: boolean; tabs: BusinessModuleRow[]; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<PlanFormState>(EMPTY);

  useEffect(() => {
    if (!open) return;
    if (!plan) {
      setForm(EMPTY);
      return;
    }
    setForm({
      code: plan.code,
      name: plan.name,
      description: plan.description ?? '',
      monthly: moneyInputFromCents(plan.monthlyPriceCents),
      setup: moneyInputFromCents(plan.setupPriceCents),
      defaultUsers: plan.defaultUsers == null ? '' : String(plan.defaultUsers),
      defaultBranches: plan.defaultBranches == null ? '' : String(plan.defaultBranches),
      storageGb: plan.storageLimitMb == null ? '' : String(Math.round((plan.storageLimitMb / 1024) * 10) / 10).replace('.', ','),
      supportLevel: plan.supportLevel ?? '',
      sla: plan.sla ?? '',
      trialDays: plan.trialDays == null ? '' : String(plan.trialDays),
      tabs: includedTabs(plan, tabs),
    });
  }, [open, plan, tabs]);

  const monthly = centsFromInput(form.monthly);
  const setup = centsFromInput(form.setup);
  const storage = form.storageGb.trim() ? Number(form.storageGb.replace(',', '.')) : null;
  const errors = {
    code: !/^[A-Z0-9_-]{2,40}$/.test(form.code) ? 'Use de 2 a 40 letras maiúsculas, números, _ ou -.' : null,
    name: form.name.trim().length < 2 ? 'Informe o nome do plano.' : null,
    monthly: monthly === null ? 'Valor inválido. Ex.: 2.490,00' : null,
    setup: setup === null ? 'Valor inválido. Ex.: 2.500,00' : null,
    storage: storage !== null && (!Number.isFinite(storage) || storage < 0) ? 'Use um número em GB.' : null,
  };
  const invalid = Object.values(errors).some(Boolean);

  const save = useMutation({
    mutationFn: () => {
      // Membros das abas visíveis selecionadas + o que o plano já tinha fora das abas
      // visíveis (módulos suspensos no produto voltam intactos quando reativados).
      const visibleMembers = new Set(tabs.flatMap((tab) => tab.members));
      const selected = tabs.filter((tab) => tab.core || form.tabs.includes(tab.code)).flatMap((tab) => tab.members);
      const preserved = (plan?.modules ?? []).filter((module) => module.included && !visibleMembers.has(module.moduleCode)).map((module) => module.moduleCode);
      const toInt = (value: string) => (value.trim() ? Number(value.trim()) : null);
      return platformAdminApi('/plans', {
        method: 'POST',
        json: {
          code: form.code,
          name: form.name.trim(),
          description: form.description,
          monthlyPriceCents: monthly ?? 0,
          setupPriceCents: setup ?? 0,
          defaultUsers: toInt(form.defaultUsers),
          defaultBranches: toInt(form.defaultBranches),
          storageLimitMb: storage === null ? null : Math.round(storage * 1024),
          supportLevel: form.supportLevel,
          sla: form.sla,
          trialDays: toInt(form.trialDays),
          moduleCodes: Array.from(new Set([...selected, ...preserved])),
        },
      });
    },
    onSuccess: () => {
      toast.success(plan ? 'Plano atualizado.' : 'Plano criado.');
      onSaved();
    },
    onError: (error) => toast.error(apiErrorMessage(error, 'Não foi possível salvar o plano.')),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!invalid && !save.isPending) save.mutate();
  }

  const update = <K extends keyof PlanFormState>(key: K, value: PlanFormState[K]) => setForm((current) => ({ ...current, [key]: value }));
  const toggleTab = (code: string) => setForm((current) => ({ ...current, tabs: current.tabs.includes(code) ? current.tabs.filter((item) => item !== code) : [...current.tabs, code] }));

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !save.isPending && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{plan ? `Editar plano ${plan.name}` : 'Novo plano'}</DialogTitle>
          <DialogDescription>Mudanças nas abas valem na hora para as empresas que seguem este plano (exceções manuais continuam valendo).</DialogDescription>
        </DialogHeader>
        <form id="plan-form" onSubmit={submit} className="space-y-5" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <FieldBlock id="plan-code" label="Código" required error={form.code ? errors.code : null} hint={plan ? 'O código não muda depois de criado.' : 'Ex.: PROFISSIONAL'}>
              <Input id="plan-code" value={form.code} disabled={Boolean(plan)} onChange={(event) => update('code', event.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))} />
            </FieldBlock>
            <FieldBlock id="plan-name" label="Nome" required error={form.name ? errors.name : null}>
              <Input id="plan-name" value={form.name} onChange={(event) => update('name', event.target.value)} />
            </FieldBlock>
            <FieldBlock id="plan-monthly" label="Mensalidade (R$)" error={errors.monthly}>
              <Input id="plan-monthly" inputMode="decimal" value={form.monthly} onChange={(event) => update('monthly', event.target.value)} onBlur={() => monthly !== null && update('monthly', moneyInputFromCents(monthly))} />
            </FieldBlock>
            <FieldBlock id="plan-setup" label="Implantação (R$)" error={errors.setup}>
              <Input id="plan-setup" inputMode="decimal" value={form.setup} onChange={(event) => update('setup', event.target.value)} onBlur={() => setup !== null && update('setup', moneyInputFromCents(setup))} />
            </FieldBlock>
            <FieldBlock id="plan-users" label="Usuários incluídos" hint="Vazio: ilimitado.">
              <Input id="plan-users" inputMode="numeric" value={form.defaultUsers} onChange={(event) => update('defaultUsers', event.target.value.replace(/\D/g, ''))} />
            </FieldBlock>
            <FieldBlock id="plan-storage" label="Armazenamento (GB)" error={errors.storage} hint="Vazio: ilimitado.">
              <Input id="plan-storage" inputMode="decimal" value={form.storageGb} onChange={(event) => update('storageGb', event.target.value.replace(/[^\d,.]/g, ''))} />
            </FieldBlock>
            <FieldBlock id="plan-support" label="Nível de suporte">
              <Input id="plan-support" value={form.supportLevel} onChange={(event) => update('supportLevel', event.target.value)} placeholder="Ex.: Prioritário" />
            </FieldBlock>
            <FieldBlock id="plan-sla" label="SLA de resposta">
              <Input id="plan-sla" value={form.sla} onChange={(event) => update('sla', event.target.value)} placeholder="Ex.: 8 horas úteis" />
            </FieldBlock>
            <FieldBlock id="plan-branches" label="Filiais incluídas" hint="Vazio: ilimitado.">
              <Input id="plan-branches" inputMode="numeric" value={form.defaultBranches} onChange={(event) => update('defaultBranches', event.target.value.replace(/\D/g, ''))} />
            </FieldBlock>
            <FieldBlock id="plan-trial" label="Dias de teste grátis">
              <Input id="plan-trial" inputMode="numeric" value={form.trialDays} onChange={(event) => update('trialDays', event.target.value.replace(/\D/g, ''))} />
            </FieldBlock>
            <FieldBlock id="plan-description" label="Descrição comercial" className="sm:col-span-2">
              <Textarea id="plan-description" rows={2} value={form.description} onChange={(event) => update('description', event.target.value)} />
            </FieldBlock>
          </div>
          <fieldset>
            <legend className="mb-2 text-xs font-medium">Abas incluídas</legend>
            <ul className="grid gap-2 sm:grid-cols-2">
              {tabs.map((tab) => {
                const checked = tab.core || form.tabs.includes(tab.code);
                return (
                  <li key={tab.code}>
                    <label className={cn('flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-sm transition-colors', checked && 'border-primary/40 bg-primary/5', tab.core && 'cursor-default opacity-80')}>
                      <input type="checkbox" className="size-4 accent-[hsl(var(--primary))]" checked={checked} disabled={tab.core} onChange={() => toggleTab(tab.code)} />
                      <span className="min-w-0 flex-1">{tab.name}</span>
                      {tab.core && <span className="text-xs text-muted-foreground">Padrão</span>}
                      {checked && !tab.core && <Check aria-hidden="true" className="size-4 text-primary" />}
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>Cancelar</Button>
          <Button type="submit" form="plan-form" disabled={invalid || save.isPending}>{save.isPending ? 'Salvando…' : 'Salvar plano'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
