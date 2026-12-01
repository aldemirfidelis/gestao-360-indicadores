'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail, Plus, Save, Send, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/select';
import { ConfirmDialog } from '@/components/platform/confirm-dialog';
import { platformAdminApi } from '@/lib/platform-admin-api';
import { apiErrorMessage, formatDateTime } from '../admin-format';
import type { EmailSettings, Mailbox } from '../admin-types';
import { Empty, ErrorBlock, FieldBlock, LoadingBlock, PageIntro, Panel, Pill } from '../admin-ui';

const PASSWORD_MASK = '••••••';

export function EmailSection() {
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ['platform-admin', 'email-settings'], queryFn: () => platformAdminApi<EmailSettings>('/email/settings') });
  const mailboxes = useQuery({ queryKey: ['platform-admin', 'mailboxes'], queryFn: () => platformAdminApi<Mailbox[]>('/email/mailboxes') });
  const [form, setForm] = useState({ host: '', port: '587', secure: false, username: '', password: '', fromName: '', fromAddress: '', replyTo: '', status: 'active' });
  const [testTo, setTestTo] = useState('');
  const [newBox, setNewBox] = useState({ address: '', displayName: '', purpose: '' });
  const [removeTarget, setRemoveTarget] = useState<Mailbox | null>(null);

  useEffect(() => {
    const data = settings.data;
    if (!data) return;
    setForm({
      host: data.host ?? '',
      port: String(data.port ?? 587),
      secure: Boolean(data.secure),
      username: data.username ?? '',
      password: data.hasPassword ? PASSWORD_MASK : '',
      fromName: data.fromName ?? '',
      fromAddress: data.fromAddress ?? '',
      replyTo: data.replyTo ?? '',
      status: data.status ?? 'active',
    });
  }, [settings.data]);

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['platform-admin', 'email-settings'] });
    void qc.invalidateQueries({ queryKey: ['platform-admin', 'mailboxes'] });
  };
  const save = useMutation({
    mutationFn: () => platformAdminApi('/email/settings', { method: 'PUT', json: { ...form, port: Number(form.port) || 587 } }),
    onSuccess: () => { toast.success('Configuração de e-mail salva.'); invalidate(); },
    onError: (error) => toast.error(apiErrorMessage(error, 'Não foi possível salvar.')),
  });
  const test = useMutation({
    mutationFn: () => platformAdminApi<{ ok: boolean; error?: string | null; to: string }>('/email/test', { method: 'POST', json: { to: testTo || undefined } }),
    onSuccess: (result) => {
      if (result.ok) toast.success(`E-mail de teste enviado para ${result.to}.`);
      else toast.error(`O envio falhou: ${result.error ?? 'erro desconhecido'}`);
      invalidate();
    },
    onError: (error) => toast.error(apiErrorMessage(error, 'Não foi possível testar o envio.')),
  });
  const addBox = useMutation({
    mutationFn: () => platformAdminApi('/email/mailboxes', { method: 'POST', json: newBox }),
    onSuccess: () => { toast.success('Remetente cadastrado.'); setNewBox({ address: '', displayName: '', purpose: '' }); invalidate(); },
    onError: (error) => toast.error(apiErrorMessage(error, 'Não foi possível cadastrar o remetente.')),
  });
  const setDefault = useMutation({
    mutationFn: (id: string) => platformAdminApi(`/email/mailboxes/${id}/default`, { method: 'POST' }),
    onSuccess: () => { toast.success('Remetente padrão atualizado.'); invalidate(); },
    onError: (error) => toast.error(apiErrorMessage(error)),
  });
  const toggleBox = useMutation({
    mutationFn: (box: Mailbox) => platformAdminApi(`/email/mailboxes/${box.id}`, { method: 'PATCH', json: { active: !box.active } }),
    onSuccess: invalidate,
    onError: (error) => toast.error(apiErrorMessage(error)),
  });
  const removeBox = useMutation({
    mutationFn: (id: string) => platformAdminApi(`/email/mailboxes/${id}`, { method: 'DELETE' }),
    onSuccess: () => { toast.success('Remetente removido.'); invalidate(); },
    onError: (error) => toast.error(apiErrorMessage(error)),
  });

  const data = settings.data;
  const update = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }));

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!save.isPending) save.mutate();
  }

  return (
    <div className="space-y-5">
      <PageIntro section="email" />
      {settings.isLoading && <LoadingBlock rows={6} />}
      {settings.isError && <ErrorBlock message={apiErrorMessage(settings.error)} onRetry={() => void settings.refetch()} />}
      {data && (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <Panel
            title="Servidor de envio (SMTP)"
            icon={Mail}
            actions={<Pill tone={data.configured ? 'green' : 'yellow'} dot>{data.configured ? (data.source === 'db' ? 'Configurado no portal' : 'Configurado no servidor') : 'Não configurado'}</Pill>}
          >
            <form onSubmit={submit} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <FieldBlock id="smtp-host" label="Servidor" className="sm:col-span-2">
                  <Input id="smtp-host" value={form.host} onChange={(event) => update({ host: event.target.value })} placeholder="smtp.zoho.com" />
                </FieldBlock>
                <FieldBlock id="smtp-port" label="Porta" hint="587 (STARTTLS) ou 465 (SSL).">
                  <Input id="smtp-port" inputMode="numeric" value={form.port} onChange={(event) => update({ port: event.target.value.replace(/\D/g, '') })} />
                </FieldBlock>
                <label className="flex items-center gap-2.5 self-end rounded-xl border px-3 py-2.5 text-sm">
                  <input type="checkbox" className="size-4 accent-[hsl(var(--primary))]" checked={form.secure} onChange={(event) => update({ secure: event.target.checked })} />
                  Conexão segura (SSL na porta 465)
                </label>
                <FieldBlock id="smtp-user" label="Usuário">
                  <Input id="smtp-user" autoComplete="off" value={form.username} onChange={(event) => update({ username: event.target.value })} />
                </FieldBlock>
                <FieldBlock id="smtp-password" label="Senha" hint={data.hasPassword ? 'Senha salva. Deixe como está para manter.' : undefined}>
                  <Input id="smtp-password" type="password" autoComplete="new-password" value={form.password} onChange={(event) => update({ password: event.target.value })} onFocus={() => form.password === PASSWORD_MASK && update({ password: '' })} onBlur={() => !form.password && data.hasPassword && update({ password: PASSWORD_MASK })} />
                </FieldBlock>
                <FieldBlock id="smtp-from-name" label="Nome do remetente">
                  <Input id="smtp-from-name" value={form.fromName} onChange={(event) => update({ fromName: event.target.value })} placeholder="Gestão 360" />
                </FieldBlock>
                <FieldBlock id="smtp-from" label="E-mail do remetente">
                  <Input id="smtp-from" type="email" value={form.fromAddress} onChange={(event) => update({ fromAddress: event.target.value })} placeholder="contato@gestao360.org" />
                </FieldBlock>
                <FieldBlock id="smtp-reply" label="Responder para" hint="Opcional.">
                  <Input id="smtp-reply" type="email" value={form.replyTo} onChange={(event) => update({ replyTo: event.target.value })} />
                </FieldBlock>
                <FieldBlock id="smtp-status" label="Envio">
                  <NativeSelect id="smtp-status" value={form.status} onChange={(event) => update({ status: event.target.value })}>
                    <option value="active">Ativo</option>
                    <option value="disabled">Pausado</option>
                  </NativeSelect>
                </FieldBlock>
              </div>
              <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-end">
                <Button type="submit" className="gap-2" disabled={save.isPending}><Save aria-hidden="true" className="size-4" />{save.isPending ? 'Salvando…' : 'Salvar configuração'}</Button>
                <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:justify-end">
                  <Input aria-label="Destinatário do teste" type="email" value={testTo} onChange={(event) => setTestTo(event.target.value)} placeholder="Destinatário do teste (opcional)" className="sm:max-w-64" />
                  <Button type="button" variant="outline" className="gap-2" onClick={() => test.mutate()} disabled={test.isPending}><Send aria-hidden="true" className="size-4" />{test.isPending ? 'Enviando…' : 'Testar envio'}</Button>
                </div>
              </div>
              {data.lastTestAt && (
                <p className="flex flex-wrap items-center gap-2 rounded-xl bg-muted/40 px-3 py-2 text-xs">
                  Último teste: {formatDateTime(data.lastTestAt)}
                  <Pill tone={data.lastTestOk ? 'green' : 'red'}>{data.lastTestOk ? 'Enviado' : 'Falhou'}</Pill>
                  {data.lastTestError && <span className="text-muted-foreground">{data.lastTestError}</span>}
                </p>
              )}
            </form>
          </Panel>

          <Panel title="Remetentes do sistema" description="Endereços usados em convites e notificações. O padrão (estrela) vale quando nenhum outro é indicado." icon={Send}>
            {mailboxes.isLoading && <LoadingBlock rows={2} />}
            {mailboxes.data && mailboxes.data.length === 0 && <Empty title="Nenhum remetente cadastrado" />}
            <ul className="space-y-2">
              {(mailboxes.data ?? []).map((box) => (
                <li key={box.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {box.isDefault && <Star aria-label="Padrão" className="size-3.5 fill-amber-400 text-amber-500" />}
                      <span className="truncate">{box.address}</span>
                      {!box.active && <Pill>Inativo</Pill>}
                    </p>
                    {(box.displayName || box.purpose) && <p className="text-xs text-muted-foreground">{[box.displayName, box.purpose].filter(Boolean).join(' · ')}</p>}
                  </div>
                  <div className="flex items-center gap-1">
                    {!box.isDefault && <Button size="sm" variant="ghost" onClick={() => setDefault.mutate(box.id)}>Tornar padrão</Button>}
                    <Button size="sm" variant="ghost" onClick={() => toggleBox.mutate(box)}>{box.active ? 'Desativar' : 'Ativar'}</Button>
                    <Button size="icon" variant="ghost" className="size-9 text-destructive" aria-label={`Remover ${box.address}`} onClick={() => setRemoveTarget(box)}><Trash2 className="size-4" /></Button>
                  </div>
                </li>
              ))}
            </ul>
            <form
              className="mt-4 space-y-2 border-t pt-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (newBox.address.trim()) addBox.mutate();
              }}
            >
              <div className="grid gap-2 sm:grid-cols-3">
                <Input aria-label="E-mail do remetente" type="email" value={newBox.address} onChange={(event) => setNewBox({ ...newBox, address: event.target.value })} placeholder="contato@gestao360.org" />
                <Input aria-label="Nome de exibição" value={newBox.displayName} onChange={(event) => setNewBox({ ...newBox, displayName: event.target.value })} placeholder="Nome de exibição" />
                <Input aria-label="Finalidade" value={newBox.purpose} onChange={(event) => setNewBox({ ...newBox, purpose: event.target.value })} placeholder="Finalidade (ex.: suporte)" />
              </div>
              <Button type="submit" size="sm" className="gap-1.5" disabled={addBox.isPending || !newBox.address.trim()}><Plus aria-hidden="true" className="size-4" /> Adicionar remetente</Button>
            </form>
          </Panel>
        </div>
      )}
      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(open) => !open && setRemoveTarget(null)}
        title="Remover remetente?"
        description={removeTarget ? `${removeTarget.address} deixa de ser usado nos envios.` : undefined}
        confirmLabel="Remover"
        destructive
        onConfirm={async () => {
          if (removeTarget) await removeBox.mutateAsync(removeTarget.id).catch(() => undefined);
        }}
      />
    </div>
  );
}
