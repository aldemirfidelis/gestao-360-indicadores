'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ellipsis, KeyRound, ShieldCheck, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { ConfirmDialog } from '@/components/platform/confirm-dialog';
import { SecondarySection } from '@/components/platform/secondary-section';
import { platformAdminApi } from '@/lib/platform-admin-api';
import { cn } from '@/lib/utils';
import { useAdmin } from '../admin-context';
import { apiErrorMessage, formatDateTime, formatRelative, userStatusLabel, userStatusTone } from '../admin-format';
import type { TeamMember, TeamRole } from '../admin-types';
import { Avatar, CopyButton, Empty, ErrorBlock, FieldBlock, LoadingBlock, PageIntro, Panel, Pill } from '../admin-ui';

type Confirm = { member: TeamMember; action: 'block' | 'unblock' | 'reset' | 'sessions' };

export function TeamSection() {
  const queryClient = useQueryClient();
  const { me, setParams } = useAdmin();
  const params = useSearchParams();
  const [editor, setEditor] = useState<TeamMember | 'new' | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [secret, setSecret] = useState<{ email: string; password: string; title: string } | null>(null);

  const members = useQuery({ queryKey: ['platform-admin', 'team'], queryFn: () => platformAdminApi<TeamMember[]>('/team') });
  const roles = useQuery({ queryKey: ['platform-admin', 'team', 'roles'], queryFn: () => platformAdminApi<TeamRole[]>('/team/roles'), staleTime: 5 * 60_000 });
  const isOwner = me.permissions.includes('platform.*') || me.roles.some((role) => role.code === 'PLATFORM_OWNER');

  useEffect(() => {
    if (params.get('new') === '1') {
      setEditor('new');
      setParams({ new: null });
    }
  }, [params, setParams]);

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['platform-admin', 'team'] });
  const act = useMutation({
    mutationFn: async ({ member, action }: Confirm) => {
      if (action === 'reset') return platformAdminApi<{ temporaryPassword: string }>(`/team/${member.id}/reset-password`, { method: 'POST' });
      if (action === 'sessions') return platformAdminApi<{ revoked: number }>(`/team/${member.id}/revoke-sessions`, { method: 'POST' });
      return platformAdminApi(`/team/${member.id}`, { method: 'PATCH', json: { status: action === 'block' ? 'BLOCKED' : 'ACTIVE' } });
    },
    onSuccess: (result, { member, action }) => {
      refresh();
      if (action === 'reset' && result && typeof result === 'object' && 'temporaryPassword' in result) {
        setSecret({ email: member.email, password: String(result.temporaryPassword), title: 'Senha redefinida' });
      } else {
        toast.success(action === 'block' ? 'Acesso bloqueado e sessões encerradas.' : action === 'unblock' ? 'Acesso liberado.' : 'Sessões encerradas.');
      }
    },
    onError: (error) => toast.error(apiErrorMessage(error)),
  });

  const confirmCopy: Record<Confirm['action'], { title: string; label: string; text: string; destructive: boolean }> = {
    block: { title: 'Bloquear acesso?', label: 'Bloquear', text: 'A pessoa sai do Portal Admin na hora e não consegue entrar até ser liberada.', destructive: true },
    unblock: { title: 'Liberar acesso?', label: 'Liberar', text: 'A pessoa volta a entrar com a senha atual.', destructive: false },
    reset: { title: 'Redefinir senha?', label: 'Gerar senha temporária', text: 'Uma senha temporária será gerada, as sessões abertas serão encerradas e a pessoa definirá uma senha nova ao entrar.', destructive: true },
    sessions: { title: 'Encerrar sessões?', label: 'Encerrar sessões', text: 'Todos os dispositivos conectados com esta conta precisarão entrar de novo.', destructive: true },
  };

  return (
    <div className="space-y-5">
      <PageIntro section="team" actions={<Button className="gap-2" onClick={() => setEditor('new')}><UserPlus aria-hidden="true" className="size-4" /> Convidar membro</Button>} />

      <Panel title="Membros da equipe" description="Contas que administram a plataforma. Cada papel libera um conjunto de permissões." bodyClassName="p-0 sm:p-0">
        {members.isLoading && <LoadingBlock className="p-4" />}
        {members.isError && <div className="p-4"><ErrorBlock message={apiErrorMessage(members.error)} onRetry={() => void members.refetch()} /></div>}
        {members.data && members.data.length === 0 && <div className="p-4"><Empty title="Nenhum membro cadastrado" /></div>}
        <ul className="divide-y divide-border/70">
          {(members.data ?? []).map((member) => {
            const self = member.id === me.id;
            const ownerTarget = member.roles.some((role) => role.code === 'PLATFORM_OWNER');
            const locked = ownerTarget && !isOwner;
            return (
              <li key={member.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <Avatar name={member.name} />
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                      {member.name}
                      {self && <Pill tone="blue">Você</Pill>}
                      {member.status !== 'ACTIVE' && <Pill tone={userStatusTone(member.status)}>{userStatusLabel(member.status)}</Pill>}
                      {member.passwordResetRequired && <Pill tone="yellow">Senha temporária</Pill>}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{member.email}{member.jobTitle ? ` · ${member.jobTitle}` : ''}</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {member.roles.map((role) => <Pill key={role.code} tone={role.code === 'PLATFORM_OWNER' ? 'purple' : 'gray'}>{role.name}</Pill>)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 sm:justify-end">
                  <p className="text-xs text-muted-foreground sm:text-right">
                    {member.lastLoginAt ? <>Último acesso <span title={formatDateTime(member.lastLoginAt)}>{formatRelative(member.lastLoginAt)}</span></> : 'Ainda não entrou'}
                    <span className="block">{member.activeSessions === 1 ? '1 sessão aberta' : `${member.activeSessions} sessões abertas`}</span>
                  </p>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="size-9 rounded-lg" aria-label={`Ações para ${member.name}`} disabled={locked && !self}>
                        <Ellipsis className="size-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setEditor(member)}><ShieldCheck /> Editar dados e papéis</DropdownMenuItem>
                      {!self && <DropdownMenuItem onSelect={() => setConfirm({ member, action: 'reset' })}><KeyRound /> Redefinir senha</DropdownMenuItem>}
                      {member.activeSessions > 0 && <DropdownMenuItem onSelect={() => setConfirm({ member, action: 'sessions' })}>Encerrar sessões</DropdownMenuItem>}
                      {!self && (
                        <>
                          <DropdownMenuSeparator />
                          {member.status === 'ACTIVE'
                            ? <DropdownMenuItem destructive onSelect={() => setConfirm({ member, action: 'block' })}>Bloquear acesso</DropdownMenuItem>
                            : <DropdownMenuItem onSelect={() => setConfirm({ member, action: 'unblock' })}>Liberar acesso</DropdownMenuItem>}
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </li>
            );
          })}
        </ul>
      </Panel>

      <SecondarySection title="Papéis e o que cada um permite">
        {roles.isLoading && <LoadingBlock />}
        <div className="grid gap-3 lg:grid-cols-2">
          {(roles.data ?? []).map((role) => (
            <section key={role.code} className="rounded-xl border p-3.5">
              <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold">{role.name}<span className="text-xs font-normal text-muted-foreground">{role.members === 1 ? '1 membro' : `${role.members} membros`}</span></h3>
              {role.description && <p className="mt-0.5 text-xs text-muted-foreground">{role.description}</p>}
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {role.permissions.map((permission) => <li key={permission.key}><Pill tone={permission.key === 'platform.*' ? 'purple' : 'gray'} title={permission.key}>{permission.key === 'platform.*' ? 'Acesso total' : permission.description}</Pill></li>)}
              </ul>
            </section>
          ))}
        </div>
      </SecondarySection>

      <MemberDialog
        open={editor !== null}
        member={editor === 'new' ? null : editor}
        roles={roles.data ?? []}
        isOwner={isOwner}
        selfId={me.id}
        onClose={() => setEditor(null)}
        onSaved={(result) => {
          setEditor(null);
          refresh();
          if (result?.temporaryPassword) setSecret({ email: result.member.email, password: result.temporaryPassword, title: 'Membro convidado' });
          else toast.success('Membro atualizado.');
        }}
      />

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirm ? confirmCopy[confirm.action].title : ''}
        description={confirm ? `${confirm.member.name} (${confirm.member.email}). ${confirmCopy[confirm.action].text}` : undefined}
        confirmLabel={confirm ? confirmCopy[confirm.action].label : 'Confirmar'}
        destructive={confirm ? confirmCopy[confirm.action].destructive : false}
        onConfirm={async () => {
          if (confirm) await act.mutateAsync(confirm).catch(() => undefined);
        }}
      />

      <Dialog open={secret !== null} onOpenChange={(open) => !open && setSecret(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{secret?.title}</DialogTitle>
            <DialogDescription>Envie a senha temporária a {secret?.email} por um canal seguro. Ela não aparece de novo: no primeiro acesso a pessoa define a própria senha.</DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2 rounded-xl border bg-muted/40 p-3">
            <code className="min-w-0 flex-1 break-all font-mono text-base font-semibold tracking-wide">{secret?.password}</code>
            {secret && <CopyButton value={secret.password} />}
          </div>
          <DialogFooter><Button onClick={() => setSecret(null)}>Concluir</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function MemberDialog({
  open,
  member,
  roles,
  isOwner,
  selfId,
  onClose,
  onSaved,
}: {
  open: boolean;
  member: TeamMember | null;
  roles: TeamRole[];
  isOwner: boolean;
  selfId: string;
  onClose: () => void;
  onSaved: (result: { member: TeamMember; temporaryPassword?: string } | null) => void;
}) {
  const [form, setForm] = useState({ name: '', email: '', jobTitle: '', roleCodes: [] as string[] });
  useEffect(() => {
    if (!open) return;
    setForm(member
      ? { name: member.name, email: member.email, jobTitle: member.jobTitle ?? '', roleCodes: member.roles.map((role) => role.code) }
      : { name: '', email: '', jobTitle: '', roleCodes: ['TECHNICAL_SUPPORT'] });
  }, [open, member]);

  const available = useMemo(() => roles.filter((role) => role.status === 'ACTIVE'), [roles]);
  const save = useMutation({
    mutationFn: () => member
      ? platformAdminApi<TeamMember>(`/team/${member.id}`, { method: 'PATCH', json: { name: form.name.trim(), jobTitle: form.jobTitle, roleCodes: form.roleCodes } }).then((saved) => ({ member: saved }))
      : platformAdminApi<{ member: TeamMember; temporaryPassword: string }>('/team', { method: 'POST', json: { name: form.name.trim(), email: form.email.trim(), jobTitle: form.jobTitle, roleCodes: form.roleCodes } }),
    onSuccess: (result) => onSaved(result),
    onError: (error) => toast.error(apiErrorMessage(error, 'Não foi possível salvar o membro.')),
  });
  const valid = form.name.trim().length >= 2 && (member || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) && form.roleCodes.length > 0;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (valid && !save.isPending) save.mutate();
  }

  const toggle = (code: string) => setForm((current) => ({ ...current, roleCodes: current.roleCodes.includes(code) ? current.roleCodes.filter((item) => item !== code) : [...current.roleCodes, code] }));

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !save.isPending && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{member ? `Editar ${member.name}` : 'Convidar membro da equipe'}</DialogTitle>
          <DialogDescription>{member ? 'Mudanças de papel valem no próximo clique da pessoa.' : 'A pessoa recebe uma senha temporária e define a própria no primeiro acesso.'}</DialogDescription>
        </DialogHeader>
        <form id="member-form" onSubmit={submit} className="space-y-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <FieldBlock id="member-name" label="Nome" required>
              <Input id="member-name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} autoFocus />
            </FieldBlock>
            <FieldBlock id="member-email" label="E-mail" required hint={member ? 'O e-mail é o login e não muda aqui.' : undefined}>
              <Input id="member-email" type="email" value={form.email} disabled={Boolean(member)} onChange={(event) => setForm({ ...form, email: event.target.value })} />
            </FieldBlock>
            <FieldBlock id="member-title" label="Cargo" className="sm:col-span-2">
              <Input id="member-title" value={form.jobTitle} onChange={(event) => setForm({ ...form, jobTitle: event.target.value })} placeholder="Ex.: Analista de suporte" />
            </FieldBlock>
          </div>
          <fieldset>
            <legend className="mb-2 text-xs font-medium">Papéis</legend>
            <ul className="grid gap-2">
              {available.map((role) => {
                const checked = form.roleCodes.includes(role.code);
                const ownerOnly = role.code === 'PLATFORM_OWNER' && !isOwner;
                const selfOwner = role.code === 'PLATFORM_OWNER' && member?.id === selfId && checked;
                return (
                  <li key={role.code}>
                    <label className={cn('flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 text-sm transition-colors', checked && 'border-primary/40 bg-primary/5', (ownerOnly || selfOwner) && 'cursor-not-allowed opacity-70')}>
                      <input type="checkbox" className="mt-0.5 size-4 accent-[hsl(var(--primary))]" checked={checked} disabled={ownerOnly || selfOwner} onChange={() => toggle(role.code)} />
                      <span className="min-w-0">
                        <span className="block font-medium">{role.name}</span>
                        <span className="block text-xs text-muted-foreground">{role.description}{ownerOnly ? ' Só um Platform Owner concede.' : ''}{selfOwner ? ' Você não retira o próprio papel de Owner.' : ''}</span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>Cancelar</Button>
          <Button type="submit" form="member-form" disabled={!valid || save.isPending}>{save.isPending ? 'Salvando…' : member ? 'Salvar' : 'Convidar'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
