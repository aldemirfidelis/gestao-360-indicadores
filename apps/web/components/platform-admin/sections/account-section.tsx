'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LogOut, MonitorSmartphone } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { InstallAppButton } from '@/components/pwa/pwa-manager';
import { platformAdminApi } from '@/lib/platform-admin-api';
import { useAdmin } from '../admin-context';
import { ChangePasswordForm } from '../admin-password-form';
import { apiErrorMessage, deviceLabel, formatDateTime, formatRelative } from '../admin-format';
import type { AccountSession } from '../admin-types';
import { Avatar, ErrorBlock, KeyValueList, LoadingBlock, PageIntro, Panel, Pill } from '../admin-ui';

export function AccountSection() {
  const queryClient = useQueryClient();
  const { me, logout } = useAdmin();
  const sessions = useQuery({ queryKey: ['platform-admin', 'account', 'sessions'], queryFn: () => platformAdminApi<AccountSession[]>('/auth/sessions') });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['platform-admin', 'account', 'sessions'] });
  const revoke = useMutation({
    mutationFn: (id: string) => platformAdminApi<{ ok: boolean; current: boolean }>(`/auth/sessions/${id}/revoke`, { method: 'POST' }),
    onSuccess: (result) => {
      if (result.current) {
        void logout();
        return;
      }
      toast.success('Dispositivo desconectado.');
      refresh();
    },
    onError: (error) => toast.error(apiErrorMessage(error)),
  });
  const revokeOthers = useMutation({
    mutationFn: () => platformAdminApi<{ revoked: number }>('/auth/sessions/revoke-others', { method: 'POST' }),
    onSuccess: (result) => {
      toast.success(result.revoked ? `${result.revoked} outro(s) dispositivo(s) desconectado(s).` : 'Não havia outros dispositivos conectados.');
      refresh();
    },
    onError: (error) => toast.error(apiErrorMessage(error)),
  });
  const others = (sessions.data ?? []).filter((session) => !session.current).length;

  return (
    <div className="space-y-5">
      <PageIntro section="account" />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <Panel title="Seus dados">
            <div className="mb-4 flex items-center gap-3">
              <Avatar name={me.name} className="size-12 text-sm" />
              <div className="min-w-0">
                <p className="truncate font-semibold">{me.name}</p>
                <p className="truncate text-sm text-muted-foreground">{me.email}</p>
              </div>
            </div>
            <KeyValueList
              items={[
                { label: 'Cargo', value: me.jobTitle || '—' },
                { label: 'Papéis', value: <span className="flex flex-wrap justify-end gap-1.5">{me.roles.map((role) => <Pill key={role.code} tone={role.code === 'PLATFORM_OWNER' ? 'purple' : 'gray'}>{role.name}</Pill>)}</span> },
                { label: 'Permissões', value: me.permissions.includes('platform.*') ? 'Acesso total' : `${me.permissions.length} permissões` },
                { label: 'Último acesso', value: me.lastLoginAt ? formatDateTime(me.lastLoginAt) : '—' },
              ]}
            />
            <div className="mt-4 flex flex-wrap gap-2 border-t pt-4">
              <InstallAppButton admin />
              <Button variant="outline" className="gap-2" onClick={() => void logout()}><LogOut aria-hidden="true" className="size-4" /> Sair do Admin Global</Button>
            </div>
          </Panel>
          <Panel title="Trocar senha" description="Use uma senha que você não usa em outros serviços.">
            <ChangePasswordForm email={me.email} onChanged={refresh} />
          </Panel>
        </div>

        <Panel
          title="Dispositivos conectados"
          description="Onde a sua conta está aberta agora."
          icon={MonitorSmartphone}
          actions={others > 0 ? <Button size="sm" variant="outline" disabled={revokeOthers.isPending} onClick={() => revokeOthers.mutate()}>Desconectar os outros</Button> : undefined}
          bodyClassName="p-0 sm:p-0"
        >
          {sessions.isLoading && <LoadingBlock className="p-4" />}
          {sessions.isError && <div className="p-4"><ErrorBlock message={apiErrorMessage(sessions.error)} onRetry={() => void sessions.refetch()} /></div>}
          <ul className="divide-y divide-border/70">
            {(sessions.data ?? []).map((session) => (
              <li key={session.id} className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium">{deviceLabel(session.userAgent)}{session.current && <Pill tone="green">Este dispositivo</Pill>}</p>
                  <p className="text-xs text-muted-foreground">{session.ip ?? 'IP não informado'} · entrou {formatRelative(session.createdAt)} · ativo {formatRelative(session.lastSeenAt ?? session.createdAt)}</p>
                  <p className="text-xs text-muted-foreground">Expira em {formatDateTime(session.expiresAt)}</p>
                </div>
                <Button size="sm" variant="ghost" className="self-start text-destructive hover:text-destructive sm:self-center" disabled={revoke.isPending} onClick={() => revoke.mutate(session.id)}>
                  {session.current ? 'Sair deste' : 'Desconectar'}
                </Button>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}
