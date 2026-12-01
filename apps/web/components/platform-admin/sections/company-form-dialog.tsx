'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { platformAdminApi } from '@/lib/platform-admin-api';
import {
  apiErrorMessage,
  BR_STATES,
  COMPANY_STATUS_OPTIONS,
  formatMoney,
  isValidCnpj,
  LIFECYCLE_OPTIONS,
  maskCnpj,
} from '../admin-format';
import type { CompanyDetail, CompanyProfile, CompanyRow, PlanRow } from '../admin-types';
import { FieldBlock } from '../admin-ui';

const DEFAULT_PLANS = ['ESSENCIAL', 'PROFISSIONAL', 'CORPORATIVO', 'ENTERPRISE', 'PERSONALIZADO'];

const EMPTY = {
  name: '',
  tradeName: '',
  cnpj: '',
  email: '',
  phone: '',
  segment: '',
  addressLine: '',
  city: '',
  state: '',
  slug: '',
  customDomain: '',
  maxUsers: '',
  status: 'ACTIVE',
  lifecycleStatus: 'IMPLEMENTATION',
  planCode: 'ESSENCIAL',
  contractEndsAt: '',
  commercialOwner: '',
  implementationOwner: '',
  primaryContactName: '',
  primaryContactEmail: '',
  areaAccessEnabled: true,
  notes: '',
};

type FormState = typeof EMPTY;

function fromCompany(company?: CompanyRow, profile?: CompanyProfile | null): FormState {
  if (!company) return EMPTY;
  return {
    name: company.name ?? '',
    tradeName: company.tradeName ?? '',
    cnpj: company.cnpj ?? '',
    email: company.email ?? '',
    phone: company.phone ?? '',
    segment: company.segment ?? '',
    addressLine: company.addressLine ?? '',
    city: company.city ?? '',
    state: company.state ?? '',
    slug: company.slug ?? '',
    customDomain: company.customDomain ?? '',
    maxUsers: company.maxUsers === null || company.maxUsers === undefined ? '' : String(company.maxUsers),
    status: company.status ?? 'ACTIVE',
    lifecycleStatus: profile?.lifecycleStatus ?? company.status ?? 'ACTIVE',
    planCode: profile?.planCode ?? 'ESSENCIAL',
    contractEndsAt: profile?.contractEndsAt ? profile.contractEndsAt.slice(0, 10) : '',
    commercialOwner: profile?.commercialOwner ?? '',
    implementationOwner: profile?.implementationOwner ?? '',
    primaryContactName: profile?.primaryContactName ?? '',
    primaryContactEmail: profile?.primaryContactEmail ?? '',
    areaAccessEnabled: company.areaAccessEnabled !== false,
    notes: company.notes ?? '',
  };
}

function payload(form: FormState) {
  const maxUsers = form.maxUsers.trim() ? Number(form.maxUsers) : null;
  return {
    name: form.name.trim(),
    tradeName: form.tradeName,
    cnpj: form.cnpj,
    email: form.email,
    phone: form.phone,
    segment: form.segment,
    addressLine: form.addressLine,
    city: form.city,
    state: form.state,
    slug: form.slug,
    customDomain: form.customDomain,
    maxUsers: Number.isFinite(maxUsers) ? maxUsers : null,
    status: form.status,
    lifecycleStatus: form.lifecycleStatus,
    planCode: form.planCode,
    contractEndsAt: form.contractEndsAt,
    commercialOwner: form.commercialOwner,
    implementationOwner: form.implementationOwner,
    primaryContactName: form.primaryContactName,
    primaryContactEmail: form.primaryContactEmail,
    areaAccessEnabled: form.areaAccessEnabled,
    notes: form.notes,
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function CompanyFormDialog({
  open,
  mode,
  company,
  profile,
  plans,
  onClose,
  onSaved,
}: {
  open: boolean;
  mode: 'create' | 'edit';
  company?: CompanyRow;
  profile?: CompanyProfile | null;
  plans: PlanRow[];
  onClose: () => void;
  onSaved: (saved: CompanyDetail | null) => void;
}) {
  const [form, setForm] = useState<FormState>(EMPTY);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(fromCompany(company, profile));
      setTouched(false);
    }
  }, [open, company, profile]);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((current) => ({ ...current, [key]: value }));

  // CNPJ com dígito verificador errado só avisa: cadastros antigos e de demonstração continuam editáveis.
  const cnpjWarning = form.cnpj && form.cnpj.replace(/\D/g, '').length === 14 && !isValidCnpj(form.cnpj) ? 'Os dígitos verificadores não conferem. Revise antes de salvar.' : null;
  const errors = {
    name: form.name.trim().length < 2 ? 'Informe a razão social.' : null,
    email: form.email && !EMAIL_RE.test(form.email.trim()) ? 'E-mail inválido.' : null,
    primaryContactEmail: form.primaryContactEmail && !EMAIL_RE.test(form.primaryContactEmail.trim()) ? 'E-mail inválido.' : null,
    maxUsers: form.maxUsers && !/^\d+$/.test(form.maxUsers.trim()) ? 'Use um número inteiro.' : null,
  };
  const invalid = Object.values(errors).some(Boolean);
  const planChanged = mode === 'edit' && (profile?.planCode ?? 'ESSENCIAL') !== form.planCode;

  const save = useMutation({
    mutationFn: () => mode === 'edit' && company
      ? platformAdminApi<CompanyDetail>(`/companies/${company.id}`, { method: 'PATCH', json: payload(form) })
      : platformAdminApi<CompanyDetail>('/companies', { method: 'POST', json: payload(form) }),
    onSuccess: (saved) => {
      toast.success(mode === 'edit' ? 'Empresa atualizada.' : 'Empresa cadastrada.');
      onSaved(saved);
    },
    onError: (error) => toast.error(apiErrorMessage(error, 'Não foi possível salvar a empresa.')),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (!invalid && !save.isPending) save.mutate();
  }

  const planOptions = plans.length ? plans.map((plan) => ({ value: plan.code, label: `${plan.name} · ${formatMoney(plan.monthlyPriceCents)}/mês` })) : DEFAULT_PLANS.map((code) => ({ value: code, label: code }));
  const show = (key: keyof typeof errors) => (touched ? errors[key] : null);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !save.isPending && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{mode === 'edit' ? 'Editar empresa' : 'Nova empresa'}</DialogTitle>
          <DialogDescription>{mode === 'edit' ? 'As alterações ficam registradas na auditoria da plataforma.' : 'A empresa nasce com os módulos do plano escolhido.'}</DialogDescription>
        </DialogHeader>
        <form id="company-form" onSubmit={submit} className="space-y-6" noValidate>
          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">Identificação</legend>
            <FieldBlock id="company-name" label="Razão social" required error={show('name')}>
              <Input id="company-name" value={form.name} onChange={(event) => update('name', event.target.value)} autoFocus />
            </FieldBlock>
            <FieldBlock id="company-trade" label="Nome fantasia" hint="É o nome que aparece nas listas.">
              <Input id="company-trade" value={form.tradeName} onChange={(event) => update('tradeName', event.target.value)} />
            </FieldBlock>
            <FieldBlock id="company-cnpj" label="CNPJ" hint={cnpjWarning ? <span className="text-amber-700 dark:text-amber-300">{cnpjWarning}</span> : undefined}>
              <Input id="company-cnpj" inputMode="numeric" value={form.cnpj} onChange={(event) => update('cnpj', maskCnpj(event.target.value))} placeholder="00.000.000/0000-00" />
            </FieldBlock>
            <FieldBlock id="company-segment" label="Segmento">
              <Input id="company-segment" value={form.segment} onChange={(event) => update('segment', event.target.value)} placeholder="Ex.: Indústria, Saúde, Serviços" />
            </FieldBlock>
          </fieldset>

          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">Contato e endereço</legend>
            <FieldBlock id="company-email" label="E-mail" error={show('email')}>
              <Input id="company-email" type="email" value={form.email} onChange={(event) => update('email', event.target.value)} />
            </FieldBlock>
            <FieldBlock id="company-phone" label="Telefone">
              <Input id="company-phone" type="tel" value={form.phone} onChange={(event) => update('phone', event.target.value)} />
            </FieldBlock>
            <FieldBlock id="company-address" label="Endereço" className="sm:col-span-2">
              <Input id="company-address" value={form.addressLine} onChange={(event) => update('addressLine', event.target.value)} />
            </FieldBlock>
            <FieldBlock id="company-city" label="Cidade">
              <Input id="company-city" value={form.city} onChange={(event) => update('city', event.target.value)} />
            </FieldBlock>
            <FieldBlock id="company-state" label="UF">
              <NativeSelect id="company-state" value={form.state} onChange={(event) => update('state', event.target.value)}>
                <option value="">—</option>
                {BR_STATES.map((uf) => <option key={uf} value={uf}>{uf}</option>)}
              </NativeSelect>
            </FieldBlock>
          </fieldset>

          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">Plano e contrato</legend>
            <FieldBlock
              id="company-plan"
              label="Plano"
              hint={planChanged ? 'Trocar o plano realinha as abas da empresa e remove as exceções manuais.' : 'Define as abas liberadas. Exceções pontuais ficam em Módulos e telas.'}
            >
              <NativeSelect id="company-plan" value={form.planCode} onChange={(event) => update('planCode', event.target.value)}>
                {planOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </NativeSelect>
            </FieldBlock>
            <FieldBlock id="company-lifecycle" label="Situação da implantação">
              <NativeSelect id="company-lifecycle" value={form.lifecycleStatus} onChange={(event) => update('lifecycleStatus', event.target.value)}>
                {LIFECYCLE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </NativeSelect>
            </FieldBlock>
            <FieldBlock id="company-status" label="Acesso dos usuários" hint="Suspensa ou inativa: ninguém da empresa entra.">
              <NativeSelect id="company-status" value={form.status} onChange={(event) => update('status', event.target.value)}>
                {COMPANY_STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </NativeSelect>
            </FieldBlock>
            <FieldBlock id="company-contract" label="Fim do contrato" hint="Entra no alerta de contratos vencendo.">
              <Input id="company-contract" type="date" value={form.contractEndsAt} onChange={(event) => update('contractEndsAt', event.target.value)} />
            </FieldBlock>
            <FieldBlock id="company-max-users" label="Limite de usuários" error={show('maxUsers')} hint="Vazio: sem limite.">
              <Input id="company-max-users" inputMode="numeric" value={form.maxUsers} onChange={(event) => update('maxUsers', event.target.value.replace(/\D/g, ''))} />
            </FieldBlock>
            <FieldBlock id="company-commercial" label="Responsável comercial">
              <Input id="company-commercial" value={form.commercialOwner} onChange={(event) => update('commercialOwner', event.target.value)} />
            </FieldBlock>
            <FieldBlock id="company-implementation" label="Responsável pela implantação">
              <Input id="company-implementation" value={form.implementationOwner} onChange={(event) => update('implementationOwner', event.target.value)} />
            </FieldBlock>
            <FieldBlock id="company-contact-name" label="Contato principal no cliente">
              <Input id="company-contact-name" value={form.primaryContactName} onChange={(event) => update('primaryContactName', event.target.value)} />
            </FieldBlock>
            <FieldBlock id="company-contact-email" label="E-mail do contato principal" error={show('primaryContactEmail')}>
              <Input id="company-contact-email" type="email" value={form.primaryContactEmail} onChange={(event) => update('primaryContactEmail', event.target.value)} />
            </FieldBlock>
          </fieldset>

          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">Endereço de acesso</legend>
            <FieldBlock id="company-slug" label="Subdomínio" hint={form.slug.trim() ? `${form.slug.trim()}.gestao360.org` : 'Opcional. Sem subdomínio, acessa pelo endereço padrão.'}>
              <Input id="company-slug" value={form.slug} placeholder="ex.: pacto" onChange={(event) => update('slug', event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} />
            </FieldBlock>
            <FieldBlock id="company-domain" label="Domínio próprio" hint="Opcional. Requer CNAME do cliente apontando para o servidor.">
              <Input id="company-domain" value={form.customDomain} placeholder="indicadores.cliente.com.br" onChange={(event) => update('customDomain', event.target.value.toLowerCase().trim())} />
            </FieldBlock>
            <label className="flex items-start gap-2.5 rounded-xl border bg-muted/25 p-3 text-sm sm:col-span-2">
              <input type="checkbox" className="mt-0.5 size-4 accent-[hsl(var(--primary))]" checked={form.areaAccessEnabled} onChange={(event) => update('areaAccessEnabled', event.target.checked)} />
              <span>
                <span className="font-medium">Visibilidade por área</span>
                <span className="block text-xs text-muted-foreground">Cada usuário vê os dados das áreas a que tem acesso. Desligado, todos veem a empresa inteira.</span>
              </span>
            </label>
            <FieldBlock id="company-notes" label="Observações internas" className="sm:col-span-2">
              <Textarea id="company-notes" rows={3} value={form.notes} onChange={(event) => update('notes', event.target.value)} />
            </FieldBlock>
          </fieldset>
        </form>
        <DialogFooter className="sticky bottom-0 -mx-4 -mb-4 border-t bg-background px-4 py-3 sm:-mx-6 sm:-mb-6 sm:px-6">
          <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>Cancelar</Button>
          <Button type="submit" form="company-form" disabled={save.isPending || (touched && invalid)}>{save.isPending ? 'Salvando…' : mode === 'edit' ? 'Salvar alterações' : 'Cadastrar empresa'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
